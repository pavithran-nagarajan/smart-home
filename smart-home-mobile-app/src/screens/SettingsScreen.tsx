import { useEffect, useState } from 'react';
import { AppState, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useMe } from '../api/me';
import { useAppLockStore } from '../applock/appLockStore';
import { getLockAvailability, type LockAvailability } from '../applock/biometrics';
import {
  SETTINGS_ON_NOTE,
  SETTINGS_SECTION,
  SETTINGS_SWITCH_SUBTITLE,
  SETTINGS_SWITCH_TITLE,
  TURN_ON_FAILED,
  UNAVAILABLE_NO_FINGERPRINT,
  UNAVAILABLE_NO_HARDWARE,
  UNAVAILABLE_NO_SCREEN_LOCK,
  UNAVAILABLE_UNKNOWN,
} from '../applock/messages';
import AppText from '../components/AppText';
import Icon from '../components/Icon';
import ListGroup from '../components/ListGroup';
import ListRow from '../components/ListRow';
import SectionHeader from '../components/SectionHeader';
import Toggle from '../components/Toggle';
import { ACCOUNT_TITLE, MEMBERS_TITLE, YOUR_HOME } from '../members/messages';
import type { HomeTabProps } from '../navigation/types';
import { displayAddress } from '../server/address';
import { usePreferencesStore } from '../store/preferencesStore';
import { useServerStore } from '../store/serverStore';
import { makeStyles } from '../theme/makeStyles';
import type { ThemePreference } from '../theme/theme';
import { useThemePreference } from '../theme/ThemeProvider';
import {
  APPEARANCE,
  SETTINGS_ACCOUNT_SUBTITLE,
  SETTINGS_MEMBERS_SUBTITLE,
  SETTINGS_TITLE,
  SWITCH_SERVER_TITLE,
  THEME_DARK,
  THEME_LABEL,
  THEME_LIGHT,
  SETTING_SAVE_FAILED,
  THEME_SYSTEM,
  THEME_SYSTEM_NOTE,
} from '../ui/messages';

const THEME_OPTIONS: {
  value: ThemePreference;
  title: string;
  icon: 'dark_mode' | 'light_mode' | 'contrast';
  testID: string;
}[] = [
  { value: 'dark', title: THEME_DARK, icon: 'dark_mode', testID: 'theme-option-dark' },
  { value: 'light', title: THEME_LIGHT, icon: 'light_mode', testID: 'theme-option-light' },
  { value: 'system', title: THEME_SYSTEM, icon: 'contrast', testID: 'theme-option-system' },
];

type Props = HomeTabProps<'Settings'>;

const UNAVAILABLE_TEXT: Record<Exclude<LockAvailability, 'available'>, string> = {
  noHardware: UNAVAILABLE_NO_HARDWARE,
  noScreenLock: UNAVAILABLE_NO_SCREEN_LOCK,
  noFingerprint: UNAVAILABLE_NO_FINGERPRINT,
  unknown: UNAVAILABLE_UNKNOWN,
};

