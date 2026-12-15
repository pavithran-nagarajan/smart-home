import { View } from 'react-native';

import { makeStyles } from '../theme/makeStyles';
import AppText from './AppText';
import type { IconName } from './Icon';
import IconTile from './IconTile';

interface Props {
  icon: IconName;
  title: string;
  message: string;
  testID?: string;
}

/** A centred "this part is coming" panel for the tabs that have no content yet. */
export default function ComingSoonView({ icon, title, message, testID }: Props) {
  const styles = useStyles();
  return (
    <View style={styles.container} testID={testID}>
      <View style={styles.column}>
        <IconTile icon={icon} tone="primary" large />
        <AppText variant="title" accessibilityRole="header" style={styles.title}>
          {title}
        </AppText>
        <AppText color="textSecondary" style={styles.message}>
          {message}
        </AppText>
      </View>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: t.space.lg },
  column: { alignItems: 'center', maxWidth: t.size.textColumnMax, alignSelf: 'center' },
  title: { marginTop: t.space.md, textAlign: 'center' },
  message: { marginTop: t.space.sm, textAlign: 'center' },
}));
