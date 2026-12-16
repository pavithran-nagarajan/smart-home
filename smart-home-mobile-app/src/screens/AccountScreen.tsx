import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Alert, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  EDIT,
  EDIT_DETAILS_LABEL,
  HOME_NAME_LABEL,
  HOME_NOT_NAMED,
  HOME_RENAMED,
  RENAME,
  RENAME_CANCEL,
  RENAME_HOME_LABEL,
  RENAME_SAVE,
  RENAME_TEXT,
  RENAME_TITLE,
  YOUR_DETAILS,
} from '../account/messages';
import { deleteMyAccount } from '../api/account';
import { renameHome } from '../api/home';
import type { MeOut } from '../api/types';
import { getPhoneCountry, splitPhone } from '../auth/phoneCountries';
import { homeNameSchema } from '../auth/validation';
import { ApiError, NetworkError } from '../api/errors';
import { commonErrorMessage, GENERIC_MESSAGE, NETWORK_MESSAGE } from '../api/errorMessages';
import { MEMBERS_QUERY_KEY, useMembers } from '../api/members';
import { ME_QUERY_KEY, useMe } from '../api/me';
import AppText from '../components/AppText';
import BottomSheet from '../components/BottomSheet';
import ErrorBanner from '../components/ErrorBanner';
import ListGroup from '../components/ListGroup';
import PrimaryButton from '../components/PrimaryButton';
import SectionHeader from '../components/SectionHeader';
import Skeleton from '../components/Skeleton';
import TextField from '../components/TextField';
import {
  ACCOUNT_DELETE_HEADING,
  ACCOUNT_DELETE_TEXT,
  ACCOUNT_DELETED_NOTICE,
  ACCOUNT_GO_TO_MEMBERS,
  ACCOUNT_LAST_OWNER,
  ACCOUNT_PHONE_EMPTY,
  BADGE_MEMBER,
  BADGE_OWNER,
  CANCEL,
  CANT_REACH_TITLE,
  LOST_OWNERSHIP,
  RETRY,
  SHEET_DELETE_BUTTON,
  SHEET_ENTER_PASSWORD,
  SHEET_TEXT,
  SHEET_TITLE,
  WRONG_PASSWORD,
} from '../members/messages';
import type { AppStackParamList } from '../navigation/types';
import { displayAddress } from '../server/address';
import { useAuthStore } from '../store/authStore';
import { currentSession, isCurrentSession } from '../store/sessionGuard';
import { useServerStore } from '../store/serverStore';
import { makeStyles } from '../theme/makeStyles';
import { useTheme } from '../theme/ThemeProvider';

type Props = NativeStackScreenProps<AppStackParamList, 'Account'>;

