import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';

import BottomNavBar, { type BottomNavItem } from '../components/BottomNavBar';
import { TAB_AUTOMATIONS, TAB_HOME, TAB_ROOMS, TAB_SETTINGS } from '../ui/messages';
import type { MainTabParamList } from './types';

const ITEMS: (BottomNavItem & { key: keyof MainTabParamList })[] = [
  { key: 'Home', label: TAB_HOME, icon: 'home', testID: 'tab-home' },
  { key: 'Rooms', label: TAB_ROOMS, icon: 'meeting_room', testID: 'tab-rooms' },
  { key: 'Automations', label: TAB_AUTOMATIONS, icon: 'auto_mode', testID: 'tab-automations' },
  { key: 'Settings', label: TAB_SETTINGS, icon: 'settings', testID: 'tab-settings' },
];

/** Adapts React Navigation's tab bar props to the shared BottomNavBar. */
export default function MainTabBar({ state, navigation }: BottomTabBarProps) {
  const activeKey = state.routes[state.index]?.name ?? 'Home';

  const onSelect = (key: string) => {
    const route = state.routes.find((r) => r.name === key);
    if (!route) return;
    const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
    if (activeKey !== key && !event.defaultPrevented) {
      navigation.navigate(route.name, route.params);
    }
  };

  return <BottomNavBar items={ITEMS} activeKey={activeKey} onSelect={onSelect} />;
}
