import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';

import { useAppLockOffer } from '../applock/useAppLockOffer';
import AutomationsScreen from '../screens/AutomationsScreen';
import DashboardScreen from '../screens/DashboardScreen';
import RoomsScreen from '../screens/RoomsScreen';
import SettingsScreen from '../screens/SettingsScreen';
import MainTabBar from './MainTabBar';
import type { MainTabParamList } from './types';

const Tab = createBottomTabNavigator<MainTabParamList>();

/** Home, Rooms, Automations and Settings (design 003, 5.1). Back from a tab goes to Home. */
export default function MainTabs() {
  useAppLockOffer(); // the one-time fingerprint offer after a login
  return (
    <Tab.Navigator
      tabBar={(props) => <MainTabBar {...props} />}
      screenOptions={{ headerShown: false }}
      backBehavior="firstRoute"
    >
      <Tab.Screen name="Home" component={DashboardScreen} />
      <Tab.Screen name="Rooms" component={RoomsScreen} />
      <Tab.Screen name="Automations" component={AutomationsScreen} />
      <Tab.Screen name="Settings" component={SettingsScreen} />
    </Tab.Navigator>
  );
}