export default function AccountScreen({ navigation }: Props) {
  const styles = useStyles();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const signOut = useAuthStore((state) => state.signOut);
  const setSavedHomeName = useServerStore((state) => state.setHomeName);
  const activeServer = useServerStore((state) =>
    state.servers.find((server) => server.id === state.activeServerId),
  );
  const me = useMe();
  const members = useMembers();
  const [refreshing, setRefreshing] = useState(false);

  const [sheetOpen, setSheetOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [sheetError, setSheetError] = useState<string | null>(null);

  const mutation = useMutation({ mutationFn: (value: string) => deleteMyAccount(value) });
  const sending = mutation.isPending;
  // isPending only updates on the next render, so a fast double tap needs a ref to send once.
  const inFlight = useRef(false);

  // Rename sheet (owners).
  const [renameOpen, setRenameOpen] = useState(false);
  const [homeName, setHomeName] = useState('');
  const [renameFieldError, setRenameFieldError] = useState<string | undefined>();
  const [renameError, setRenameError] = useState<string | null>(null);
  const renameMutation = useMutation({ mutationFn: (value: string) => renameHome(value) });
  const renaming = renameMutation.isPending;
  const renameInFlight = useRef(false);

  const openRename = () => {
    setHomeName(me.data?.home.name ?? '');
    setRenameFieldError(undefined);
    setRenameError(null);
    setRenameOpen(true);
  };

  const closeRename = () => {
    if (renaming) return;
    setRenameOpen(false);
    setRenameFieldError(undefined);
    setRenameError(null);
  };

  const confirmRename = async () => {
    if (renameInFlight.current) return;
    setRenameError(null);
    const parsed = homeNameSchema.safeParse({ name: homeName });
    if (!parsed.success) {
      setRenameFieldError(parsed.error.issues[0]?.message);
      return;
    }
    setRenameFieldError(undefined);
    renameInFlight.current = true;
    const sentFrom = currentSession();
    try {
      const response = await renameMutation.mutateAsync(parsed.data.name);
      // A late answer from a server the user has since left is ignored.
      if (!isCurrentSession(sentFrom)) return;
      queryClient.setQueryData<MeOut>(ME_QUERY_KEY, (old) =>
        old ? { ...old, home: response } : old,
      );
      if (activeServer) void setSavedHomeName(activeServer.id, response.name);
      setRenameOpen(false);
      AccessibilityInfo.announceForAccessibility(HOME_RENAMED);
    } catch (error) {
      if (!isCurrentSession(sentFrom)) return;
      if (error instanceof ApiError) {
        if (error.status === 401) return; // the global sign-out takes over
        if (error.status === 403 && error.code === 'forbidden') {
          void queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
          setRenameOpen(false);
          Alert.alert(LOST_OWNERSHIP);
          return;
        }
        if (error.status === 422 && error.fields?.name) {
          setRenameFieldError(error.fields.name);
          return;
        }
      }
      setRenameError(
        error instanceof NetworkError
          ? NETWORK_MESSAGE
          : (commonErrorMessage(error) ??
              (error instanceof ApiError ? error.message : GENERIC_MESSAGE)),
      );
    } finally {
      renameInFlight.current = false;
    }
  };

  const closeSheet = () => {
    if (sending) return;
    setSheetOpen(false);
    setPassword(''); // the password never outlives the sheet
    setFieldError(undefined);
    setSheetError(null);
  };

  const confirmDelete = async () => {
    if (inFlight.current) return;
    setSheetError(null);
    if (password.length === 0) {
      setFieldError(SHEET_ENTER_PASSWORD);
      return;
    }
    setFieldError(undefined);
    inFlight.current = true;
    try {
      await mutation.mutateAsync(password);
    } catch (error) {
      inFlight.current = false; // a failed attempt may be retried
      if (error instanceof ApiError) {
        if (error.status === 401) return; // the global sign-out takes over
        if (error.code === 'wrong_password') {
          setFieldError(error.message || WRONG_PASSWORD);
          return;
        }
        if (error.code === 'last_owner') {
          void queryClient.invalidateQueries({ queryKey: MEMBERS_QUERY_KEY });
          setSheetError(error.message);
          return;
        }
      }
      setSheetError(
        error instanceof NetworkError
          ? NETWORK_MESSAGE
          : (commonErrorMessage(error) ??
              (error instanceof ApiError ? error.message : GENERIC_MESSAGE)),
      );
      return;
    }
    // The session died with the account on the server, so there is no logout call.
    setSheetOpen(false);
    setPassword('');
    await signOut({ message: ACCOUNT_DELETED_NOTICE, tone: 'info' });
  };

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([me.refetch(), members.isEnabled ? members.refetch() : undefined]);
    } finally {
      setRefreshing(false);
    }
  };

  const data = me.data;
  const isOwner = data?.home.role === 'owner';
  const ownerCount = members.data?.owner_count;
  const lastOwner = isOwner && ownerCount === 1;
  // An owner waits for the owner count before the button is usable. If it failed, the server
  // still refuses with 409, which the sheet shows.
  const countLoading = isOwner && ownerCount === undefined && !members.isError;
  const serverAddress = activeServer ? displayAddress(activeServer.baseUrl) : null;
  const phoneParts = splitPhone(data?.user.phone ?? null);
  const phoneText = phoneParts
    ? `${getPhoneCountry(phoneParts.country).dialCode} ${phoneParts.digits}`
    : (data?.user.phone ?? ACCOUNT_PHONE_EMPTY);

  return (
    <ScrollView
      testID="screen-account"
      style={styles.screen}
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + theme.space.lg }]}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => void onRefresh()}
          colors={[theme.colors.primary]}
          progressBackgroundColor={theme.colors.surface}
        />
      }
    >
      {data ? (
        <>
          <View style={styles.headerRow}>
            <View style={styles.headerTitle}>
              <SectionHeader title={YOUR_DETAILS} flush />
            </View>
            <PrimaryButton
              title={EDIT}
              variant="link"
              accessibilityLabel={EDIT_DETAILS_LABEL}
              testID="button-edit-details"
              onPress={() => navigation.navigate('EditDetails')}
            />
          </View>
          <ListGroup dividerInset={theme.space.md}>
            <Detail testID="detail-name" label="Name" value={data.user.name} />
            <Detail testID="detail-email" label="Email" value={data.user.email} />
            <Detail testID="detail-phone" label="Phone" value={phoneText} />
            <Detail
              testID="detail-role"
              label="Role"
              value={isOwner ? BADGE_OWNER : BADGE_MEMBER}
            />
            {data.home.name || isOwner ? (
              <Detail
                testID="detail-home"
                label="Home"
                value={data.home.name ?? HOME_NOT_NAMED}
                action={
                  isOwner ? (
                    <PrimaryButton
                      title={RENAME}
                      variant="link"
                      accessibilityLabel={RENAME_HOME_LABEL}
                      testID="button-rename-home"
                      onPress={openRename}
                    />
                  ) : undefined
                }
              />
            ) : null}
            {serverAddress ? (
              <Detail testID="detail-server" label="Server" value={serverAddress} />
            ) : null}
          </ListGroup>
        </>
      ) : me.isError ? (
        <ErrorBanner
          message={me.error instanceof NetworkError ? CANT_REACH_TITLE : GENERIC_MESSAGE}
          actionLabel={RETRY}
          onAction={() => void me.refetch()}
        />
      ) : (
        <View
          accessible
          accessibilityLabel="Loading your details"
          accessibilityState={{ busy: true }}
        >
          {[0, 1, 2, 3].map((i) => (
            <View key={i} style={styles.skeletonRow}>
              <Skeleton variant="label" width="25%" />
              <View style={styles.skeletonGap} />
              <Skeleton variant="body" width="60%" />
            </View>
          ))}
        </View>
      )}

      {data ? (
        <View>
          <SectionHeader title={ACCOUNT_DELETE_HEADING} />
          {lastOwner ? (
            <>
              <AppText color="textSecondary" style={styles.body}>
                {ACCOUNT_LAST_OWNER}
              </AppText>
              <View style={styles.linkRow}>
                <PrimaryButton
                  title={ACCOUNT_GO_TO_MEMBERS}
                  variant="link"
                  onPress={() => navigation.navigate('Members')}
                  testID="button-go-to-members"
                />
              </View>
            </>
          ) : (
            <>
              <AppText color="textSecondary" style={styles.body}>
                {ACCOUNT_DELETE_TEXT}
              </AppText>
              <PrimaryButton
                title={ACCOUNT_DELETE_HEADING}
                variant="danger"
                disabled={countLoading}
                onPress={() => setSheetOpen(true)}
                testID="button-delete-my-account"
              />
            </>
          )}
        </View>
      ) : null}

      <BottomSheet visible={renameOpen} title={RENAME_TITLE} onClose={closeRename} busy={renaming}>
        <AppText color="textSecondary" style={styles.body}>
          {RENAME_TEXT}
        </AppText>
        {renameError ? <ErrorBanner message={renameError} /> : null}
        <TextField
          label={HOME_NAME_LABEL}
          value={homeName}
          onChangeText={(value) => {
            setHomeName(value);
            if (renameFieldError) setRenameFieldError(undefined);
          }}
          error={renameFieldError}
          editable={!renaming}
          autoCapitalize="words"
          maxLength={100}
          returnKeyType="done"
          onSubmitEditing={() => void confirmRename()}
        />
        <View style={styles.sheetActions}>
          <PrimaryButton
            title={RENAME_SAVE}
            loading={renaming}
            onPress={() => void confirmRename()}
            testID="button-save-home-name"
          />
          <PrimaryButton
            title={RENAME_CANCEL}
            variant="link"
            disabled={renaming}
            onPress={closeRename}
            testID="button-cancel-rename-home"
          />
        </View>
      </BottomSheet>

      <BottomSheet visible={sheetOpen} title={SHEET_TITLE} onClose={closeSheet} busy={sending}>
        <AppText color="textSecondary" style={styles.body}>
          {SHEET_TEXT}
        </AppText>
        {sheetError ? <ErrorBanner message={sheetError} /> : null}
        <TextField
          label="Password"
          value={password}
          onChangeText={(value) => {
            setPassword(value);
            if (fieldError) setFieldError(undefined);
          }}
          error={fieldError}
          editable={!sending}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="password"
          textContentType="password"
          returnKeyType="done"
          onSubmitEditing={() => void confirmDelete()}
        />
        <View style={styles.sheetActions}>
          <PrimaryButton
            title={SHEET_DELETE_BUTTON}
            variant="danger"
            loading={sending}
            onPress={() => void confirmDelete()}
            testID="button-confirm-delete-account"
          />
          <PrimaryButton
            title={CANCEL}
            variant="link"
            disabled={sending}
            onPress={closeSheet}
            testID="button-cancel-delete-account"
          />
        </View>
      </BottomSheet>
    </ScrollView>
  );
}

