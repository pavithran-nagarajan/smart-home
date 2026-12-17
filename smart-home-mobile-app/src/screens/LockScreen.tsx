import { Image, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAppLockStore } from '../applock/appLockStore';
import { LOCK_TEXT, LOCK_TITLE, UNLOCK_BUTTON } from '../applock/messages';
import AppText from '../components/AppText';
import PrimaryButton from '../components/PrimaryButton';
import { makeStyles } from '../theme/makeStyles';

interface Props {
  /** `cover` is the plain icon drawn over the app while it is in the background. */
  mode: 'locked' | 'cover';
}

/**
 * Shown instead of the app while it is locked (design 004, 4.7). It reads no household data: no
 * server, home, user or query state, only the lock state and the theme.
 */
export default function LockScreen({ mode }: Props) {
  const styles = useStyles();
  const prompting = useAppLockStore((state) => state.prompting);
  const error = useAppLockStore((state) => state.error);
  const unlock = useAppLockStore((state) => state.unlock);

  const icon = (
    <Image
      source={require('../../assets/splash-icon.png')}
      style={styles.logo}
      accessibilityIgnoresInvertColors
    />
  );

  if (mode === 'cover') {
    return (
      <SafeAreaView style={styles.container}>
        <View testID="app-lock-cover" accessible accessibilityLabel={LOCK_TITLE}>
          {icon}
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <View testID="screen-app-lock" style={styles.column}>
        {icon}
        <AppText variant="title" accessibilityRole="header" style={styles.title}>
          {LOCK_TITLE}
        </AppText>
        <AppText color="textSecondary" style={styles.text}>
          {LOCK_TEXT}
        </AppText>
        <View style={styles.button}>
          <PrimaryButton title={UNLOCK_BUTTON} onPress={() => void unlock()} loading={prompting} />
        </View>
        {error ? (
          <AppText
            variant="label"
            color="alertText"
            testID="app-lock-error"
            accessibilityLiveRegion="polite"
            style={styles.text}
          >
            {error}
          </AppText>
        ) : null}
      </View>
    </SafeAreaView>
  );
}

const useStyles = makeStyles((t) => ({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: t.colors.background,
    padding: t.space.screen,
  },
  column: { alignItems: 'center', alignSelf: 'stretch' },
  logo: { width: t.size.splashLogo, height: t.size.splashLogo },
  title: { marginTop: t.space.lg, textAlign: 'center' },
  text: { marginTop: t.space.sm, textAlign: 'center' },
  button: { marginTop: t.space.lg, alignSelf: 'stretch' },
}));
