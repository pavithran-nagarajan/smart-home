import { Pressable, StyleSheet, Text, View } from 'react-native';

interface Props {
  title: string;
  caption: string;
  onPress: () => void;
  accessibilityHint?: string;
  testID?: string;
}

/** A pressable card that opens another screen. Same look as ComingSoonCard, plus a chevron. */
export default function NavCard({ title, caption, onPress, accessibilityHint, testID }: Props) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={accessibilityHint}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
    >
      <View style={styles.text}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.caption}>{caption}</Text>
      </View>
      <Text style={styles.chevron} importantForAccessibility="no" accessibilityElementsHidden>
        ›
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    minHeight: 64,
    backgroundColor: '#F3F5F8',
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
  },
  pressed: { backgroundColor: '#E3E7ED' },
  text: { flex: 1 },
  title: { fontSize: 18, fontWeight: '600', marginBottom: 4 },
  caption: { fontSize: 14, color: '#5F6B7A' },
  chevron: { fontSize: 28, color: '#5F6B7A', marginLeft: 12 },
});
