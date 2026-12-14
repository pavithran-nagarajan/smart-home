import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { deleteMyAccount } from '../api/account';
import { ApiError, NetworkError } from '../api/errors';
import { commonErrorMessage, GENERIC_MESSAGE, NETWORK_MESSAGE } from '../api/errorMessages';
import { MEMBERS_QUERY_KEY, useMembers } from '../api/members';
import { useMe } from '../api/me';
import BottomSheet from '../components/BottomSheet';
import ErrorBanner from '../components/ErrorBanner';
import PrimaryButton from '../components/PrimaryButton';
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
import { useServerStore } from '../store/serverStore';

type Props = NativeStackScreenProps<AppStackParamList, 'Account'>;

export default function AccountScreen({ navigation }: Props) {
  const queryClient = useQueryClient();
  const signOut = useAuthStore((state) => state.signOut);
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

  return (
    <ScrollView
      testID="screen-account"
      style={styles.screen}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />}
    >
      {data ? (
        <View style={styles.details}>
          <Detail label="Name" value={data.user.name} />
          <Detail label="Email" value={data.user.email} />
          <Detail label="Phone" value={data.user.phone ?? ACCOUNT_PHONE_EMPTY} />
          <Detail label="Role" value={isOwner ? BADGE_OWNER : BADGE_MEMBER} />
          {data.home.name ? <Detail label="Home" value={data.home.name} /> : null}
          {serverAddress ? <Detail label="Server" value={serverAddress} /> : null}
        </View>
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
              <View style={[styles.skeleton, styles.skeletonLabel]} />
              <View style={[styles.skeleton, styles.skeletonValue]} />
            </View>
          ))}
        </View>
      )}

      {data ? (
        <View style={styles.danger}>
          <Text style={styles.heading} accessibilityRole="header">
            {ACCOUNT_DELETE_HEADING}
          </Text>
          {lastOwner ? (
            <>
              <Text style={styles.body}>{ACCOUNT_LAST_OWNER}</Text>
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
              <Text style={styles.body}>{ACCOUNT_DELETE_TEXT}</Text>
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

      <BottomSheet visible={sheetOpen} title={SHEET_TITLE} onClose={closeSheet} busy={sending}>
        <Text style={styles.body}>{SHEET_TEXT}</Text>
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

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.detail} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff' },
  content: { padding: 24, paddingBottom: 40 },
  details: {
    backgroundColor: '#F3F5F8',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  detail: { paddingVertical: 8 },
  label: { fontSize: 13, color: '#5F6B7A', marginBottom: 2 },
  value: { fontSize: 16 },
  danger: { marginTop: 28 },
  heading: { fontSize: 18, fontWeight: '700', marginBottom: 8 },
  body: { fontSize: 15, color: '#3B4654', lineHeight: 22, marginBottom: 16 },
  linkRow: { alignItems: 'flex-start' },
  sheetActions: { gap: 8, marginTop: 4 },
  skeletonRow: { paddingVertical: 8 },
  skeleton: { backgroundColor: '#E3E7ED', borderRadius: 6 },
  skeletonLabel: { height: 12, width: '25%', marginBottom: 6 },
  skeletonValue: { height: 18, width: '60%' },
});
