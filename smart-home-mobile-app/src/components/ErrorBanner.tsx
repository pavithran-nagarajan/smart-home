import { View } from 'react-native';

import { makeStyles } from '../theme/makeStyles';
import AppText from './AppText';
import Icon from './Icon';
import PrimaryButton from './PrimaryButton';

interface Props {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  /** `info` is a calm notice (for example "You've been signed out"). */
  tone?: 'error' | 'info';
}

/** Inline error or notice. Announced to screen readers when it appears. */
export default function ErrorBanner({ message, actionLabel, onAction, tone = 'error' }: Props) {
  const styles = useStyles();
  const info = tone === 'info';
  return (
    <View style={[styles.banner, info ? styles.info : styles.error]}>
      <Icon name={info ? 'info' : 'error'} color={info ? 'primaryText' : 'alertText'} />
      <View style={styles.body}>
        <AppText
          variant="label"
          accessibilityRole="alert"
          accessibilityLiveRegion={info ? 'polite' : 'assertive'}
        >
          {message}
        </AppText>
        {actionLabel && onAction ? (
          <PrimaryButton variant="link" title={actionLabel} onPress={onAction} />
        ) : null}
      </View>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  banner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: t.space.sm,
    borderRadius: t.radius.tile,
    padding: t.space.md,
    marginBottom: t.space.cardGap,
  },
  error: { backgroundColor: t.colors.alertContainer },
  info: { backgroundColor: t.colors.primaryContainer },
  body: { flex: 1 },
}));
