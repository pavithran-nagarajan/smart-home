import { View } from 'react-native';

import { makeStyles } from '../theme/makeStyles';
import { useTheme } from '../theme/ThemeProvider';
import AppText, { type TextColor } from './AppText';

export type PillTone = 'soon' | 'primary' | 'neutral' | 'outline';

const TEXT_COLOR: Record<PillTone, TextColor> = {
  soon: 'soonText',
  primary: 'primaryText',
  neutral: 'textSecondary',
  outline: 'textPrimary',
};

export interface PillProps {
  text: string;
  tone: PillTone;
  testID?: string;
}

/** A small label (Soon, Owner, You, Member). Not a focus stop on its own. */
export default function Pill({ text, tone, testID }: PillProps) {
  const theme = useTheme();
  const styles = useStyles();
  const background = {
    soon: theme.colors.soonContainer,
    primary: theme.colors.primaryContainer,
    neutral: theme.colors.surfaceRaised,
    outline: 'transparent',
  }[tone];
  return (
    <View
      testID={testID}
      style={[styles.pill, { backgroundColor: background }, tone === 'outline' && styles.outline]}
    >
      <AppText variant="captionStrong" color={TEXT_COLOR[tone]}>
        {text}
      </AppText>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  pill: {
    alignSelf: 'flex-start',
    borderRadius: t.radius.pill,
    paddingHorizontal: t.space.pillX,
    paddingVertical: t.space.hair,
  },
  outline: { borderWidth: t.border.hairline, borderColor: t.colors.outlineStrong },
}));
