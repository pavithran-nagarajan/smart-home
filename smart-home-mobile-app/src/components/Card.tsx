import type { ReactNode } from 'react';
import { View, type AccessibilityRole, type StyleProp, type ViewStyle } from 'react-native';

import type { StateKey } from '../theme/theme';
import { useTheme } from '../theme/ThemeProvider';
import { makeStyles } from '../theme/makeStyles';

export interface CardProps {
  children: ReactNode;
  padded?: boolean;
  /** Layout only (flex, margins). */
  style?: StyleProp<ViewStyle>;
  testID?: string;
  /** Shows a state glow: the border takes the state colour and a halo is drawn. */
  glow?: StateKey;
  accessibilityRole?: AccessibilityRole;
  accessibilityLabel?: string;
}

export default function Card({
  children,
  padded = true,
  style,
  testID,
  glow,
  accessibilityRole,
  accessibilityLabel,
}: CardProps) {
  const theme = useTheme();
  const styles = useStyles();
  return (
    <View
      testID={testID}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel}
      style={[
        styles.card,
        padded && styles.padded,
        glow !== undefined && { borderColor: theme.state[glow], boxShadow: theme.glow[glow] },
        style,
      ]}
    >
      {children}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  card: {
    backgroundColor: t.colors.surface,
    borderRadius: t.radius.card,
    borderWidth: t.border.hairline,
    borderColor: t.colors.outline,
    boxShadow: t.elevation.card,
  },
  padded: { padding: t.space.md },
}));
