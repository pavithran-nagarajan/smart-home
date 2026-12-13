import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { logout } from '../api/auth';
import { NetworkError } from '../api/errors';
import { GENERIC_MESSAGE } from '../api/errorMessages';
import { useMe } from '../api/me';
import ComingSoonCard from '../components/ComingSoonCard';
import ErrorBanner from '../components/ErrorBanner';
import PrimaryButton from '../components/PrimaryButton';
import type { AppStackParamList } from '../navigation/types';
import { displayAddress } from '../server/address';
import { useAuthStore } from '../store/authStore';
import { useServerStore } from '../store/serverStore';

export const OFFLINE_BANNER = "Can't reach your home server";

type Props = NativeStackScreenProps<AppStackParamList, 'Dashboard'>;

export default function DashboardScreen({ navigation }: Props) {
  const activeServer = useServerStore((state) =>
    state.servers.find((server) => server.id === state.activeServerId),
  );
  const signOut = useAuthStore((state) => state.signOut);
  const { data, isPending, isError, error, refetch } = useMe();
  const [loggingOut, setLoggingOut] = useState(false);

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
              // Ignored on purpose: local state is cleared either way (design section 8).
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
  const homeName = data?.home.name ?? activeServer?.homeName ?? null;
  const serverAddress = activeServer ? displayAddress(activeServer.baseUrl) : null;

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <View style={styles.headerText}>
            {data ? (
              <>
                <Text style={styles.welcome} accessibilityRole="header">
                  Welcome, {data.user.name}
                </Text>
                {homeName ? <Text style={styles.home}>{homeName}</Text> : null}
              </>
            ) : isPending ? (
              <View
                accessible
                accessibilityLabel="Loading your home"
                accessibilityState={{ busy: true }}
              >
                <View style={[styles.skeleton, styles.skeletonTitle]} />
                <View style={[styles.skeleton, styles.skeletonSubtitle]} />
              </View>
            ) : (
              <Text style={styles.welcome} accessibilityRole="header">
                Welcome
              </Text>
            )}
            {serverAddress ? (
              <Text
                style={styles.server}
                accessibilityLabel={`Connected to server ${serverAddress}`}
              >
                Server: {serverAddress}
              </Text>
            ) : null}
          </View>
          <PrimaryButton
            title="Logout"
            variant="link"
            onPress={confirmLogout}
            loading={loggingOut}
            accessibilityLabel="Logout"
          />
        </View>

        <View style={styles.switchRow}>
          <PrimaryButton
            title="Switch server"
            variant="link"
            onPress={() => navigation.navigate('SwitchServer')}
            testID="button-switch-server"
          />
        </View>

        {showBanner ? (
          <ErrorBanner
            message={bannerMessage}
            actionLabel="Retry"
            onAction={() => void refetch()}
          />
        ) : null}

        <ComingSoonCard title="Cameras" />
        <ComingSoonCard title="Door sensors" />
        <ComingSoonCard title="Recent alerts" />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#fff' },
  content: { padding: 24 },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 20,
  },
  headerText: { flex: 1, marginRight: 12 },
  welcome: { fontSize: 24, fontWeight: '700' },
  home: { fontSize: 16, color: '#5F6B7A', marginTop: 4 },
  server: { fontSize: 13, color: '#5F6B7A', marginTop: 4 },
  switchRow: { alignItems: 'flex-start', marginBottom: 12 },
  skeleton: { backgroundColor: '#E3E7ED', borderRadius: 6 },
  skeletonTitle: { height: 28, width: '70%', marginBottom: 8 },
  skeletonSubtitle: { height: 18, width: '45%' },
});
