import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';

interface Props {
  title: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  /** `link` is a text-only button for secondary actions. */
  variant?: 'primary' | 'link';
  accessibilityLabel?: string;
}

export default function PrimaryButton({
  title,
  onPress,
  loading = false,
  disabled = false,
  variant = 'primary',
  accessibilityLabel,
}: Props) {
  const inactive = disabled || loading;
  const isLink = variant === 'link';
  return (
    <Pressable
      onPress={inactive ? undefined : onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: inactive, busy: loading }}
      style={[styles.base, isLink ? styles.link : styles.primary, inactive && styles.inactive]}
    >
      {loading ? (
        <ActivityIndicator color={isLink ? '#1A5FD0' : '#fff'} />
      ) : (
        <Text style={isLink ? styles.linkText : styles.primaryText}>{title}</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  primary: { backgroundColor: '#1A5FD0', paddingHorizontal: 16 },
  link: { backgroundColor: 'transparent' },
  inactive: { opacity: 0.6 },
  primaryText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  linkText: { color: '#1A5FD0', fontSize: 16, fontWeight: '600' },
});
