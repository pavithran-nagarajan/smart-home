import { StyleSheet, Text, View } from 'react-native';

interface Props {
  title: string;
}

export default function ComingSoonCard({ title }: Props) {
  return (
    <View style={styles.card} accessible accessibilityLabel={`${title}, coming soon`}>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.caption}>Coming soon</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#F3F5F8',
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
  },
  title: { fontSize: 18, fontWeight: '600', marginBottom: 4 },
  caption: { fontSize: 14, color: '#5F6B7A' },
});
