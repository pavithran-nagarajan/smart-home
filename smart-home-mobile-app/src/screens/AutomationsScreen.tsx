import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import AppText from '../components/AppText';
import ComingSoonView from '../components/ComingSoonView';
import { makeStyles } from '../theme/makeStyles';
import {
  AUTOMATIONS_SOON_MESSAGE,
  AUTOMATIONS_SOON_TITLE,
  AUTOMATIONS_TITLE,
} from '../ui/messages';

export default function AutomationsScreen() {
  const styles = useStyles();
  return (
    <SafeAreaView edges={['top']} style={styles.safe}>
      <View style={styles.content}>
        <AppText variant="display" accessibilityRole="header">
          {AUTOMATIONS_TITLE}
        </AppText>
        <ComingSoonView
          icon="auto_mode"
          title={AUTOMATIONS_SOON_TITLE}
          message={AUTOMATIONS_SOON_MESSAGE}
          testID="screen-automations"
        />
      </View>
    </SafeAreaView>
  );
}

const useStyles = makeStyles((t) => ({
  safe: { flex: 1, backgroundColor: t.colors.background },
  content: { flex: 1, padding: t.space.screen },
}));
