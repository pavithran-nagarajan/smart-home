import { Text } from 'react-native';

import { ICON_GLYPHS, type IconName } from '../theme/iconGlyphs';
import { iconFontStyle } from '../theme/tokens';
import { useTheme } from '../theme/ThemeProvider';
import { makeStyles } from '../theme/makeStyles';
import { resolveTextColor, type TextColor } from './AppText';

export type { IconName };

export interface IconProps {
  name: IconName;
  filled?: boolean;
  color?: TextColor;
}

/** A Material Symbols glyph from the bundled font. Always 24 dp, never scales, never read aloud. */
export default function Icon({ name, filled = false, color = 'textPrimary' }: IconProps) {
  const theme = useTheme();
  const styles = useStyles();
  return (
    <Text
      allowFontScaling={false}
      accessible={false}
      importantForAccessibility="no"
      style={[
        styles.icon,
        filled ? iconFontStyle.filled : iconFontStyle.outline,
        { color: resolveTextColor(theme, color) },
      ]}
    >
      {String.fromCodePoint(ICON_GLYPHS[name])}
    </Text>
  );
}

const useStyles = makeStyles((t) => ({
  icon: {
    fontSize: t.size.icon,
    lineHeight: t.size.icon,
    width: t.size.icon,
    height: t.size.icon,
    textAlign: 'center',
    includeFontPadding: false,
  },
}));
