import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import type { CompositeScreenProps, NavigatorScreenParams } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

export type ServerSetupStackParamList = {
  ServerSetup: undefined;
};

export type AuthStackParamList = {
  Login: undefined;
  Register: undefined;
  ChangeServer: undefined;
};

export type MainTabParamList = {
  Home: undefined;
  Rooms: undefined;
  Automations: undefined;
  Settings: undefined;
};

export type AppStackParamList = {
  Main: NavigatorScreenParams<MainTabParamList>;
  SwitchServer: undefined;
  Members: undefined;
  Account: undefined;
  DesignPreview: undefined;
};

/** Props of a tab screen: its own tab navigation plus the signed-in stack above it. */
export type HomeTabProps<T extends keyof MainTabParamList> = CompositeScreenProps<
  BottomTabScreenProps<MainTabParamList, T>,
  NativeStackScreenProps<AppStackParamList>
>;
