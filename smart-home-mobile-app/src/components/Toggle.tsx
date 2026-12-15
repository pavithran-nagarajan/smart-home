import { Switch, View } from 'react-native';

import type { StateKey } from '../theme/theme';
import { useTheme } from '../theme/ThemeProvider';
import { makeStyles } from '../theme/makeStyles';

export interface ToggleProps {
  value: boolean;
  onValueChange: (value: boolean) => void;
  accessibilityLabel: string;
  /** `primary` for settings, a state key for device switches. */
  tone?: 'primary' | StateKey;
  disabled?: boolean;
  testID?: string;
}

/** The only place the core `Switch` is used (design 003, 4.1). A 48 x 48 touch area. */
export default function Toggle({
  value,
  onValueChange,
  accessibilityLabel,
  tone = 'primary',
  disabled = false,
  testID,
}: ToggleProps) {
  const theme = useTheme();
  const styles = useStyles();
  const onTrack = tone === 'primary' ? theme.colors.primary : theme.state[tone];
  const offTrack = tone === 'primary' ? theme.colors.outlineStrong : theme.state.deviceOff;
  return (
    <View style={[styles.box, disabled && styles.disabled]}>
      <Switch
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        trackColor={{ false: offTrack, true: onTrack }}
        thumbColor={theme.colors.thumb}
        accessibilityRole="switch"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ checked: value, disabled }}
        testID={testID}
      />
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  box: {
    minWidth: t.size.touch,
    minHeight: t.size.touch,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: { opacity: t.opacity.disabled },
}));
