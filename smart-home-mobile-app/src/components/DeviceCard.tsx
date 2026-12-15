import { View } from 'react-native';

import { makeStyles } from '../theme/makeStyles';
import type { StateKey } from '../theme/theme';
import AppText from './AppText';
import Card from './Card';
import type { IconName } from './Icon';
import IconTile from './IconTile';
import Toggle from './Toggle';

export interface DeviceCardProps {
  name: string;
  icon: IconName;
  kind: Exclude<StateKey, 'deviceOff'>;
  on: boolean;
  /** For example "On · 60%". */
  status: string;
  onToggle: (next: boolean) => void;
  disabled?: boolean;
  testID?: string;
}

/**
 * A device with a state glow. The glow is a `boxShadow` (New Architecture, Android 9+); the
 * state colour border and the tinted tile show the state on older phones too. The card body is
 * not a button: the toggle is the control.
 */
export default function DeviceCard({
  name,
  icon,
  kind,
  on,
  status,
  onToggle,
  disabled,
  testID,
}: DeviceCardProps) {
  const styles = useStyles();
  return (
    <Card glow={on ? kind : undefined} style={styles.card} testID={testID}>
      <View style={styles.top}>
        <IconTile icon={icon} tone={on ? kind : 'neutral'} filled={on} />
        <Toggle
          tone={kind}
          value={on}
          onValueChange={onToggle}
          accessibilityLabel={name}
          disabled={disabled}
          testID={testID ? `${testID}-toggle` : undefined}
        />
      </View>
      <AppText variant="cardTitle" numberOfLines={2} style={styles.name}>
        {name}
      </AppText>
      <AppText variant="label" color={on ? `state.${kind}` : 'textSecondary'}>
        {status}
      </AppText>
    </Card>
  );
}

const useStyles = makeStyles((t) => ({
  card: { flex: 1, minHeight: t.size.deviceCardMin },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  name: { marginTop: t.space.sm },
}));
