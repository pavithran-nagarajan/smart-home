import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  RefreshControl,
  ScrollView,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { logout } from '../api/auth';
import { NetworkError } from '../api/errors';
import { GENERIC_MESSAGE } from '../api/errorMessages';
import { ME_QUERY_KEY, useMe } from '../api/me';
import AppText from '../components/AppText';
import ErrorBanner from '../components/ErrorBanner';
import IconButton from '../components/IconButton';
import ListGroup from '../components/ListGroup';
import ListRow from '../components/ListRow';
import NavCard from '../components/NavCard';
import SectionHeader from '../components/SectionHeader';
import ServerCard, { type ServerStatus } from '../components/ServerCard';
import Skeleton from '../components/Skeleton';
import StatusBanner from '../components/StatusBanner';
import { firstName, greetingFor } from '../home/greeting';
import {
  ACCOUNT_CAPTION,
  ACCOUNT_TITLE,
  MEMBERS_CAPTION,
  MEMBERS_HINT,
  MEMBERS_TITLE,
  YOUR_HOME,
} from '../members/messages';
import type { HomeTabProps } from '../navigation/types';
import { displayAddress } from '../server/address';
import { useAuthStore } from '../store/authStore';
import { useServerStore } from '../store/serverStore';
import { makeStyles } from '../theme/makeStyles';
import { useTheme } from '../theme/ThemeProvider';
import {
  CAMERAS_SUBTITLE,
  CAMERAS_TITLE,
  DOOR_SENSORS_SUBTITLE,
  DOOR_SENSORS_TITLE,
  LOGOUT_LABEL,
  NO_DEVICES_MESSAGE,
  NO_DEVICES_TITLE,
  RECENT_ALERTS_SUBTITLE,
  RECENT_ALERTS_TITLE,
  SECURITY,
  YOUR_HOME_SERVER,
} from '../ui/messages';

export const OFFLINE_BANNER = "Can't reach your home server";

/** Above this font scale the two nav cards stack (design 003, Q9). */
const STACK_FONT_SCALE = 1.3;

type Props = HomeTabProps<'Home'>;

