import { Pressable, StyleSheet, Text, View } from 'react-native';

interface Props {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  /** `info` is a calm blue-grey notice (for example "You've been signed out"). */
  tone?: 'error' | 'info';
}

/** Inline error or notice. Announced to screen readers when it appears. */
export default function ErrorBanner({ message, actionLabel, onAction, tone = 'error' }: Props) {
  const info = tone === 'info';
  return (
    <View style={[styles.banner, info && styles.bannerInfo]}>
      <Text
        style={[styles.message, info && styles.messageInfo]}
        accessibilityRole="alert"
        accessibilityLiveRegion={info ? 'polite' : 'assertive'}
      >
        {message}
      </Text>
      {actionLabel && onAction ? (
        <Pressable
          onPress={onAction}
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
          style={styles.action}
          hitSlop={8}
        >
          <Text style={[styles.actionText, info && styles.messageInfo]}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    backgroundColor: '#FDECEA',
    borderColor: '#D93025',
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
    marginBottom: 12,
  },
  bannerInfo: { backgroundColor: '#EAF1FB', borderColor: '#9DB7DB' },
  message: { color: '#8A1C14', fontSize: 15 },
  messageInfo: { color: '#1B3A63' },
  action: { marginTop: 8, minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  actionText: { color: '#8A1C14', fontWeight: '700', textDecorationLine: 'underline' },
});
