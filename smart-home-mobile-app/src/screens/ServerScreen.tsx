import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, Alert, View } from 'react-native';

import AppText from '../components/AppText';
import FormScrollView from '../components/FormScrollView';
import ListGroup from '../components/ListGroup';
import ListRow from '../components/ListRow';
import Pill from '../components/Pill';
import PrimaryButton from '../components/PrimaryButton';
import SectionHeader from '../components/SectionHeader';
import TextField from '../components/TextField';
import type {
  AppStackParamList,
  AuthStackParamList,
  ServerSetupStackParamList,
} from '../navigation/types';
import { displayAddress } from '../server/address';
import { checkServer, ServerCheckError, type CheckedServer } from '../server/checkServer';
import {
  E9,
  E10,
  E11,
  REMOVE,
  REMOVE_ACTIVE_EXTRA,
  REMOVE_CANCEL,
  REMOVE_CONFIRM,
  REMOVE_TEXT,
  REMOVING,
  removeLabel,
  removeTitle,
  removedAnnouncement,
} from '../server/messages';
import { ServerLimitError, ServerStorageError, type SavedServer } from '../server/serverStorage';
import { useAuthStore } from '../store/authStore';
import { useServerStore } from '../store/serverStore';
import { makeStyles } from '../theme/makeStyles';
import { useTheme } from '../theme/ThemeProvider';

export type ServerScreenMode = 'firstRun' | 'change' | 'switch';

interface Props {
  mode: ServerScreenMode;
  navigation: { goBack: () => void };
}

type Busy = { kind: 'add' } | { kind: 'row'; id: string } | { kind: 'remove'; id: string } | null;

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
  const styles = useStyles();
  const theme = useTheme();
  const servers = useServerStore((state) => state.servers);
  const activeServerId = useServerStore((state) => state.activeServerId);
  const openServer = useAuthStore((state) => state.openServer);
  const removeServer = useAuthStore((state) => state.removeServer);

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

  const showList = servers.length > 0;
  const sorted = [...servers].sort((a, b) => b.lastUsedAt.localeCompare(a.lastUsedAt));
  const heading = showList ? 'Choose a server' : 'Connect your Smart Home server';
  const checking = busy !== null;

  /**
   * Open the checked server. When it is already active the page closes; otherwise the navigator
   * moves to that server's Home or Login by itself (design update 4.7).
   */
  const activate = async (target: CheckedServer) => {
    const result = await openServer(target);
    if (result === 'same') navigation.goBack();
  };

  const doRemove = async (server: SavedServer) => {
    setFieldError(null);
    setListError(null);
    setBusy({ kind: 'remove', id: server.id });
    try {
      await removeServer(server.id);
      AccessibilityInfo.announceForAccessibility(removedAnnouncement(rowName(server)));
    } catch (error) {
      if (mounted.current) setListError(messageFor(error));
    } finally {
      if (mounted.current) setBusy(null);
    }
  };

  const askRemove = (server: SavedServer) => {
    const name = rowName(server);
    const extra = server.id === activeServerId ? REMOVE_ACTIVE_EXTRA : '';
    Alert.alert(removeTitle(name), `${REMOVE_TEXT}${extra}`, [
      { text: REMOVE_CANCEL, style: 'cancel' },
      { text: REMOVE_CONFIRM, style: 'destructive', onPress: () => void doRemove(server) },
    ]);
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
      <AppText variant="display" accessibilityRole="header" style={styles.title}>
        {heading}
      </AppText>
      {!showList ? (
        <AppText color="textSecondary" style={styles.intro}>
          Enter the address of the Smart Home server in your home.
        </AppText>
      ) : null}

      {showList ? (
        <View style={styles.list}>
          <SectionHeader title="Saved servers" />
          <ListGroup>
            {sorted.map((server) => {
              const current = server.id === activeServerId;
              const address_ = displayAddress(server.baseUrl);
              const loading =
                (busy?.kind === 'row' || busy?.kind === 'remove') && busy.id === server.id;
              const removing = busy?.kind === 'remove' && busy.id === server.id;
              return (
                <View key={server.id} style={styles.serverRow}>
                  <View style={styles.rowMain}>
                    <ListRow
                      testID={`server-row-${server.id}`}
                      icon="dns"
                      title={rowName(server)}
                      subtitle={address_}
                      onPress={() => void chooseSaved(server)}
                      disabled={checking}
                      busy={loading}
                      accessibilityLabel={`${rowName(server)}, ${address_}${current ? ', current server' : ''}`}
                      trailing={
                        loading ? (
                          <View style={styles.checking}>
                            <ActivityIndicator color={theme.colors.primaryText} />
                            <AppText variant="label" color="primaryText">
                              {removing ? REMOVING : 'Checking...'}
                            </AppText>
                          </View>
                        ) : current ? (
                          <Pill text="Current" tone="primary" />
                        ) : undefined
                      }
                    />
                  </View>
                  <PrimaryButton
                    title={REMOVE}
                    variant="dangerLink"
                    accessibilityLabel={removeLabel(rowName(server))}
                    testID={`button-remove-server-${server.id}`}
                    disabled={checking}
                    onPress={() => askRemove(server)}
                  />
                </View>
              );
            })}
          </ListGroup>
          {listError ? (
            <AppText
              variant="label"
              color="alertText"
              style={styles.error}
              accessibilityRole="alert"
              accessibilityLiveRegion="polite"
            >
              {listError}
            </AppText>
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

const useStyles = makeStyles((t) => ({
  content: { padding: t.space.screen, flexGrow: 1, justifyContent: 'center' },
  title: { marginBottom: t.space.sm },
  intro: { marginBottom: t.space.lg },
  list: { marginBottom: t.space.lg },
  serverRow: { flexDirection: 'row', alignItems: 'center', paddingRight: t.space.sm },
  rowMain: { flex: 1 },
  checking: { flexDirection: 'row', alignItems: 'center', gap: t.space.sm },
  error: { marginTop: t.space.sm },
}));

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
