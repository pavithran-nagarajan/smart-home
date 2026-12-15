import { ActivityIndicator, Pressable } from 'react-native';

import { makeStyles } from '../theme/makeStyles';
import { useTheme } from '../theme/ThemeProvider';
import AppText, { type TextColor } from './AppText';
import { kebab } from './kebab';

interface Props {
  title: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  /**
   * `link` is a text-only button for secondary actions. `danger` is a red filled button and
   * `dangerLink` is red text, for destructive actions.
   */
  variant?: 'primary' | 'link' | 'danger' | 'dangerLink';
  accessibilityLabel?: string;
  /** Defaults to `button-<title in kebab case>`, for end-to-end tests. */
  testID?: string;
}

export default function PrimaryButton({
  title,
  onPress,
  loading = false,
  disabled = false,
  variant = 'primary',
  accessibilityLabel,
  testID,
}: Props) {
  const theme = useTheme();
  const styles = useStyles();
  const inactive = disabled || loading;
  const isLink = variant === 'link' || variant === 'dangerLink';
  const isDanger = variant === 'danger' || variant === 'dangerLink';
  const textColor: TextColor = isLink
    ? isDanger
      ? 'alertText'
      : 'primaryText'
    : isDanger
      ? 'onAlertFill'
      : 'onPrimaryFill';
  const fill = isDanger ? theme.colors.alertFill : theme.colors.primaryFill;
  const fillPressed = isDanger ? theme.colors.alertFillPressed : theme.colors.primaryFillPressed;

  return (
    <Pressable
      testID={testID ?? `button-${kebab(title)}`}
      onPress={inactive ? undefined : onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: inactive, busy: loading }}
      style={({ pressed }) => [
        styles.base,
        isLink ? styles.link : styles.filled,
        !isLink && { backgroundColor: pressed ? fillPressed : fill },
        isLink && pressed && styles.linkPressed,
        inactive && styles.inactive,
      ]}
    >
      {loading ? (
        <ActivityIndicator
          color={
            isLink
              ? isDanger
                ? theme.colors.alertText
                : theme.colors.primaryText
              : isDanger
                ? theme.colors.onAlertFill
                : theme.colors.onPrimaryFill
          }
        />
      ) : (
        <AppText variant="bodyStrong" color={textColor}>
          {title}
        </AppText>
      )}
    </Pressable>
  );
}

const useStyles = makeStyles((t) => ({
  base: {
    minHeight: t.size.touch,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filled: {
    alignSelf: 'stretch',
    borderRadius: t.radius.button,
    paddingHorizontal: t.space.lg,
  },
  link: { alignSelf: 'flex-start', minWidth: t.size.touch, backgroundColor: 'transparent' },
  linkPressed: { opacity: t.opacity.pressed },
  inactive: { opacity: t.opacity.disabled },
}));
