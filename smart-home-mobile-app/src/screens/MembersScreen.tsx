import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ApiError, NetworkError } from '../api/errors';
import { commonErrorMessage, GENERIC_MESSAGE, NETWORK_MESSAGE } from '../api/errorMessages';
import { changeRole, deleteMember, MEMBERS_QUERY_KEY, useMembers } from '../api/members';
import { ME_QUERY_KEY, useMe } from '../api/me';
import { useRegistration } from '../api/registration';
import type { MemberOut } from '../api/types';
import AppText from '../components/AppText';
import Card from '../components/Card';
import ErrorBanner from '../components/ErrorBanner';
import PrimaryButton from '../components/PrimaryButton';
import RegistrationCard from '../components/RegistrationCard';
import RoleBadge from '../components/RoleBadge';
import SectionHeader from '../components/SectionHeader';
import Skeleton from '../components/Skeleton';
import {
  ACTION_DELETE,
  ACTION_MAKE_OWNER,
  ACTION_STEP_DOWN,
  accountDeleted,
  ALREADY_GONE_TEXT,
  ALREADY_GONE_TITLE,
  CANCEL,
  CANT_REACH_TITLE,
  CAPTION_LAST_OWNER,
  CAPTION_OTHER_OWNER,
  CONFIRM_DELETE_BUTTON,
  CONFIRM_PROMOTE_BUTTON,
  CONFIRM_STEP_DOWN_BUTTON,
  CONFIRM_STEP_DOWN_TEXT,
  CONFIRM_STEP_DOWN_TITLE,
  confirmDeleteText,
  confirmDeleteTitle,
  confirmPromoteText,
  confirmPromoteTitle,
  deleteAccountLabel,
  HINT_ONLY_YOU,
  LOST_OWNERSHIP,
  makeOwnerLabel,
  MEMBERS_LOADING_LABEL,
  NOW_MEMBER_TEXT,
  NOW_MEMBER_TITLE,
  nowOwner,
  OK,
  peopleHeading,
  REFUSAL_TITLE,
  RETRY,
} from '../members/messages';
import type { AppStackParamList } from '../navigation/types';
import { makeStyles } from '../theme/makeStyles';
import { useTheme } from '../theme/ThemeProvider';

type Props = NativeStackScreenProps<AppStackParamList, 'Members'>;

type Operation =
  | { kind: 'promote'; member: MemberOut }
  | { kind: 'stepDown'; member: MemberOut }
  | { kind: 'delete'; member: MemberOut };

/** Server refusals that are explained in plain words in an alert (design 002, 8.6). */
const REFUSAL_CODES = new Set([
  'last_owner',
  'cannot_change_owner',
  'cannot_delete_owner',
  'use_delete_my_account',
]);

