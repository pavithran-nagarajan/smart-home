import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import FormScrollView from '../components/FormScrollView';
import PrimaryButton from '../components/PrimaryButton';
import TextField from '../components/TextField';
import type {
  AppStackParamList,
  AuthStackParamList,
  ServerSetupStackParamList,
} from '../navigation/types';
import { displayAddress } from '../server/address';
import { checkServer, ServerCheckError, type CheckedServer } from '../server/checkServer';
import { E9, E10, E11 } from '../server/messages';
import { ServerLimitError, ServerStorageError, type SavedServer } from '../server/serverStorage';
import { useAuthStore } from '../store/authStore';
import { useServerStore } from '../store/serverStore';

export type ServerScreenMode = 'firstRun' | 'change' | 'switch';

interface Props {
  mode: ServerScreenMode;
  navigation: { goBack: () => void };
}

type Busy = { kind: 'add' } | { kind: 'row'; id: string } | null;

function messageFor(error: unknown): string {
  if (error instanceof ServerCheckError) return error.message;
  if (error instanceof ServerLimitError) return E11;
  if (error instanceof ServerStorageError) return E9;
  return E9;
}

function rowName(server: SavedServer): string {
  return server.homeName ?? displayAddress(server.baseUrl);
}

/**
 * Server page (design 8.5): register a server by address, or pick a saved one.
 * One component for the three modes; the navigator decides where it is shown.
 */
export default function ServerScreen({ mode, navigation }: Props) {
  const servers = useServerStore((state) => state.servers);
  const activeServerId = useServerStore((state) => state.activeServerId);
  const saveAndActivate = useServerStore((state) => state.saveAndActivate);
  const switchToServer = useAuthStore((state) => state.switchToServer);

  const [address, setAddress] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const showList = mode !== 'firstRun' && servers.length > 0;
  const sorted = [...servers].sort((a, b) => b.lastUsedAt.localeCompare(a.lastUsedAt));
  const heading = mode === 'firstRun' ? 'Connect your Smart Home server' : 'Choose a server';
  const checking = busy !== null;

  /** Make the checked server the active one, the way each mode needs. */
  const activate = async (target: CheckedServer) => {
    if (mode === 'firstRun') {
      await saveAndActivate(target);
    } else if (mode === 'change') {
      await saveAndActivate(target);
      navigation.goBack();
    } else {
      const result = await switchToServer(target);
      if (result === 'same') navigation.goBack();
    }
  };

  const registerServer = async () => {
    setFieldError(null);
    setListError(null);
    setBusy({ kind: 'add' });
    try {
      const target = await checkServer(address);
      if (!mounted.current) return; // Back was pressed during the check: cancel.
      await activate(target);
    } catch (error) {
      if (mounted.current) setFieldError(messageFor(error));
    } finally {
      if (mounted.current) setBusy(null);
    }
  };

  const chooseSaved = async (server: SavedServer) => {
    if (server.id === activeServerId) {
      navigation.goBack();
      return;
    }
    setFieldError(null);
    setListError(null);
    setBusy({ kind: 'row', id: server.id });
    try {
      const target = await checkServer(server.baseUrl);
      if (!mounted.current) return; // Back was pressed during the check: cancel.
      if (target.serverId !== server.id) {
        if (mounted.current) setListError(E10);
        return;
      }
      await activate(target);
    } catch (error) {
      if (mounted.current) setListError(messageFor(error));
    } finally {
      if (mounted.current) setBusy(null);
    }
  };

  return (
    <FormScrollView contentContainerStyle={styles.content}>
      <Text style={styles.title} accessibilityRole="header">
        {heading}
      </Text>
      {mode === 'firstRun' ? (
        <Text style={styles.intro}>Enter the address of the Smart Home server in your home.</Text>
      ) : null}

      {showList ? (
        <View style={styles.list}>
          <Text style={styles.sectionTitle} accessibilityRole="header">
            Saved servers
          </Text>
          {sorted.map((server) => {
            const current = server.id === activeServerId;
            const address_ = displayAddress(server.baseUrl);
            const loading = busy?.kind === 'row' && busy.id === server.id;
            return (
              <Pressable
                key={server.id}
                testID={`server-row-${server.id}`}
                onPress={checking ? undefined : () => void chooseSaved(server)}
                disabled={checking}
                accessibilityRole="button"
                accessibilityLabel={`${rowName(server)}, ${address_}${current ? ', current server' : ''}`}
                accessibilityState={{ disabled: checking, busy: loading }}
                style={[styles.row, checking && styles.rowDisabled]}
              >
                <View style={styles.rowText}>
                  <Text style={styles.rowTitle}>{rowName(server)}</Text>
                  <Text style={styles.rowSubtitle}>{address_}</Text>
                </View>
                {loading ? <Text style={styles.rowTag}>Checking...</Text> : null}
                {current ? <Text style={styles.rowTag}>Current</Text> : null}
              </Pressable>
            );
          })}
          {listError ? (
            <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">
              {listError}
            </Text>
          ) : null}
        </View>
      ) : null}

      <TextField
        label="Server address"
        value={address}
        onChangeText={setAddress}
        error={fieldError ?? undefined}
        hint="For example 192.168.1.20:8000 or https://home.example.com"
        editable={!checking}
        keyboardType="url"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        returnKeyType="go"
        onSubmitEditing={() => void registerServer()}
      />
      <PrimaryButton
        title="Register my server"
        onPress={() => void registerServer()}
        loading={busy?.kind === 'add'}
        disabled={checking}
      />
    </FormScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 24, flexGrow: 1, justifyContent: 'center' },
  title: { fontSize: 28, fontWeight: '700', marginBottom: 12 },
  intro: { fontSize: 16, color: '#5F6B7A', marginBottom: 24 },
  list: { marginBottom: 24 },
  sectionTitle: { fontSize: 14, fontWeight: '600', marginBottom: 6 },
  row: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#B6BEC9',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 8,
    backgroundColor: '#fff',
  },
  rowDisabled: { opacity: 0.6 },
  rowText: { flex: 1 },
  rowTitle: { fontSize: 16, fontWeight: '600' },
  rowSubtitle: { fontSize: 13, color: '#5F6B7A', marginTop: 2 },
  rowTag: { fontSize: 13, fontWeight: '600', color: '#1A5FD0', marginLeft: 8 },
  error: { color: '#B3261E', fontSize: 13, marginTop: 4 },
});

type SetupProps = NativeStackScreenProps<ServerSetupStackParamList, 'ServerSetup'>;
type ChangeProps = NativeStackScreenProps<AuthStackParamList, 'ChangeServer'>;
type SwitchProps = NativeStackScreenProps<AppStackParamList, 'SwitchServer'>;

export function ServerSetupScreen({ navigation }: SetupProps) {
  return <ServerScreen mode="firstRun" navigation={navigation} />;
}

export function ChangeServerScreen({ navigation }: ChangeProps) {
  return <ServerScreen mode="change" navigation={navigation} />;
}

export function SwitchServerScreen({ navigation }: SwitchProps) {
  return <ServerScreen mode="switch" navigation={navigation} />;
}
