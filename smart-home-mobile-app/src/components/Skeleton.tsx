import { View } from 'react-native';

import type { TypeVariant } from '../theme/theme';
import { useTheme } from '../theme/ThemeProvider';
import { makeStyles } from '../theme/makeStyles';

export interface SkeletonProps {
  /** The text style this bar stands in for: its line height becomes the bar height. */
  variant: TypeVariant;
  width: `${number}%`;
}

export default function Skeleton({ variant, width }: SkeletonProps) {
  const theme = useTheme();
  const styles = useStyles();
  return (
    <View
      accessible={false}
      style={[styles.bar, { width, height: theme.type[variant].lineHeight }]}
    />
  );
}

const useStyles = makeStyles((t) => ({
  bar: { backgroundColor: t.colors.surfaceRaised, borderRadius: t.radius.tile },
}));