/** Theme choice and the doors to Account, Members and Switch server (design 003, 7.4). */
export default function SettingsScreen({ navigation }: Props) {
  const styles = useStyles();
  const { preference, setPreference, saveFailed } = useThemePreference();
  const { data } = useMe();
  const activeServer = useServerStore((state) =>
    state.servers.find((server) => server.id === state.activeServerId),
  );
  const isOwner = data?.home.role === 'owner';

  const appLockEnabled = usePreferencesStore((state) => state.appLockEnabled);
  const prompting = useAppLockStore((state) => state.prompting);
  const [availability, setAvailability] = useState<LockAvailability | null>(null);
  const [turnOnFailed, setTurnOnFailed] = useState(false);

  // Read on mount, on focus and when the app comes back: the user may have added a fingerprint in
  // the phone's settings meanwhile. Bumping `recheck` reads it again.
  const [recheck, setRecheck] = useState(0);
  useEffect(() => {
    let alive = true;
    const refresh = () => {
      void getLockAvailability().then((result) => {
        if (alive) setAvailability(result);
      });
    };
    refresh();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    const unsubscribeFocus = navigation.addListener('focus', refresh);
    return () => {
      alive = false;
      subscription.remove();
      unsubscribeFocus();
    };
  }, [navigation, recheck]);

  const onToggleAppLock = async (next: boolean) => {
    setTurnOnFailed(false);
    if (!next) {
      await useAppLockStore.getState().disable();
      return;
    }
    const result = await useAppLockStore.getState().enable();
    if (result === 'failed') setTurnOnFailed(true);
    if (result === 'unavailable') setRecheck((n) => n + 1);
  };
  const lockUnavailable = availability !== 'available';

  return (
    <SafeAreaView edges={['top']} style={styles.safe}>
      <ScrollView testID="screen-settings" contentContainerStyle={styles.content}>
        <AppText variant="display" accessibilityRole="header">
          {SETTINGS_TITLE}
        </AppText>

        <SectionHeader title={APPEARANCE} />
        <ListGroup accessibilityRole="radiogroup" accessibilityLabel={THEME_LABEL}>
          {THEME_OPTIONS.map((option) => {
            const checked = preference === option.value;
            return (
              <ListRow
                key={option.value}
                testID={option.testID}
                title={option.title}
                icon={option.icon}
                compact
                accessibilityRole="radio"
                checked={checked}
                onPress={() => void setPreference(option.value)}
                trailing={
                  <Icon
                    name={checked ? 'radio_button_checked' : 'radio_button_unchecked'}
                    filled={checked}
                    color={checked ? 'primaryText' : 'textSecondary'}
                  />
                }
              />
            );
          })}
        </ListGroup>
        <AppText variant="label" color="textSecondary" style={styles.note}>
          {THEME_SYSTEM_NOTE}
        </AppText>
        {saveFailed ? (
          <AppText variant="label" color="alertText" style={styles.note}>
            {SETTING_SAVE_FAILED}
          </AppText>
        ) : null}

        <SectionHeader title={SETTINGS_SECTION} />
        <ListGroup>
          <ListRow
            icon="fingerprint"
            title={SETTINGS_SWITCH_TITLE}
            subtitle={SETTINGS_SWITCH_SUBTITLE}
            trailing={
              <Toggle
                testID="switch-app-lock"
                accessibilityLabel={SETTINGS_SWITCH_TITLE}
                value={appLockEnabled}
                disabled={(lockUnavailable && !appLockEnabled) || prompting}
                onValueChange={(next) => void onToggleAppLock(next)}
              />
            }
          />
        </ListGroup>
        {appLockEnabled ? (
          <AppText variant="label" color="textSecondary" style={styles.note} testID="app-lock-note">
            {SETTINGS_ON_NOTE}
          </AppText>
        ) : availability !== null && availability !== 'available' ? (
          <AppText
            variant="label"
            color="textSecondary"
            style={styles.note}
            testID="app-lock-unavailable"
          >
            {UNAVAILABLE_TEXT[availability]}
          </AppText>
        ) : null}
        {turnOnFailed ? (
          <AppText variant="label" color="alertText" style={styles.note} testID="app-lock-error">
            {TURN_ON_FAILED}
          </AppText>
        ) : null}

        <SectionHeader title={YOUR_HOME} />
        <ListGroup>
          <ListRow
            testID="settings-account"
            icon="person"
            title={ACCOUNT_TITLE}
            subtitle={SETTINGS_ACCOUNT_SUBTITLE}
            trailing="chevron"
            onPress={() => navigation.navigate('Account')}
          />
          {isOwner ? (
            <ListRow
              testID="settings-members"
              icon="group"
              title={MEMBERS_TITLE}
              subtitle={SETTINGS_MEMBERS_SUBTITLE}
              trailing="chevron"
              onPress={() => navigation.navigate('Members')}
            />
          ) : null}
          <ListRow
            testID="settings-switch-server"
            icon="swap_horiz"
            title={SWITCH_SERVER_TITLE}
            subtitle={activeServer ? displayAddress(activeServer.baseUrl) : undefined}
            trailing="chevron"
            onPress={() => navigation.navigate('SwitchServer')}
          />
        </ListGroup>
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = makeStyles((t) => ({
  safe: { flex: 1, backgroundColor: t.colors.background },
  content: { padding: t.space.screen, paddingBottom: t.space.screen + t.space.lg },
  note: { marginTop: t.space.sm },
}));
