import { Pressable, StyleSheet, Text, View } from 'react-native';

interface Props {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

/** Inline error. Announced to screen readers when it appears. */
export default function ErrorBanner({ message, actionLabel, onAction }: Props) {
  return (
    <View style={styles.banner}>
      <Text style={styles.message} accessibilityRole="alert" accessibilityLiveRegion="assertive">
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
          <Text style={styles.actionText}>{actionLabel}</Text>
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
  message: { color: '#8A1C14', fontSize: 15 },
  action: { marginTop: 8, minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  actionText: { color: '#8A1C14', fontWeight: '700', textDecorationLine: 'underline' },
});
