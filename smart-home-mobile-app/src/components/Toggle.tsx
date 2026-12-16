import { Switch, View } from 'react-native';

import type { StateKey, Theme } from '../theme/theme';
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

/**
 * Track colours, each at least 3:1 on the surface (WCAG 1.4.11). The on-track of a device uses
 * `stateText[tone]` (the same as `state[tone]` in dark, a darker shade in light); the off-track
 * is always `outlineStrong`.
 */
export function toggleTrackColors(
  theme: Theme,
  tone: 'primary' | StateKey,
): { on: string; off: string } {
  return {
    on: tone === 'primary' ? theme.colors.primary : theme.stateText[tone],
    off: theme.colors.outlineStrong,
  };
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
  const { on: onTrack, off: offTrack } = toggleTrackColors(theme, tone);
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
