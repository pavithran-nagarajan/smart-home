import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

export default function SplashScreen() {
  return (
    <View style={styles.container} accessibilityLabel="Loading Smart Home">
      <Text style={styles.title} accessibilityRole="header">
        Smart Home
      </Text>
      <ActivityIndicator size="large" accessibilityLabel="Loading" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' },
  title: { fontSize: 28, fontWeight: '600', marginBottom: 16 },
});
