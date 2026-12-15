import { useState, type ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import AppText from '../components/AppText';
import BottomNavBar from '../components/BottomNavBar';
import BottomSheet from '../components/BottomSheet';
import BrightnessSlider from '../components/BrightnessSlider';
import DeviceCard, { type DeviceCardProps } from '../components/DeviceCard';
import ErrorBanner from '../components/ErrorBanner';
import IconButton from '../components/IconButton';
import ListGroup from '../components/ListGroup';
import ListRow from '../components/ListRow';
import NavCard from '../components/NavCard';
import Pill from '../components/Pill';
import PrimaryButton from '../components/PrimaryButton';
import RoleBadge from '../components/RoleBadge';
import RoomTabs from '../components/RoomTabs';
import SceneChip from '../components/SceneChip';
import SecondaryButton from '../components/SecondaryButton';
import SectionHeader from '../components/SectionHeader';
import ServerCard from '../components/ServerCard';
import StatusBanner from '../components/StatusBanner';
import TextField from '../components/TextField';
import ThermostatDial from '../components/ThermostatDial';
import { COLOR_TOKENS } from '../theme/palette';
import { makeStyles } from '../theme/makeStyles';
import { STATE_KEYS, type Scheme } from '../theme/theme';
import { ThemeProvider, useTheme } from '../theme/ThemeProvider';
import type { TypeVariant } from '../theme/tokens';
import { DESIGN_PREVIEW } from '../ui/messages';

const TYPE_VARIANTS: TypeVariant[] = [
  'display',
  'title',
  'cardTitle',
  'body',
  'bodyStrong',
  'label',
  'caption',
  'captionStrong',
];

const THEME_TABS = [
  { id: 'dark', label: 'Dark' },
  { id: 'light', label: 'Light' },
];

const ROOMS = [
  { id: 'all', label: 'All' },
  { id: 'living', label: 'Living room' },
  { id: 'bedroom', label: 'Bedroom' },
  { id: 'kitchen', label: 'Kitchen' },
];

type DemoDevice = Pick<DeviceCardProps, 'name' | 'icon' | 'kind'> & {
  id: string;
  on: boolean;
  status: (on: boolean) => string;
};

const DEVICES: DemoDevice[] = [
  {
    id: 'light',
    name: 'Ceiling light',
    icon: 'lightbulb',
    kind: 'lightOn',
    on: true,
    status: (on) => (on ? 'On · 60%' : 'Off'),
  },
  {
    id: 'ac',
    name: 'Bedroom AC',
    icon: 'ac_unit',
    kind: 'cooling',
    on: true,
    status: (on) => (on ? 'Cooling to 22°' : 'Off'),
  },
  {
    id: 'heater',
    name: 'Heater',
    icon: 'local_fire_department',
    kind: 'heating',
    on: false,
    status: (on) => (on ? 'Heating to 24°' : 'Off'),
  },
  {
    id: 'front',
    name: 'Front door',
    icon: 'sensor_door',
    kind: 'secure',
    on: true,
    status: (on) => (on ? 'Locked' : 'Unlocked'),
  },
  {
    id: 'back',
    name: 'Back door',
    icon: 'sensor_door',
    kind: 'alert',
    on: true,
    status: (on) => (on ? 'Open' : 'Closed'),
  },
];

const DEVICE_ROWS = DEVICES.reduce<DemoDevice[][]>((acc, device, index) => {
  if (index % 2 === 0) acc.push([device]);
  else acc[acc.length - 1]?.push(device);
  return acc;
}, []);

/** A catalogue of every shared component in both themes. Development only (design 003, 7.10). */
export default function DesignPreviewScreen() {
  const styles = useStyles();
  const [scheme, setScheme] = useState<Scheme>('dark');
  return (
    <SafeAreaView edges={['bottom']} style={styles.safe}>
      <View style={styles.switcher}>
        <RoomTabs
          rooms={THEME_TABS}
          selectedId={scheme}
          onSelect={(id) => setScheme(id === 'light' ? 'light' : 'dark')}
        />
      </View>
      <ThemeProvider scheme={scheme}>
        <Catalogue />
      </ThemeProvider>
    </SafeAreaView>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <SectionHeader title={title} />
      {children}
    </>
  );
}

function Catalogue() {
  const styles = useStyles();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [devices, setDevices] = useState(() =>
    Object.fromEntries(DEVICES.map((device) => [device.id, device.on])),
  );
  const [scene, setScene] = useState('Movie');
  const [room, setRoom] = useState('all');
  const [brightness, setBrightness] = useState(60);
  const [temperature, setTemperature] = useState(21.5);
  const [sheetOpen, setSheetOpen] = useState(false);

  return (
    <ScrollView
      testID="screen-design-preview"
      style={styles.screen}
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + theme.space.lg }]}
      keyboardShouldPersistTaps="handled"
    >
      <AppText variant="display" accessibilityRole="header">
        {DESIGN_PREVIEW}
      </AppText>

      <Section title="Colours">
        <View style={styles.swatches}>
          {COLOR_TOKENS.map((token) => (
            <Swatch key={token} name={token} value={theme.colors[token]} />
          ))}
          {STATE_KEYS.map((key) => (
            <Swatch key={`state.${key}`} name={`state.${key}`} value={theme.state[key]} />
          ))}
          {STATE_KEYS.map((key) => (
            <Swatch
              key={`stateText.${key}`}
              name={`stateText.${key}`}
              value={theme.stateText[key]}
            />
          ))}
          {STATE_KEYS.map((key) => (
            <Swatch
              key={`stateContainer.${key}`}
              name={`stateContainer.${key}`}
              value={theme.stateContainer[key]}
            />
          ))}
        </View>
      </Section>

      <Section title="Type">
        {TYPE_VARIANTS.map((variant) => (
          <AppText key={variant} variant={variant}>
            {`${variant} ${theme.type[variant].fontSize}`}
          </AppText>
        ))}
      </Section>

      <Section title="Buttons">
        <View style={styles.stack}>
          <PrimaryButton title="Primary" onPress={noop} />
          <SecondaryButton title="Secondary" onPress={noop} />
          <PrimaryButton title="Link" variant="link" onPress={noop} />
          <PrimaryButton title="Danger" variant="danger" onPress={noop} />
          <PrimaryButton title="Danger link" variant="dangerLink" onPress={noop} />
          <PrimaryButton title="Disabled" onPress={noop} disabled />
          <PrimaryButton title="Loading" onPress={noop} loading />
        </View>
      </Section>

      <Section title="Icon buttons">
        <View style={styles.row}>
          <IconButton icon="settings" accessibilityLabel="Plain" onPress={noop} />
          <IconButton icon="logout" accessibilityLabel="Tonal" variant="tonal" onPress={noop} />
          <IconButton
            icon="home"
            accessibilityLabel="Filled"
            variant="tonal"
            filled
            onPress={noop}
          />
          <IconButton icon="add" accessibilityLabel="Loading" loading onPress={noop} />
        </View>
      </Section>

      <Section title="Text fields">
        <TextField label="Empty" value="" onChangeText={noop} />
        <TextField label="With hint" hint="At least 8 characters." value="" onChangeText={noop} />
        <TextField
          label="With error"
          error="Enter a valid email address."
          value="x"
          onChangeText={noop}
        />
        <TextField label="Focused (tap to focus)" value="" onChangeText={noop} />
        <TextField label="Secure" value="secret" onChangeText={noop} secureTextEntry />
      </Section>

      <Section title="Banners">
        <ErrorBanner message="Email or password is incorrect" />
        <ErrorBanner message="You've been signed out." tone="info" />
        <ErrorBanner message="Can't reach your home server" actionLabel="Retry" onAction={noop} />
        <View style={styles.stack}>
          <StatusBanner
            tone="neutral"
            title="No devices yet"
            message="Add cameras and sensors to monitor your home."
            testID="preview-status-neutral"
          />
          <StatusBanner
            tone="secure"
            title="Home is secure"
            message="No new alerts"
            testID="preview-status-secure"
          />
          <StatusBanner
            tone="alert"
            title="Front door open"
            message="Opened a minute ago"
            testID="preview-status-alert"
          />
        </View>
      </Section>

      <Section title="Server card">
        <View style={styles.stack}>
          <ServerCard title="Home" address="192.168.1.20:8000" status="checking" onSwitch={noop} />
          <ServerCard title="Home" address="192.168.1.20:8000" status="connected" onSwitch={noop} />
          <ServerCard title="Home" address="192.168.1.20:8000" status="offline" onSwitch={noop} />
        </View>
      </Section>

      <Section title="Nav cards">
        <View style={styles.row}>
          <NavCard
            title="Members"
            caption="Manage people and registration"
            icon="group"
            onPress={noop}
          />
          <NavCard
            title="Account"
            caption="Your details and account"
            icon="person"
            onPress={noop}
          />
        </View>
      </Section>

      <Section title="List group">
        <ListGroup>
          <ListRow
            icon="videocam"
            title="Cameras"
            subtitle="Live view and recordings"
            trailing="soon"
          />
          <ListRow
            icon="person"
            title="Account"
            subtitle="Your details and account"
            trailing="chevron"
            onPress={noop}
          />
        </ListGroup>
      </Section>

      <Section title="Pills and badges">
        <View style={styles.row}>
          <Pill text="Soon" tone="soon" />
          <Pill text="Current" tone="primary" />
          <Pill text="Member" tone="neutral" />
          <Pill text="You" tone="outline" />
          <RoleBadge kind="owner" />
        </View>
      </Section>

      <Section title="Device cards">
        <View style={styles.stack}>
          {DEVICE_ROWS.map((pair) => (
            <View key={pair[0]?.id} style={styles.row}>
              {pair.map((device) => (
                <DeviceCard
                  key={device.id}
                  name={device.name}
                  icon={device.icon}
                  kind={device.kind}
                  on={devices[device.id] ?? false}
                  status={device.status(devices[device.id] ?? false)}
                  onToggle={(next) => setDevices((current) => ({ ...current, [device.id]: next }))}
                  testID={`preview-device-${device.id}`}
                />
              ))}
              {pair.length === 1 ? <View style={styles.filler} /> : null}
            </View>
          ))}
        </View>
      </Section>

      <Section title="Scenes">
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chips}
        >
          <SceneChip
            label="Movie"
            icon="movie"
            selected={scene === 'Movie'}
            onPress={() => setScene('Movie')}
          />
          <SceneChip
            label="Good night"
            icon="bedtime"
            selected={scene === 'Good night'}
            onPress={() => setScene('Good night')}
          />
          <SceneChip
            label="Morning"
            icon="wb_sunny"
            selected={scene === 'Morning'}
            onPress={() => setScene('Morning')}
          />
        </ScrollView>
      </Section>

      <Section title="Room tabs">
        <RoomTabs rooms={ROOMS} selectedId={room} onSelect={setRoom} />
      </Section>

      <Section title="Brightness slider">
        <BrightnessSlider
          value={brightness}
          onChange={setBrightness}
          accessibilityLabel="Brightness"
        />
      </Section>

      <Section title="Thermostat dial">
        <ThermostatDial
          value={temperature}
          mode="heating"
          onChange={setTemperature}
          accessibilityLabel="Thermostat"
        />
      </Section>

      <Section title="Bottom sheet">
        <SecondaryButton title="Open demo sheet" onPress={() => setSheetOpen(true)} />
      </Section>

      <Section title="Bottom navigation">
        <View style={styles.navDemo}>
          <BottomNavBar
            items={[
              { key: 'Home', label: 'Home', icon: 'home', testID: 'preview-tab-home' },
              { key: 'Rooms', label: 'Rooms', icon: 'meeting_room', testID: 'preview-tab-rooms' },
              {
                key: 'Automations',
                label: 'Automations',
                icon: 'auto_mode',
                testID: 'preview-tab-automations',
              },
              {
                key: 'Settings',
                label: 'Settings',
                icon: 'settings',
                testID: 'preview-tab-settings',
              },
            ]}
            activeKey="Home"
            onSelect={noop}
          />
        </View>
      </Section>

      <BottomSheet visible={sheetOpen} title="Demo sheet" onClose={() => setSheetOpen(false)}>
        <AppText color="textSecondary" style={styles.sheetText}>
          A bottom sheet in the current preview theme.
        </AppText>
        <PrimaryButton title="Close" onPress={() => setSheetOpen(false)} />
      </BottomSheet>
    </ScrollView>
  );
}

