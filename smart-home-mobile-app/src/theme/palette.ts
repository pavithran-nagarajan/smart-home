// The only file (besides the helpers in theme.ts) that holds colour literals. Design 003, 2.1.

export type Scheme = 'dark' | 'light';
export type StateKey = 'lightOn' | 'cooling' | 'heating' | 'secure' | 'alert' | 'deviceOff';

export const COLOR_TOKENS = [
  'background',
  'surface',
  'surfaceRaised',
  'outline',
  'outlineStrong',
  'textPrimary',
  'textSecondary',
  'primary',
  'primaryText',
  'primaryFill',
  'primaryFillPressed',
  'onPrimaryFill',
  'primaryContainer',
  'alertText',
  'alertFill',
  'alertFillPressed',
  'onAlertFill',
  'alertContainer',
  'secureContainer',
  'soonText',
  'soonContainer',
  'thumb',
  'scrim',
] as const;

export type ColorToken = (typeof COLOR_TOKENS)[number];

export const PALETTE: Record<Scheme, Record<ColorToken, string>> = {
  dark: {
    background: '#0F1419',
    surface: '#1A2129',
    surfaceRaised: '#232C36',
    outline: '#2C3640',
    outlineStrong: '#6B7785',
    textPrimary: '#E8EDF2',
    textSecondary: '#8A97A6',
    primary: '#4FA3D1',
    primaryText: '#4FA3D1',
    primaryFill: '#4FA3D1',
    primaryFillPressed: '#6AB3DC',
    onPrimaryFill: '#0F1419',
    primaryContainer: '#213543',
    alertText: '#F26B63',
    alertFill: '#E5534B',
    alertFillPressed: '#EC6A63',
    onAlertFill: '#0F1419',
    alertContainer: '#36282E',
    secureContainer: '#213535',
    soonText: '#E2C28A',
    soonContainer: '#33302A',
    thumb: '#E8EDF2',
    scrim: 'rgba(0, 0, 0, 0.6)',
  },
  light: {
    background: '#F5F7FA',
    surface: '#FFFFFF',
    surfaceRaised: '#EEF2F6',
    outline: '#E1E6EB',
    outlineStrong: '#7D8896',
    textPrimary: '#1A2129',
    textSecondary: '#5F6B78',
    primary: '#2B7FB0',
    primaryText: '#22709E',
    primaryFill: '#22709E',
    primaryFillPressed: '#1B5F87',
    onPrimaryFill: '#FFFFFF',
    primaryContainer: '#E6F0F6',
    alertText: '#C23A33',
    alertFill: '#C23A33',
    alertFillPressed: '#A8302A',
    onAlertFill: '#FFFFFF',
    alertContainer: '#FCEEED',
    secureContainer: '#EDF7F2',
    soonText: '#7A5A1E',
    soonContainer: '#F6EEDD',
    thumb: '#FFFFFF',
    scrim: 'rgba(15, 20, 25, 0.4)',
  },
};

/** State colours for glows, tracks, fills and tinted tiles. The same in both themes. */
export const STATE_COLORS: Record<StateKey, string> = {
  lightOn: '#F5B544',
  cooling: '#4FC3D9',
  heating: '#F07A4A',
  secure: '#4CAF7D',
  alert: '#E5534B',
  deviceOff: '#5A6573',
};

/** State colours for icons, dots and status text (they must read on a surface). */
export const STATE_TEXT_COLORS: Record<Scheme, Record<StateKey, string>> = {
  dark: {
    lightOn: '#F5B544',
    cooling: '#4FC3D9',
    heating: '#F07A4A',
    secure: '#4CAF7D',
    alert: '#F26B63',
    deviceOff: '#8A97A6',
  },
  light: {
    lightOn: '#8A5A00',
    cooling: '#1B7286',
    heating: '#B4461C',
    secure: '#287A52',
    alert: '#C23A33',
    deviceOff: '#5F6B78',
  },
};
