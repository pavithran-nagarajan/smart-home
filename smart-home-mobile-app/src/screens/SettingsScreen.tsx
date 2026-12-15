import { ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useMe } from '../api/me';
import AppText from '../components/AppText';
import Icon from '../components/Icon';
import ListGroup from '../components/ListGroup';
import ListRow from '../components/ListRow';
import SectionHeader from '../components/SectionHeader';
import { ACCOUNT_TITLE, MEMBERS_TITLE, YOUR_HOME } from '../members/messages';
import type { HomeTabProps } from '../navigation/types';
import { displayAddress } from '../server/address';
import { useServerStore } from '../store/serverStore';
import { makeStyles } from '../theme/makeStyles';
import type { ThemePreference } from '../theme/theme';
import { useThemePreference } from '../theme/ThemeProvider';
import {
  APPEARANCE,
  DESIGN_PREVIEW,
  DESIGN_PREVIEW_SUBTITLE,
  DEVELOPER,
  SETTINGS_ACCOUNT_SUBTITLE,
  SETTINGS_MEMBERS_SUBTITLE,
  SETTINGS_TITLE,
  SWITCH_SERVER_TITLE,
  THEME_DARK,
  THEME_LABEL,
  THEME_LIGHT,
  THEME_SAVE_FAILED,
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

/** Theme choice and the doors to Account, Members and Switch server (design 003, 7.4). */
export default function SettingsScreen({ navigation }: Props) {
  const styles = useStyles();
  const { preference, setPreference, saveFailed } = useThemePreference();
  const { data } = useMe();
  const activeServer = useServerStore((state) =>
    state.servers.find((server) => server.id === state.activeServerId),
  );
  const isOwner = data?.home.role === 'owner';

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
            {THEME_SAVE_FAILED}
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

        {__DEV__ ? (
          <>
            <SectionHeader title={DEVELOPER} />
            <ListGroup>
              <ListRow
                testID="settings-design-preview"
                icon="palette"
                title={DESIGN_PREVIEW}
                subtitle={DESIGN_PREVIEW_SUBTITLE}
                trailing="chevron"
                onPress={() => navigation.navigate('DesignPreview')}
              />
            </ListGroup>
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = makeStyles((t) => ({
  safe: { flex: 1, backgroundColor: t.colors.background },
  content: { padding: t.space.screen, paddingBottom: t.space.screen + t.space.lg },
  note: { marginTop: t.space.sm },
}));
