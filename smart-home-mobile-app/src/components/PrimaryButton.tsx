import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';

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
  const inactive = disabled || loading;
  const isLink = variant === 'link' || variant === 'dangerLink';
  const isDanger = variant === 'danger' || variant === 'dangerLink';
  return (
    <Pressable
      testID={
        testID ??
        `button-${title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')}`
      }
      onPress={inactive ? undefined : onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: inactive, busy: loading }}
      style={[
        styles.base,
        isLink ? styles.link : isDanger ? styles.danger : styles.primary,
        inactive && styles.inactive,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={isLink ? (isDanger ? '#B3261E' : '#1A5FD0') : '#fff'} />
      ) : (
        <Text
          style={isLink ? (isDanger ? styles.dangerLinkText : styles.linkText) : styles.primaryText}
        >
          {title}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  primary: { backgroundColor: '#1A5FD0', paddingHorizontal: 16 },
  danger: { backgroundColor: '#B3261E', paddingHorizontal: 16 },
  link: { backgroundColor: 'transparent' },
  inactive: { opacity: 0.6 },
  primaryText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  linkText: { color: '#1A5FD0', fontSize: 16, fontWeight: '600' },
  dangerLinkText: { color: '#B3261E', fontSize: 16, fontWeight: '600' },
});
