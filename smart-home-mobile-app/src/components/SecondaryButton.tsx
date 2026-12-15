import { ActivityIndicator, Pressable } from 'react-native';

import { makeStyles } from '../theme/makeStyles';
import { useTheme } from '../theme/ThemeProvider';
import AppText from './AppText';
import { kebab } from './kebab';

interface Props {
  title: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
  /** Defaults to `button-<title in kebab case>`, like PrimaryButton. */
  testID?: string;
}

/** An outlined button for the second action on a surface (never the primary one). */
export default function SecondaryButton({
  title,
  onPress,
  loading = false,
  disabled = false,
  accessibilityLabel,
  testID,
}: Props) {
  const theme = useTheme();
  const styles = useStyles();
  const inactive = disabled || loading;
  return (
    <Pressable
      testID={testID ?? `button-${kebab(title)}`}
      onPress={inactive ? undefined : onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: inactive, busy: loading }}
      style={({ pressed }) => [styles.base, pressed && styles.pressed, inactive && styles.inactive]}
    >
      {loading ? (
        <ActivityIndicator color={theme.colors.primaryText} />
      ) : (
        <AppText variant="bodyStrong" color="primaryText">
          {title}
        </AppText>
      )}
    </Pressable>
  );
}

const useStyles = makeStyles((t) => ({
  base: {
    minHeight: t.size.touch,
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: t.border.hairline,
    borderColor: t.colors.outlineStrong,
    borderRadius: t.radius.button,
    paddingHorizontal: t.space.lg,
    backgroundColor: 'transparent',
  },
  pressed: { backgroundColor: t.colors.surfaceRaised },
  inactive: { opacity: t.opacity.disabled },
}));
