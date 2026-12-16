import { View } from 'react-native';

import {
  STATUS_CHECKING,
  STATUS_CONNECTED,
  STATUS_OFFLINE,
  SWITCH,
  SWITCH_SERVER_LABEL,
  checkingLabel,
  connectedLabel,
  offlineLabel,
} from '../ui/messages';
import { makeStyles } from '../theme/makeStyles';
import { useTheme } from '../theme/ThemeProvider';
import AppText from './AppText';
import Card from './Card';
import IconTile from './IconTile';
import PrimaryButton from './PrimaryButton';

export type ServerStatus = 'checking' | 'connected' | 'offline';

interface Props {
  title: string;
  address: string;
  status: ServerStatus;
  onSwitch: () => void;
  switchDisabled?: boolean;
}

/** The connected home server on the Home screen: name, status line and the Switch link. */
export default function ServerCard({ title, address, status, onSwitch, switchDisabled }: Props) {
  const styles = useStyles();
  const theme = useTheme();
  const dot =
    status === 'connected'
      ? theme.stateText.secure
      : status === 'offline'
        ? theme.stateText.alert
        : theme.stateText.deviceOff;
  const statusLabel =
    status === 'connected'
      ? connectedLabel(address)
      : status === 'offline'
        ? offlineLabel(address)
        : checkingLabel(address);

  return (
    <Card testID="server-card">
      <View style={styles.row}>
        <IconTile icon="home" tone="primary" />
        <View style={styles.text}>
          <AppText variant="cardTitle">{title}</AppText>
          <View style={styles.statusRow} accessible accessibilityLabel={statusLabel}>
            <View style={[styles.dot, { backgroundColor: dot }]} />
            {status === 'offline' ? (
              <AppText
                variant="label"
                color="textSecondary"
                style={styles.statusText}
                numberOfLines={1}
                ellipsizeMode="tail"
                testID="server-card-status"
              >
                <AppText variant="label" color="alertText">
                  {STATUS_OFFLINE}
                </AppText>
                {` · ${address}`}
              </AppText>
            ) : (
              <AppText
                variant="label"
                color="textSecondary"
                style={styles.statusText}
                numberOfLines={1}
                ellipsizeMode="tail"
                testID="server-card-status"
              >
                {`${status === 'connected' ? STATUS_CONNECTED : STATUS_CHECKING} · ${address}`}
              </AppText>
            )}
          </View>
        </View>
        <PrimaryButton
          title={SWITCH}
          variant="link"
          accessibilityLabel={SWITCH_SERVER_LABEL}
          testID="button-switch-server"
          onPress={onSwitch}
          disabled={switchDisabled}
        />
      </View>
    </Card>
  );
}

const useStyles = makeStyles((t) => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: t.space.md },
  text: { flex: 1 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: t.space.sm },
  dot: { width: t.size.dot, height: t.size.dot, borderRadius: t.radius.pill },
  statusText: { flexShrink: 1 },
}));
