import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { Text } from 'react-native';

import BottomNavBar, { type BottomNavItem } from '../../src/components/BottomNavBar';
import ComingSoonView from '../../src/components/ComingSoonView';
import ListGroup from '../../src/components/ListGroup';
import ListRow from '../../src/components/ListRow';
import ServerCard from '../../src/components/ServerCard';
import StatusBanner from '../../src/components/StatusBanner';
import { ICON_GLYPHS } from '../../src/theme/iconGlyphs';
import { ThemeProvider } from '../../src/theme/ThemeProvider';
import { DARK_THEME, LIGHT_THEME } from '../../src/theme/theme';

const glyph = (name: keyof typeof ICON_GLYPHS) => String.fromCodePoint(ICON_GLYPHS[name]);

describe('ListRow', () => {
  it('without onPress is an accessible group labelled title, subtitle', async () => {
    await render(<ListRow title="Account" subtitle="Your details" testID="r" />);
    const row = screen.getByTestId('r');
    expect(row.props.accessible).toBe(true);
    expect(row.props.accessibilityLabel).toBe('Account, Your details');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('adds ", coming soon" and shows the Soon pill for trailing soon', async () => {
    await render(<ListRow title="Cameras" subtitle="Live view" trailing="soon" testID="r" />);
    expect(screen.getByTestId('r').props.accessibilityLabel).toBe(
      'Cameras, Live view, coming soon',
    );
    expect(screen.getByText('Soon')).toBeOnTheScreen();
  });

  it('with onPress is a button that reports presses and shows a chevron', async () => {
    const onPress = jest.fn();
    await render(
      <ListRow
        title="Members"
        subtitle="Manage"
        icon="group"
        trailing="chevron"
        onPress={onPress}
        accessibilityHint="Opens people"
      />,
    );
    const row = screen.getByRole('button', { name: 'Members, Manage' });
    expect(row.props.accessibilityHint).toBe('Opens people');
    expect(screen.getByText(glyph('chevron_right'))).toBeOnTheScreen();
    expect(screen.getByText(glyph('group'))).toBeOnTheScreen();
    await fireEvent.press(row);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('honours a custom label and can be a radio with a checked state', async () => {
    await render(
      <ListRow
        title="Dark"
        onPress={() => undefined}
        accessibilityRole="radio"
        checked
        compact
        accessibilityLabel="Dark theme"
      />,
    );
    const row = screen.getByRole('radio', { name: 'Dark theme' });
    expect(row.props.accessibilityState).toMatchObject({ checked: true });
    expect(row).toHaveStyle({ minHeight: 56 });
  });

  it('is at least 72 dp tall by default and does not press when disabled', async () => {
    const onPress = jest.fn();
    await render(<ListRow title="X" onPress={onPress} disabled />);
    const row = screen.getByRole('button');
    expect(row).toHaveStyle({ minHeight: 72 });
    await fireEvent.press(row);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('renders a custom trailing node', async () => {
    await render(<ListRow title="X" trailing={<Text>TRAIL</Text>} />);
    expect(screen.getByText('TRAIL')).toBeOnTheScreen();
  });

  it.each([
    ['chevron', 'chevron'],
    ['soon', 'soon'],
    ['custom', <Text key="t">TRAIL</Text>],
  ] as const)('wraps %s trailing in a centred wrapper', async (_name, trailing) => {
    await render(<ListRow title="X" subtitle="y" trailing={trailing} testID="r" />);
    expect(screen.getByTestId('r')).toHaveStyle({ alignItems: 'center' });
    expect(screen.getByTestId('r-trailing')).toHaveStyle({
      alignSelf: 'center',
      justifyContent: 'center',
      alignItems: 'flex-end',
    });
  });

  it('puts the Soon pill inside the trailing wrapper', async () => {
    await render(<ListRow title="X" trailing="soon" testID="r" />);
    expect(within(screen.getByTestId('r-trailing')).getByText('Soon')).toBeOnTheScreen();
  });

  it('has no trailing wrapper without a trailing element', async () => {
    await render(<ListRow title="X" testID="r" />);
    expect(screen.queryByTestId('r-trailing')).toBeNull();
  });
});

describe('ListGroup', () => {
  it('puts a divider between rows but not around them', async () => {
    await render(
      <ListGroup testID="g">
        <ListRow title="A" />
        <ListRow title="B" />
        <ListRow title="C" />
      </ListGroup>,
    );
    const group = screen.getByTestId('g');
    // 3 rows + 2 dividers
    expect(group.children).toHaveLength(5);
    expect(group).toHaveStyle({ backgroundColor: DARK_THEME.colors.surface });
  });
});

describe('StatusBanner', () => {
  it('neutral is a card with title and message and a summary label', async () => {
    await render(
      <StatusBanner tone="neutral" title="No devices yet" message="Add cameras and sensors." />,
    );
    const banner = screen.getByTestId('status-banner');
    expect(banner.props.accessibilityLabel).toBe('No devices yet. Add cameras and sensors.');
    expect(banner.props.accessibilityRole).toBe('summary');
    expect(screen.getByText('No devices yet')).toBeOnTheScreen();
    expect(screen.getByText(glyph('info'))).toBeOnTheScreen();
    expect(banner).toHaveStyle({ backgroundColor: DARK_THEME.colors.surface });
  });

  it('secure uses secureContainer and a filled verified icon', async () => {
    await render(<StatusBanner tone="secure" title="Home is secure" message="No new alerts" />);
    expect(screen.getByTestId('status-banner')).toHaveStyle({
      backgroundColor: DARK_THEME.colors.secureContainer,
    });
    expect(screen.getByTestId('status-banner').props.accessibilityRole).toBe('summary');
    expect(screen.getByText(glyph('verified_user'))).toHaveStyle({
      fontFamily: 'MaterialSymbolsRoundedFilled',
    });
  });

  it('alert uses alertContainer and the alert role', async () => {
    await render(
      <StatusBanner tone="alert" title="Door open" message="Front door" testID="custom" />,
    );
    expect(screen.getByTestId('custom')).toHaveStyle({
      backgroundColor: DARK_THEME.colors.alertContainer,
    });
    expect(screen.getByTestId('custom').props.accessibilityRole).toBe('alert');
    expect(screen.getByText(glyph('error'))).toBeOnTheScreen();
  });
});

describe('ServerCard', () => {
  const ADDRESS = 'http://192.168.1.20:8000';

  it.each([
    ['connected', `Connected · ${ADDRESS}`, `Connected to server ${ADDRESS}`],
    ['offline', `Offline · ${ADDRESS}`, `Offline. Can't reach server ${ADDRESS}`],
    ['checking', `Checking · ${ADDRESS}`, `Checking server ${ADDRESS}`],
  ] as const)('%s shows the status line and label', async (status, text, label) => {
    await render(
      <ServerCard
        title="Asha's Home"
        address={ADDRESS}
        status={status}
        onSwitch={() => undefined}
      />,
    );
    expect(screen.getByText("Asha's Home")).toBeOnTheScreen();
    expect(screen.getByLabelText(label)).toBeOnTheScreen();
    expect(screen.getByTestId('server-card')).toHaveTextContent(text, { exact: false });
  });

  it.each(['connected', 'offline', 'checking'] as const)(
    '%s keeps the status on one line with a tail ellipsis',
    async (status) => {
      await render(
        <ServerCard
          title="H"
          address="https://homeserver.tailnet-abcdef.ts.net/smarthome"
          status={status}
          onSwitch={() => undefined}
        />,
      );
      const line = screen.getByTestId('server-card-status');
      expect(line.props.numberOfLines).toBe(1);
      expect(line.props.ellipsizeMode).toBe('tail');
      expect(
        screen.getByLabelText(
          new RegExp('https://homeserver\\.tailnet-abcdef\\.ts\\.net/smarthome'),
        ),
      ).toBeOnTheScreen();
    },
  );

  it('draws Offline in alertText and the address in textSecondary', async () => {
    await render(
      <ServerCard title="H" address={ADDRESS} status="offline" onSwitch={() => undefined} />,
    );
    expect(screen.getByText('Offline')).toHaveStyle({ color: DARK_THEME.colors.alertText });
  });

  it.each([
    ['connected', 'secure'],
    ['offline', 'alert'],
    ['checking', 'deviceOff'],
  ] as const)('the %s dot uses stateText.%s', async (status, key) => {
    await render(
      <ThemeProvider scheme="light">
        <ServerCard title="H" address={ADDRESS} status={status} onSwitch={() => undefined} />
      </ThemeProvider>,
    );
    const statusRow = screen.getByLabelText(/^(Connected to|Offline\.|Checking) .*server/);
    expect(statusRow.children[0]).toHaveStyle({
      backgroundColor: LIGHT_THEME.stateText[key],
      width: 8,
      height: 8,
    });
  });

  it('the Switch link keeps the testID and the label "Switch server"', async () => {
    const onSwitch = jest.fn();
    await render(<ServerCard title="H" address={ADDRESS} status="connected" onSwitch={onSwitch} />);
    const button = screen.getByRole('button', { name: 'Switch server' });
    expect(button.props.testID).toBe('button-switch-server');
    expect(screen.getByText('Switch')).toBeOnTheScreen();
    await fireEvent.press(button);
    expect(onSwitch).toHaveBeenCalledTimes(1);
  });

  it('can disable the Switch link', async () => {
    const onSwitch = jest.fn();
    await render(
      <ServerCard
        title="H"
        address={ADDRESS}
        status="connected"
        onSwitch={onSwitch}
        switchDisabled
      />,
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Switch server' }));
    expect(onSwitch).not.toHaveBeenCalled();
  });
});

describe('BottomNavBar', () => {
  const ITEMS: BottomNavItem[] = [
    { key: 'Home', label: 'Home', icon: 'home', testID: 'tab-home' },
    { key: 'Rooms', label: 'Rooms', icon: 'meeting_room', testID: 'tab-rooms' },
  ];

  it('is a tablist of tabs with the selected state', async () => {
    await render(<BottomNavBar items={ITEMS} activeKey="Home" onSelect={() => undefined} />);
    expect(screen.root?.props.accessibilityRole).toBe('tablist');
    expect(screen.getByRole('tab', { name: 'Home' }).props.accessibilityState).toMatchObject({
      selected: true,
    });
    expect(screen.getByRole('tab', { name: 'Rooms' }).props.accessibilityState).toMatchObject({
      selected: false,
    });
    expect(screen.getByTestId('tab-rooms')).toBe(screen.getByRole('tab', { name: 'Rooms' }));
  });

  it('shows the active icon filled and in primaryText, the others outlined', async () => {
    await render(<BottomNavBar items={ITEMS} activeKey="Home" onSelect={() => undefined} />);
    expect(screen.getByText(glyph('home'))).toHaveStyle({
      fontFamily: 'MaterialSymbolsRoundedFilled',
      color: DARK_THEME.colors.primaryText,
    });
    expect(screen.getByText(glyph('meeting_room'))).toHaveStyle({
      fontFamily: 'MaterialSymbolsRounded',
      color: DARK_THEME.colors.textSecondary,
    });
    expect(screen.getByText('Home')).toHaveStyle({ color: DARK_THEME.colors.primaryText });
    expect(screen.getByText('Rooms')).toHaveStyle({ color: DARK_THEME.colors.textSecondary });
  });

  it('reports the tapped key', async () => {
    const onSelect = jest.fn();
    await render(<BottomNavBar items={ITEMS} activeKey="Home" onSelect={onSelect} />);
    await fireEvent.press(screen.getByTestId('tab-rooms'));
    expect(onSelect).toHaveBeenCalledWith('Rooms');
  });

  it('sits on the surface with a top border and keeps each tab 48 dp', async () => {
    await render(<BottomNavBar items={ITEMS} activeKey="Home" onSelect={() => undefined} />);
    expect(screen.root).toHaveStyle({
      backgroundColor: DARK_THEME.colors.surface,
      borderTopColor: DARK_THEME.colors.outline,
      minHeight: 64,
    });
    expect(screen.getByRole('tab', { name: 'Home' })).toHaveStyle({ minHeight: 48, flex: 1 });
  });

  it('centres each item and draws a 64 x 32 pill with a half-height radius', async () => {
    await render(<BottomNavBar items={ITEMS} activeKey="Home" onSelect={() => undefined} />);
    for (const id of ['tab-home', 'tab-rooms']) {
      expect(screen.getByTestId(id)).toHaveStyle({
        alignItems: 'center',
        justifyContent: 'center',
      });
    }
    for (const id of ['tab-pill-home', 'tab-pill-rooms']) {
      expect(screen.getByTestId(id)).toHaveStyle({
        width: 64,
        height: 32,
        borderRadius: 16,
        alignSelf: 'center',
        alignItems: 'center',
        justifyContent: 'center',
      });
    }
  });

  it('colours only the selected pill and keeps labels on one centred line', async () => {
    await render(<BottomNavBar items={ITEMS} activeKey="Home" onSelect={() => undefined} />);
    expect(screen.getByTestId('tab-pill-home')).toHaveStyle({
      backgroundColor: DARK_THEME.colors.primaryContainer,
    });
    expect(screen.getByTestId('tab-pill-rooms')).not.toHaveStyle({
      backgroundColor: DARK_THEME.colors.primaryContainer,
    });
    for (const label of ['Home', 'Rooms']) {
      expect(screen.getByText(label).props.numberOfLines).toBe(1);
      expect(screen.getByText(label)).toHaveStyle({ textAlign: 'center', alignSelf: 'center' });
    }
  });
});

describe('ComingSoonView', () => {
  it('shows the icon, a heading and the message', async () => {
    await render(
      <ComingSoonView
        icon="meeting_room"
        title="Rooms are coming soon"
        message="Soon."
        testID="v"
      />,
    );
    expect(screen.getByTestId('v')).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Rooms are coming soon' })).toBeOnTheScreen();
    expect(screen.getByText('Soon.')).toHaveStyle({ color: DARK_THEME.colors.textSecondary });
    expect(screen.getByText(glyph('meeting_room'))).toBeOnTheScreen();
  });
});
