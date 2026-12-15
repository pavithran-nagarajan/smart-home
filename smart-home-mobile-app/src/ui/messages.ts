// New user-facing strings of the UI rework (design 003, 7.11). The design 001 and 002 message
// modules (members/messages.ts, server/messages.ts) are unchanged.

// Home
export const GREETING_MORNING = 'Good morning';
export const GREETING_AFTERNOON = 'Good afternoon';
export const GREETING_EVENING = 'Good evening';
export const YOUR_HOME_SERVER = 'Your home server';

export const STATUS_CONNECTED = 'Connected';
export const STATUS_OFFLINE = 'Offline';
export const STATUS_CHECKING = 'Checking';
export const connectedLabel = (address: string): string => `Connected to server ${address}`;
export const offlineLabel = (address: string): string => `Offline. Can't reach server ${address}`;
export const checkingLabel = (address: string): string => `Checking server ${address}`;

export const SWITCH = 'Switch';
export const SWITCH_SERVER_LABEL = 'Switch server';

export const NO_DEVICES_TITLE = 'No devices yet';
export const NO_DEVICES_MESSAGE = 'Add cameras and sensors to monitor your home.';

export const SECURITY = 'Security';
export const CAMERAS_TITLE = 'Cameras';
export const CAMERAS_SUBTITLE = 'Live view and recordings';
export const DOOR_SENSORS_TITLE = 'Door sensors';
export const DOOR_SENSORS_SUBTITLE = 'Open and close status';
export const RECENT_ALERTS_TITLE = 'Recent alerts';
export const RECENT_ALERTS_SUBTITLE = 'Activity from your devices';

export const SOON = 'Soon';
export const comingSoonLabel = (title: string, subtitle: string): string =>
  `${title}, ${subtitle}, coming soon`;

export const LOGOUT_LABEL = 'Logout';

// Tabs
export const TAB_HOME = 'Home';
export const TAB_ROOMS = 'Rooms';
export const TAB_AUTOMATIONS = 'Automations';
export const TAB_SETTINGS = 'Settings';

// Rooms and Automations
export const ROOMS_TITLE = 'Rooms';
export const ROOMS_SOON_TITLE = 'Rooms are coming soon';
export const ROOMS_SOON_MESSAGE = "Soon you'll be able to group cameras and sensors by room.";
export const AUTOMATIONS_TITLE = 'Automations';
export const AUTOMATIONS_SOON_TITLE = 'Automations are coming soon';
export const AUTOMATIONS_SOON_MESSAGE =
  "Soon you'll be able to choose what happens when a camera or sensor notices something.";

// Settings
export const SETTINGS_TITLE = 'Settings';
export const APPEARANCE = 'Appearance';
export const THEME_LABEL = 'Theme';
export const THEME_DARK = 'Dark';
export const THEME_LIGHT = 'Light';
export const THEME_SYSTEM = 'Use device setting';
export const THEME_SYSTEM_NOTE = "Use device setting follows your phone's dark mode.";
export const THEME_SAVE_FAILED =
  "Couldn't save your choice on this phone. It applies until you close the app.";
export const SETTINGS_ACCOUNT_SUBTITLE = 'Your details and account';
export const SETTINGS_MEMBERS_SUBTITLE = 'Manage people and registration';
export const SWITCH_SERVER_TITLE = 'Switch server';

// Development only
export const DEVELOPER = 'Developer';
export const DESIGN_PREVIEW = 'Design preview';
export const DESIGN_PREVIEW_SUBTITLE = 'Components in both themes';
