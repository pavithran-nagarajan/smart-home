import { fireEvent, render, screen } from '@testing-library/react-native';

import DesignPreviewScreen from '../../src/screens/DesignPreviewScreen';
import { DARK_THEME, LIGHT_THEME } from '../../src/theme/theme';
import { ThemeProvider } from '../../src/theme/ThemeProvider';

describe('DesignPreviewScreen', () => {
  it.each(['dark', 'light'] as const)(
    'renders without crashing in the %s theme',
    async (scheme) => {
      await render(
        <ThemeProvider scheme={scheme}>
          <DesignPreviewScreen />
        </ThemeProvider>,
      );
      expect(screen.getByTestId('screen-design-preview')).toBeOnTheScreen();
      expect(screen.getByRole('header', { name: 'Design preview' })).toBeOnTheScreen();
    },
  );

  it('shows every section', async () => {
    await render(<DesignPreviewScreen />);
    for (const title of [
      'Colours',
      'Type',
      'Buttons',
      'Icon buttons',
      'Text fields',
      'Banners',
      'Server card',
      'Nav cards',
      'List group',
      'Pills and badges',
      'Device cards',
      'Scenes',
      'Room tabs',
      'Brightness slider',
      'Thermostat dial',
      'Bottom sheet',
      'Bottom navigation',
    ]) {
      expect(screen.getByRole('header', { name: title })).toBeOnTheScreen();
    }
  });

  it('shows the five device cards from the design', async () => {
    await render(<DesignPreviewScreen />);
    expect(screen.getByText('Ceiling light')).toBeOnTheScreen();
    expect(screen.getByText('On · 60%')).toBeOnTheScreen();
    expect(screen.getByText('Cooling to 22°')).toBeOnTheScreen();
    expect(screen.getByText('Locked')).toBeOnTheScreen();
    expect(screen.getByText('Open')).toBeOnTheScreen();
    // The heater starts off.
    expect(
      screen.getByTestId('preview-device-heater-toggle').props.accessibilityState,
    ).toMatchObject({
      checked: false,
    });
  });

  it('a device toggle changes its status', async () => {
    await render(<DesignPreviewScreen />);
    await fireEvent(screen.getByTestId('preview-device-light-toggle'), 'valueChange', false);
    expect(screen.queryByText('On · 60%')).toBeNull();
    expect(screen.getAllByText('Off')).toHaveLength(2); // the heater and the light
  });

  it('the Dark and Light switcher changes the theme of the catalogue only', async () => {
    await render(<DesignPreviewScreen />);
    expect(screen.getByTestId('screen-design-preview')).toHaveStyle({
      backgroundColor: DARK_THEME.colors.background,
    });
    await fireEvent.press(screen.getByRole('tab', { name: 'Light' }));
    expect(screen.getByTestId('screen-design-preview')).toHaveStyle({
      backgroundColor: LIGHT_THEME.colors.background,
    });
  });

  it('lists every colour token with its hex value', async () => {
    await render(<DesignPreviewScreen />);
    expect(screen.getByText('surfaceRaised')).toBeOnTheScreen();
    expect(screen.getAllByText(DARK_THEME.colors.surfaceRaised).length).toBeGreaterThan(0);
  });

  it('opens and closes the demo bottom sheet', async () => {
    await render(<DesignPreviewScreen />);
    expect(screen.queryByText('Demo sheet')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Open demo sheet' }));
    expect(screen.getByText('Demo sheet')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByText('Demo sheet')).toBeNull();
  });
});