export default function DashboardScreen({ navigation }: Props) {
  const styles = useStyles();
  const theme = useTheme();
  const { fontScale } = useWindowDimensions();
  const activeServer = useServerStore((state) =>
    state.servers.find((server) => server.id === state.activeServerId),
  );
  const signOut = useAuthStore((state) => state.signOut);
  const { data, isPending, isError, error, refetch } = useMe();
  const [loggingOut, setLoggingOut] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const queryClient = useQueryClient();
  // Bumped on focus and when the app returns to the foreground, so the greeting follows the clock.
  const [, setClockTick] = useState(0);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') setClockTick((n) => n + 1);
    });
    return () => subscription.remove();
  }, []);

  // Catch up on role changes made elsewhere when this screen comes back into view
  // (not on the first mount, where the just-fetched or seeded data is used).
  const wasAway = useRef(false);
  useEffect(() => {
    const unsubscribeBlur = navigation.addListener('blur', () => {
      wasAway.current = true;
    });
    const unsubscribeFocus = navigation.addListener('focus', () => {
      setClockTick((n) => n + 1); // recompute the greeting even when no data changed
      if (!wasAway.current) return;
      wasAway.current = false;
      void queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
    });
    return () => {
      unsubscribeBlur();
      unsubscribeFocus();
    };
  }, [navigation, queryClient]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refetch();
    } finally {
      setRefreshing(false);
    }
  }, [refetch]);

  const confirmLogout = () => {
    Alert.alert('Log out?', 'You will need to sign in again.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Log out',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            setLoggingOut(true);
            try {
              await logout();
            } catch {
              // Ignored on purpose: local state is cleared either way (design 001, section 8).
            }
            // Signing out switches to the Login stack, which unmounts this screen.
            await signOut();
          })();
        },
      },
    ]);
  };

  const showBanner = isError && !data;
  const bannerMessage = error instanceof NetworkError ? OFFLINE_BANNER : GENERIC_MESSAGE;
  const serverTitle = data?.home.name ?? activeServer?.homeName ?? YOUR_HOME_SERVER;
  const serverAddress = activeServer ? displayAddress(activeServer.baseUrl) : null;
  // Offline only from the app's own /me attempts; an answer from the server (even an error) is
  // "connected" (design 003, 7.2).
  const serverStatus: ServerStatus =
    isError && error instanceof NetworkError
      ? 'offline'
      : isPending && !data
        ? 'checking'
        : 'connected';

  // Computed on every render, so it follows the clock on refocus and refresh.
  const greeting = greetingFor(new Date());
  const name = data ? firstName(data.user.name) : null;
  const stackCards = fontScale > STACK_FONT_SCALE;

  return (
    <SafeAreaView edges={['top']} style={styles.safe}>
      <ScrollView
        testID="dashboard-scroll"
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void onRefresh()}
            accessibilityLabel="Pull to refresh"
            colors={[theme.colors.primary]}
            progressBackgroundColor={theme.colors.surface}
          />
        }
      >
        <View style={styles.header}>
          {data ? (
            <View
              style={styles.greeting}
              accessible
              accessibilityRole="header"
              accessibilityLabel={`${greeting}, ${name}`}
            >
              <AppText color="textSecondary">{`${greeting},`}</AppText>
              <AppText variant="display">{name}</AppText>
            </View>
          ) : isPending ? (
            <View
              style={styles.greeting}
              accessible
              accessibilityLabel="Loading your home"
              accessibilityState={{ busy: true }}
            >
              <AppText color="textSecondary">{`${greeting},`}</AppText>
              <Skeleton variant="display" width="40%" />
            </View>
          ) : (
            <View
              style={styles.greeting}
              accessible
              accessibilityRole="header"
              accessibilityLabel={greeting}
            >
              <AppText color="textSecondary">{greeting}</AppText>
            </View>
          )}
          <IconButton
            variant="tonal"
            icon="logout"
            accessibilityLabel={LOGOUT_LABEL}
            testID="button-logout"
            onPress={confirmLogout}
            loading={loggingOut}
          />
        </View>

        {serverAddress ? (
          <View style={styles.block}>
            <ServerCard
              title={serverTitle}
              address={serverAddress}
              status={serverStatus}
              onSwitch={() => navigation.navigate('SwitchServer')}
            />
          </View>
        ) : null}

        {showBanner ? (
          <ErrorBanner
            message={bannerMessage}
            actionLabel="Retry"
            onAction={() => void refetch()}
          />
        ) : null}

        <View style={styles.block}>
          <StatusBanner tone="neutral" title={NO_DEVICES_TITLE} message={NO_DEVICES_MESSAGE} />
        </View>

        {data || isError ? (
          <>
            <SectionHeader title={YOUR_HOME} />
            <View style={stackCards ? styles.cardsColumn : styles.cardsRow}>
              {data?.home.role === 'owner' ? (
                <NavCard
                  title={MEMBERS_TITLE}
                  caption={MEMBERS_CAPTION}
                  icon="group"
                  accessibilityHint={MEMBERS_HINT}
                  onPress={() => navigation.navigate('Members')}
                  testID="card-members"
                  style={stackCards ? styles.stackedCard : undefined}
                />
              ) : null}
              <NavCard
                title={ACCOUNT_TITLE}
                caption={ACCOUNT_CAPTION}
                icon="person"
                onPress={() => navigation.navigate('Account')}
                testID="card-account"
                style={stackCards ? styles.stackedCard : undefined}
              />
            </View>
          </>
        ) : null}

        <SectionHeader title={SECURITY} />
        <ListGroup>
          <ListRow
            testID="security-cameras"
            icon="videocam"
            title={CAMERAS_TITLE}
            subtitle={CAMERAS_SUBTITLE}
            trailing="soon"
          />
          <ListRow
            testID="security-door-sensors"
            icon="sensor_door"
            title={DOOR_SENSORS_TITLE}
            subtitle={DOOR_SENSORS_SUBTITLE}
            trailing="soon"
          />
          <ListRow
            testID="security-recent-alerts"
            icon="notifications"
            title={RECENT_ALERTS_TITLE}
            subtitle={RECENT_ALERTS_SUBTITLE}
            trailing="soon"
          />
        </ListGroup>
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = makeStyles((t) => ({
  safe: { flex: 1, backgroundColor: t.colors.background },
  content: { padding: t.space.screen, paddingBottom: t.space.screen + t.space.lg },
  header: {
    minHeight: t.size.row,
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: t.space.md,
  },
  greeting: { flex: 1, marginRight: t.space.md },
  block: { marginBottom: t.space.cardGap },
  cardsRow: { flexDirection: 'row', gap: t.space.cardGap },
  stackedCard: { flex: 0, alignSelf: 'stretch' },
  cardsColumn: { flexDirection: 'column', gap: t.space.cardGap },
}));
