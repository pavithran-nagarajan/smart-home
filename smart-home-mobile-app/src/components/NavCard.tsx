import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';

import { makeStyles } from '../theme/makeStyles';
import AppText from './AppText';
import Card from './Card';
import Icon, { type IconName } from './Icon';
import IconTile from './IconTile';

interface Props {
  title: string;
  caption: string;
  icon: IconName;
  onPress: () => void;
  accessibilityHint?: string;
  testID?: string;
  /** Layout only (for example `flex: 0` when the cards are stacked). */
  style?: StyleProp<ViewStyle>;
}

/** A pressable card that opens another screen: icon tile, chevron, title and caption. */
export default function NavCard({
  title,
  caption,
  icon,
  onPress,
  accessibilityHint,
  testID,
  style,
}: Props) {
  const styles = useStyles();
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={accessibilityHint}
      style={[styles.pressable, style]}
    >
      {({ pressed }) => (
        <Card pressed={pressed} style={styles.card}>
          <View style={styles.top}>
            <IconTile icon={icon} tone="primary" />
            <Icon name="chevron_right" color="textSecondary" />
          </View>
          <AppText variant="cardTitle" style={styles.title}>
            {title}
          </AppText>
          <AppText variant="label" color="textSecondary">
            {caption}
          </AppText>
        </Card>
      )}
    </Pressable>
  );
}

const useStyles = makeStyles((t) => ({
  pressable: { flex: 1, minHeight: t.size.navCardMin },
  card: { flex: 1 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { marginTop: t.space.md },
}));
