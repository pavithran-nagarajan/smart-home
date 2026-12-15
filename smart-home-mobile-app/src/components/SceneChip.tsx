import { Pressable } from 'react-native';

import { makeStyles } from '../theme/makeStyles';
import AppText from './AppText';
import Icon, { type IconName } from './Icon';

export interface SceneChipProps {
  label: string;
  icon: IconName;
  selected: boolean;
  onPress: () => void;
  testID?: string;
}

/** A pill-shaped scene choice (Movie, Good night). */
export default function SceneChip({ label, icon, selected, onPress, testID }: SceneChipProps) {
  const styles = useStyles();
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      style={[styles.chip, selected ? styles.selected : styles.unselected]}
    >
      <Icon name={icon} filled={selected} color={selected ? 'primaryText' : 'textPrimary'} />
      <AppText
        variant={selected ? 'bodyStrong' : 'body'}
        color={selected ? 'primaryText' : 'textPrimary'}
      >
        {label}
      </AppText>
    </Pressable>
  );
}

const useStyles = makeStyles((t) => ({
  chip: {
    minHeight: t.size.touch,
    minWidth: t.size.touch,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: t.space.sm,
    paddingHorizontal: t.space.md,
    borderRadius: t.radius.pill,
  },
  selected: { backgroundColor: t.colors.primaryContainer },
  unselected: {
    backgroundColor: t.colors.surface,
    borderWidth: t.border.hairline,
    borderColor: t.colors.outline,
  },
}));
