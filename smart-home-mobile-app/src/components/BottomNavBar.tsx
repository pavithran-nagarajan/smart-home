import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { makeStyles } from '../theme/makeStyles';
import AppText from './AppText';
import Icon, { type IconName } from './Icon';

export interface BottomNavItem {
  key: string;
  label: string;
  icon: IconName;
  testID: string;
}

interface Props {
  items: BottomNavItem[];
  activeKey: string;
  onSelect: (key: string) => void;
}

/** The bottom tab bar: a pill behind the active icon, labels always visible. */
export default function BottomNavBar({ items, activeKey, onSelect }: Props) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  return (
    <View accessibilityRole="tablist" style={[styles.bar, { paddingBottom: insets.bottom }]}>
      {items.map((item) => {
        const active = item.key === activeKey;
        return (
          <Pressable
            key={item.key}
            testID={item.testID}
            onPress={() => onSelect(item.key)}
            accessibilityRole="tab"
            accessibilityLabel={item.label}
            accessibilityState={{ selected: active }}
            style={styles.item}
          >
            <View style={[styles.pill, active && styles.pillActive]}>
              <Icon
                name={item.icon}
                filled={active}
                color={active ? 'primaryText' : 'textSecondary'}
              />
            </View>
            <AppText
              variant="caption"
              color={active ? 'primaryText' : 'textSecondary'}
              style={styles.label}
            >
              {item.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  bar: {
    flexDirection: 'row',
    minHeight: t.size.tabBar,
    backgroundColor: t.colors.surface,
    borderTopWidth: t.border.hairline,
    borderTopColor: t.colors.outline,
  },
  item: {
    flex: 1,
    minHeight: t.size.touch,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pill: {
    width: t.size.tabPillWidth,
    height: t.size.tabPillHeight,
    borderRadius: t.radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillActive: { backgroundColor: t.colors.primaryContainer },
  label: { marginTop: t.space.xs },
}));