export default function MembersScreen({ navigation }: Props) {
  const styles = useStyles();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { data: me, refetch: refetchMe } = useMe();
  const members = useMembers();
  const registration = useRegistration();
  const [actionError, setActionError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const leaving = useRef(false);

  const refreshMembers = useCallback(
    () => queryClient.invalidateQueries({ queryKey: MEMBERS_QUERY_KEY }),
    [queryClient],
  );

  /** The server says this caller is not an owner (any more): refresh /me, explain, go back. */
  const handleLostOwnership = useCallback(() => {
    if (leaving.current) return;
    leaving.current = true;
    void queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
    Alert.alert(LOST_OWNERSHIP, undefined, [{ text: OK, onPress: () => navigation.goBack() }]);
  }, [navigation, queryClient]);

  const listError = members.error;
  useEffect(() => {
    if (listError instanceof ApiError && listError.code === 'forbidden') handleLostOwnership();
  }, [listError, handleLostOwnership]);

  const mutation = useMutation({
    mutationFn: async (op: Operation) => {
      const { member } = op;
      if (op.kind === 'delete') {
        await deleteMember(member.user_id);
        await refreshMembers();
      } else if (op.kind === 'promote') {
        await changeRole(member.user_id, 'owner');
        await refreshMembers();
      } else {
        await changeRole(member.user_id, 'member');
        // Not the member list: this person can no longer read it. /me carries the news.
        await queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
      }
    },
  });
  const busy = mutation.isPending;
  const busyId = busy ? mutation.variables?.member.user_id : undefined;

  const handleError = (error: unknown) => {
    if (error instanceof ApiError) {
      if (error.status === 401) return; // the global sign-out takes over
      if (error.code === 'forbidden') return handleLostOwnership();
      if (error.code === 'member_not_found') {
        Alert.alert(ALREADY_GONE_TITLE, ALREADY_GONE_TEXT);
        void refreshMembers();
        return;
      }
      if (REFUSAL_CODES.has(error.code)) {
        Alert.alert(REFUSAL_TITLE, error.message);
        void refreshMembers();
        return;
      }
    }
    // Nothing changed on the server, so the list is not refreshed.
    if (error instanceof NetworkError) setActionError(NETWORK_MESSAGE);
    else setActionError(commonErrorMessage(error) ?? GENERIC_MESSAGE);
  };

  const run = async (op: Operation) => {
    setActionError(null);
    try {
      await mutation.mutateAsync(op);
    } catch (error) {
      handleError(error);
      return;
    }
    const { member } = op;
    if (op.kind === 'promote') {
      AccessibilityInfo.announceForAccessibility(nowOwner(member.name));
    } else if (op.kind === 'delete') {
      AccessibilityInfo.announceForAccessibility(accountDeleted(member.name));
    } else {
      leaving.current = true;
      Alert.alert(NOW_MEMBER_TITLE, NOW_MEMBER_TEXT, [
        { text: OK, onPress: () => navigation.goBack() },
      ]);
    }
  };

  const confirmPromote = (member: MemberOut) =>
    Alert.alert(confirmPromoteTitle(member.name), confirmPromoteText(member.name), [
      { text: CANCEL, style: 'cancel' },
      { text: CONFIRM_PROMOTE_BUTTON, onPress: () => void run({ kind: 'promote', member }) },
    ]);

  const confirmStepDown = (member: MemberOut) =>
    Alert.alert(CONFIRM_STEP_DOWN_TITLE, CONFIRM_STEP_DOWN_TEXT, [
      { text: CANCEL, style: 'cancel' },
      { text: CONFIRM_STEP_DOWN_BUTTON, onPress: () => void run({ kind: 'stepDown', member }) },
    ]);

  const confirmDelete = (member: MemberOut) =>
    Alert.alert(
      confirmDeleteTitle(member.name),
      confirmDeleteText(member.name, registration.data?.open === true),
      [
        { text: CANCEL, style: 'cancel' },
        {
          text: CONFIRM_DELETE_BUTTON,
          style: 'destructive',
          onPress: () => void run({ kind: 'delete', member }),
        },
      ],
    );

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([members.refetch(), registration.refetch(), refetchMe()]);
    } finally {
      setRefreshing(false);
    }
  };

  const list = members.data?.members;
  const loading = !list && members.isPending && (members.fetchStatus !== 'idle' || !me);
  const isForbidden = members.error instanceof ApiError && members.error.code === 'forbidden';
  // A 403 means "no longer an owner": the alert explains it, so no contradicting error banner.
  const loadError = !list && members.isError && !isForbidden;
  const loadErrorMessage =
    members.error instanceof NetworkError ? CANT_REACH_TITLE : GENERIC_MESSAGE;
  const staleError = list && members.isError && !isForbidden;

  return (
    <ScrollView
      testID="screen-members"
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
      <RegistrationCard />

      {actionError ? <ErrorBanner message={actionError} /> : null}
      {loadError ? (
        <ErrorBanner
          message={loadErrorMessage}
          actionLabel={RETRY}
          onAction={() => void members.refetch()}
        />
      ) : null}
      {staleError ? (
        <ErrorBanner
          message={members.error instanceof NetworkError ? CANT_REACH_TITLE : GENERIC_MESSAGE}
          actionLabel={RETRY}
          onAction={() => void members.refetch()}
        />
      ) : null}

      {loading ? <MembersSkeleton /> : null}

      {list ? (
        <>
          <SectionHeader title={peopleHeading(list.length)} />
          {list.map((member) => (
            <MemberCard
              key={member.user_id}
              member={member}
              busy={busy}
              working={busyId === member.user_id}
              onPromote={() => confirmPromote(member)}
              onStepDown={() => confirmStepDown(member)}
              onDelete={() => confirmDelete(member)}
            />
          ))}
          {list.length === 1 && list[0]?.is_you ? (
            <AppText variant="label" color="textSecondary">
              {HINT_ONLY_YOU}
            </AppText>
          ) : null}
        </>
      ) : null}
    </ScrollView>
  );
}