function Swatch({ name, value }: { name: string; value: string }) {
  const styles = useStyles();
  return (
    <View style={styles.swatch}>
      <View style={[styles.swatchColour, { backgroundColor: value }]} />
      <View style={styles.swatchText}>
        <AppText variant="label">{name}</AppText>
        <AppText variant="caption" color="textSecondary">
          {value}
        </AppText>
      </View>
    </View>
  );
}

function noop() {}

const useStyles = makeStyles((t) => ({
  safe: { flex: 1, backgroundColor: t.colors.background },
  switcher: { paddingHorizontal: t.space.screen, paddingVertical: t.space.sm },
  screen: { flex: 1, backgroundColor: t.colors.background },
  content: { padding: t.space.screen },
  stack: { gap: t.space.cardGap },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: t.space.cardGap, alignItems: 'center' },
  chips: { gap: t.space.sm },
  filler: { flex: 1 },
  swatches: { gap: t.space.sm },
  swatch: { flexDirection: 'row', alignItems: 'center', gap: t.space.md },
  swatchColour: {
    width: t.size.iconTile,
    height: t.size.iconTile,
    borderRadius: t.radius.tile,
    borderWidth: t.border.hairline,
    borderColor: t.colors.outlineStrong,
  },
  swatchText: { flex: 1 },
  navDemo: { borderRadius: t.radius.card, overflow: 'hidden' },
  sheetText: { marginBottom: t.space.md },
}));
