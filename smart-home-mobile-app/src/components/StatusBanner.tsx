import { View } from 'react-native';

import { makeStyles } from '../theme/makeStyles';
import AppText from './AppText';
import Card from './Card';
import IconTile from './IconTile';

export interface StatusBannerProps {
  tone: 'neutral' | 'secure' | 'alert';
  title: string;
  message: string;
  testID?: string;
}

/**
 * The status line of the Home screen. Only `neutral` is used in this stage: the secure state
 * must not be claimed before sensors report (requirement 003, 6).
 */
export default function StatusBanner({
  tone,
  title,
  message,
  testID = 'status-banner',
}: StatusBannerProps) {
  const styles = useStyles();
  const body = (
    <>
      {tone === 'neutral' ? (
        <IconTile icon="info" tone="neutral" />
      ) : tone === 'secure' ? (
        <IconTile icon="verified_user" tone="secure" filled />
      ) : (
        <IconTile icon="error" tone="alert" />
      )}
      <View style={styles.text}>
        <AppText variant="cardTitle">{title}</AppText>
        <AppText variant="label" color="textSecondary">
          {message}
        </AppText>
      </View>
    </>
  );
  const common = {
    testID,
    accessible: true,
    accessibilityLabel: `${title}. ${message}`,
    accessibilityRole: tone === 'alert' ? ('alert' as const) : ('summary' as const),
  };
  if (tone === 'neutral') {
    return (
      <Card style={styles.row} {...common}>
        {body}
      </Card>
    );
  }
  return (
    <View
      style={[styles.row, styles.tinted, tone === 'secure' ? styles.secure : styles.alert]}
      {...common}
    >
      {body}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: t.space.md },
  tinted: { borderRadius: t.radius.card, padding: t.space.md },
  secure: { backgroundColor: t.colors.secureContainer },
  alert: { backgroundColor: t.colors.alertContainer },
  text: { flex: 1 },
}));