interface CardProps {
  member: MemberOut;
  /** Some member action is running: every action is disabled. */
  busy: boolean;
  /** This person's action is the one running: show the spinner. */
  working: boolean;
  onPromote: () => void;
  onStepDown: () => void;
  onDelete: () => void;
}

function MemberCard({ member, busy, working, onPromote, onStepDown, onDelete }: CardProps) {
  const styles = useStyles();
  const theme = useTheme();
  const { user_id: id, name, role, is_you: isYou, actions } = member;
  const roleLabel = role === 'owner' ? 'Owner' : 'Member';
  const caption =
    isYou && role === 'owner' && !actions.includes('make_member')
      ? CAPTION_LAST_OWNER
      : !isYou && role === 'owner'
        ? CAPTION_OTHER_OWNER
        : null;

  return (
    <Card testID={`member-${id}`} style={styles.card}>
      <View
        style={styles.nameRow}
        accessible
        accessibilityLabel={`${name}, ${roleLabel}${isYou ? ', you' : ''}`}
      >
        <AppText variant="cardTitle" style={styles.name}>
          {name}
        </AppText>
        {isYou ? <RoleBadge kind="you" /> : null}
        <View style={styles.spacer} />
        <RoleBadge kind={role} testID={`member-role-${id}`} />
      </View>
      <AppText variant="label" color="textSecondary">
        {member.email}
      </AppText>

      {working ? (
        <View style={styles.working} accessible accessibilityState={{ busy: true }}>
          <ActivityIndicator color={theme.colors.primaryText} />
        </View>
      ) : actions.length > 0 ? (
        <View style={styles.actions}>
          {actions.includes('make_owner') ? (
            <PrimaryButton
              title={ACTION_MAKE_OWNER}
              variant="link"
              disabled={busy}
              onPress={onPromote}
              accessibilityLabel={makeOwnerLabel(name)}
              testID={`button-make-owner-${id}`}
            />
          ) : null}
          {actions.includes('make_member') ? (
            <PrimaryButton
              title={ACTION_STEP_DOWN}
              variant="link"
              disabled={busy}
              onPress={onStepDown}
              accessibilityLabel={ACTION_STEP_DOWN}
              testID={`button-step-down-${id}`}
            />
          ) : null}
          {actions.includes('delete') ? (
            <PrimaryButton
              title={ACTION_DELETE}
              variant="dangerLink"
              disabled={busy}
              onPress={onDelete}
              accessibilityLabel={deleteAccountLabel(name)}
              testID={`button-delete-account-${id}`}
            />
          ) : null}
        </View>
      ) : null}
      {caption && !working ? (
        <AppText variant="label" color="textSecondary">
          {caption}
        </AppText>
      ) : null}
    </Card>
  );
}

function MembersSkeleton() {
  const styles = useStyles();
  return (
    <View accessible accessibilityLabel={MEMBERS_LOADING_LABEL} accessibilityState={{ busy: true }}>
      {[0, 1, 2].map((i) => (
        <Card key={i} style={styles.card}>
          <Skeleton variant="cardTitle" width="55%" />
          <View style={styles.skeletonGap} />
          <Skeleton variant="label" width="40%" />
        </Card>
      ))}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  screen: { flex: 1, backgroundColor: t.colors.background },
  content: { padding: t.space.screen },
  card: { marginBottom: t.space.cardGap, gap: t.space.xs },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: t.space.sm },
  name: { flexShrink: 1 },
  spacer: { flex: 1 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', columnGap: t.space.lg },
  working: { minHeight: t.size.touch, justifyContent: 'center', alignItems: 'flex-start' },
  skeletonGap: { height: t.space.sm },
}));