function Detail({
  label,
  value,
  testID,
  action,
}: {
  label: string;
  value: string;
  testID?: string;
  /** A button after the text; then the text and the button are separate focus stops. */
  action?: ReactNode;
}) {
  const styles = useStyles();
  const text = (
    <>
      <AppText variant="label" color="textSecondary">
        {label}
      </AppText>
      <AppText>{value}</AppText>
    </>
  );
  if (action) {
    return (
      <View style={styles.detailRow}>
        <View
          testID={testID}
          style={styles.detailText}
          accessible
          accessibilityLabel={`${label}: ${value}`}
        >
          {text}
        </View>
        {action}
      </View>
    );
  }
  return (
    <View
      testID={testID}
      style={styles.detail}
      accessible
      accessibilityLabel={`${label}: ${value}`}
    >
      {text}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  screen: { flex: 1, backgroundColor: t.colors.background },
  content: { padding: t.space.screen },
  detail: {
    minHeight: t.size.row,
    paddingHorizontal: t.space.md,
    paddingVertical: t.space.sm,
    justifyContent: 'center',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: t.space.lg,
    marginBottom: t.space.sm,
  },
  headerTitle: { flex: 1 },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: t.space.sm,
  },
  detailText: {
    flex: 1,
    minHeight: t.size.row,
    paddingHorizontal: t.space.md,
    paddingVertical: t.space.sm,
    justifyContent: 'center',
  },
  body: { marginBottom: t.space.md },
  linkRow: { alignItems: 'flex-start' },
  sheetActions: { gap: t.space.sm, marginTop: t.space.xs },
  skeletonRow: { paddingVertical: t.space.sm },
  skeletonGap: { height: t.space.xs },
}));
