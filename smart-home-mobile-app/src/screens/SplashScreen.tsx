import { ActivityIndicator, Image, View } from 'react-native';

import { useTheme } from '../theme/ThemeProvider';
import { makeStyles } from '../theme/makeStyles';

// No visible text: the splash also shows before Inter has loaded (design 003, 7.1).
export default function SplashScreen() {
  const styles = useStyles();
  const theme = useTheme();
  return (
    <View style={styles.container} accessible accessibilityLabel="Loading Smart Home">
      <Image
        source={require('../../assets/splash-icon.png')}
        style={styles.logo}
        accessibilityIgnoresInvertColors
      />
      <ActivityIndicator
        size="large"
        color={theme.colors.primary}
        style={styles.spinner}
        accessibilityLabel="Loading"
      />
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: t.colors.background,
  },
  logo: { width: t.size.splashLogo, height: t.size.splashLogo },
  spinner: { marginTop: t.space.lg },
}));
