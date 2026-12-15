import { ActivityIndicator, Pressable } from 'react-native';

import { useTheme } from '../theme/ThemeProvider';
import { makeStyles } from '../theme/makeStyles';
import Icon, { type IconName } from './Icon';

export interface IconButtonProps {
  icon: IconName;
  onPress: () => void;
  accessibilityLabel: string;
  variant?: 'plain' | 'tonal';
  loading?: boolean;
  disabled?: boolean;
  testID?: string;
  filled?: boolean;
}

/** A 48 x 48 round icon button. The label is required: there is no visible text. */
export default function IconButton({
  icon,
  onPress,
  accessibilityLabel,
  variant = 'plain',
  loading = false,
  disabled = false,
  testID,
  filled = false,
}: IconButtonProps) {
  const theme = useTheme();
  const styles = useStyles();
  const inactive = disabled || loading;
  return (
    <Pressable
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: inactive, busy: loading }}
      testID={testID}
      style={({ pressed }) => [
        styles.base,
        variant === 'tonal' && styles.tonal,
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={theme.colors.primaryText} />
      ) : (
        <Icon name={icon} filled={filled} color="textPrimary" />
      )}
    </Pressable>
  );
}

const useStyles = makeStyles((t) => ({
  base: {
    minWidth: t.size.touch,
    minHeight: t.size.touch,
    width: t.size.touch,
    height: t.size.touch,
    borderRadius: t.radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tonal: {
    backgroundColor: t.colors.surface,
    borderWidth: t.border.hairline,
    borderColor: t.colors.outline,
  },
  pressed: { backgroundColor: t.colors.surfaceRaised },
  disabled: { opacity: t.opacity.disabled },
}));
