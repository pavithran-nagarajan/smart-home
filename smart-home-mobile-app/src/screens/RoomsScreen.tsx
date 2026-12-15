import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import AppText from '../components/AppText';
import ComingSoonView from '../components/ComingSoonView';
import { makeStyles } from '../theme/makeStyles';
import { ROOMS_SOON_MESSAGE, ROOMS_SOON_TITLE, ROOMS_TITLE } from '../ui/messages';

export default function RoomsScreen() {
  const styles = useStyles();
  return (
    <SafeAreaView edges={['top']} style={styles.safe}>
      <View style={styles.content}>
        <AppText variant="display" accessibilityRole="header">
          {ROOMS_TITLE}
        </AppText>
        <ComingSoonView
          icon="meeting_room"
          title={ROOMS_SOON_TITLE}
          message={ROOMS_SOON_MESSAGE}
          testID="screen-rooms"
        />
      </View>
    </SafeAreaView>
  );
}

const useStyles = makeStyles((t) => ({
  safe: { flex: 1, backgroundColor: t.colors.background },
  content: { flex: 1, padding: t.space.screen },
}));
