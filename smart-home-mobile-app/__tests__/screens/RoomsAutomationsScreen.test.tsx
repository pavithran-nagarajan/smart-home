import { render, screen } from '@testing-library/react-native';

import AutomationsScreen from '../../src/screens/AutomationsScreen';
import RoomsScreen from '../../src/screens/RoomsScreen';

describe('RoomsScreen', () => {
  it('shows the title and the coming-soon panel', async () => {
    await render(<RoomsScreen />);
    expect(screen.getByRole('header', { name: 'Rooms' })).toBeOnTheScreen();
    expect(screen.getByTestId('screen-rooms')).toBeOnTheScreen();
    expect(screen.getByText('Rooms are coming soon')).toBeOnTheScreen();
    expect(
      screen.getByText("Soon you'll be able to group cameras and sensors by room."),
    ).toBeOnTheScreen();
  });

  it('has no buttons', async () => {
    await render(<RoomsScreen />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('AutomationsScreen', () => {
  it('shows the title and the coming-soon panel', async () => {
    await render(<AutomationsScreen />);
    expect(screen.getByRole('header', { name: 'Automations' })).toBeOnTheScreen();
    expect(screen.getByTestId('screen-automations')).toBeOnTheScreen();
    expect(screen.getByText('Automations are coming soon')).toBeOnTheScreen();
    expect(
      screen.getByText(
        "Soon you'll be able to choose what happens when a camera or sensor notices something.",
      ),
    ).toBeOnTheScreen();
  });

  it('has no buttons', async () => {
    await render(<AutomationsScreen />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
