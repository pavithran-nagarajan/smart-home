import { View } from 'react-native';

import type { StateKey } from '../theme/theme';
import { useTheme } from '../theme/ThemeProvider';
import { makeStyles } from '../theme/makeStyles';
import type { TextColor } from './AppText';
import Icon, { type IconName } from './Icon';

export interface IconTileProps {
  icon: IconName;
  tone?: 'neutral' | 'primary' | StateKey;
  filled?: boolean;
  large?: boolean;
}

/** A rounded square holding one icon. Decorative: never an accessibility stop. */
export default function IconTile({ icon, tone = 'neutral', filled = false, large }: IconTileProps) {
  const theme = useTheme();
  const styles = useStyles();
  const isState = tone !== 'neutral' && tone !== 'primary';
  const background = isState ? theme.stateContainer[tone] : theme.colors.surfaceRaised;
  const color: TextColor =
    tone === 'neutral' ? 'textSecondary' : tone === 'primary' ? 'primaryText' : `state.${tone}`;
  return (
    <View
      accessible={false}
      style={[styles.tile, large && styles.large, { backgroundColor: background }]}
    >
      <Icon name={icon} filled={filled} color={color} />
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  tile: {
    width: t.size.iconTile,
    height: t.size.iconTile,
    borderRadius: t.radius.tile,
    alignItems: 'center',
    justifyContent: 'center',
  },
  large: { width: t.size.iconTileLarge, height: t.size.iconTileLarge },
}));
