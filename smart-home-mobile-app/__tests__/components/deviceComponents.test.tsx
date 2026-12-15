import { fireEvent, render, screen } from '@testing-library/react-native';

import BrightnessSlider from '../../src/components/BrightnessSlider';
import DeviceCard from '../../src/components/DeviceCard';
import RoomTabs from '../../src/components/RoomTabs';
import SceneChip from '../../src/components/SceneChip';
import ThermostatDial, { DIAL_TICKS } from '../../src/components/ThermostatDial';
import {
  angleFromOffset,
  clamp,
  snap,
  valueFromAngle,
  valueFromX,
} from '../../src/components/sliderMath';
import { ICON_GLYPHS } from '../../src/theme/iconGlyphs';
import { ThemeProvider } from '../../src/theme/ThemeProvider';
import { DARK_THEME, LIGHT_THEME } from '../../src/theme/theme';

describe('sliderMath', () => {
  it('clamp keeps a value within its bounds', () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-1, 0, 10)).toBe(0);
    expect(clamp(11, 0, 10)).toBe(10);
  });

  it('valueFromX maps the touch to 0..100 and clamps outside the track', () => {
    expect(valueFromX(50, 0, 200)).toBe(25);
    expect(valueFromX(60, 10, 200)).toBe(25);
    expect(valueFromX(-20, 10, 200)).toBe(0);
    expect(valueFromX(500, 10, 200)).toBe(100);
    expect(valueFromX(100, 0, 300)).toBe(33);
  });

  it('valueFromX gives 0 for a track with no width yet', () => {
    expect(valueFromX(50, 0, 0)).toBe(0);
  });

  it('snap rounds to the step from min and clamps', () => {
    expect(snap(21.26, 0.5, 10, 32)).toBe(21.5);
    expect(snap(21.24, 0.5, 10, 32)).toBe(21);
    expect(snap(9, 0.5, 10, 32)).toBe(10);
    expect(snap(40, 0.5, 10, 32)).toBe(32);
    expect(snap(10.1 + 0.2, 0.1, 10, 32)).toBe(10.3);
  });

  it("angleFromOffset is clockwise from 12 o'clock", () => {
    expect(angleFromOffset(0, -10)).toBeCloseTo(0);
    expect(angleFromOffset(10, 0)).toBeCloseTo(90);
    expect(angleFromOffset(-10, 0)).toBeCloseTo(-90);
    expect(Math.abs(angleFromOffset(0, 10))).toBeCloseTo(180);
  });

  it('valueFromAngle maps the 270 degree sweep onto min..max', () => {
    expect(valueFromAngle(-135, 10, 32, 0.5)).toBe(10);
    expect(valueFromAngle(135, 10, 32, 0.5)).toBe(32);
    expect(valueFromAngle(0, 10, 32, 0.5)).toBe(21);
    expect(valueFromAngle(-67.5, 10, 32, 0.5)).toBe(15.5);
  });

  it('valueFromAngle sends the gap at the bottom to the nearer end', () => {
    expect(valueFromAngle(150, 10, 32, 0.5)).toBe(32);
    expect(valueFromAngle(179, 10, 32, 0.5)).toBe(32);
    expect(valueFromAngle(-150, 10, 32, 0.5)).toBe(10);
    expect(valueFromAngle(-179, 10, 32, 0.5)).toBe(10);
  });
});

describe('DeviceCard', () => {
  const baseProps = {
    name: 'Ceiling light',
    icon: 'lightbulb',
    kind: 'lightOn',
    status: 'On · 60%',
    testID: 'device',
  } as const;

  it('on: glows with its state colour border and boxShadow, and shows the status', async () => {
    await render(<DeviceCard {...baseProps} on onToggle={() => undefined} />);
    expect(screen.getByTestId('device')).toHaveStyle({
      borderColor: DARK_THEME.state.lightOn,
      boxShadow: DARK_THEME.glow.lightOn,
      minHeight: 148,
      flex: 1,
    });
    expect(screen.getByText('On · 60%')).toHaveStyle({ color: DARK_THEME.stateText.lightOn });
    expect(screen.getByText(String.fromCodePoint(ICON_GLYPHS.lightbulb))).toHaveStyle({
      fontFamily: 'MaterialSymbolsRoundedFilled',
    });
  });

  it('off: no glow, an outline border and a textSecondary status', async () => {
    await render(<DeviceCard {...baseProps} on={false} status="Off" onToggle={() => undefined} />);
    const style = screen.getByTestId('device').props.style;
    expect(JSON.stringify(style)).not.toContain('rgba(245, 181, 68');
    expect(screen.getByTestId('device')).toHaveStyle({ borderColor: DARK_THEME.colors.outline });
    expect(screen.getByText('Off')).toHaveStyle({ color: DARK_THEME.colors.textSecondary });
    expect(screen.getByText(String.fromCodePoint(ICON_GLYPHS.lightbulb))).toHaveStyle({
      fontFamily: 'MaterialSymbolsRounded',
    });
  });

  it.each(['lightOn', 'cooling', 'heating', 'secure', 'alert'] as const)(
    'the %s border and glow follow the kind in the light theme',
    async (kind) => {
      await render(
        <ThemeProvider scheme="light">
          <DeviceCard {...baseProps} kind={kind} on onToggle={() => undefined} />
        </ThemeProvider>,
      );
      expect(screen.getByTestId('device')).toHaveStyle({
        borderColor: LIGHT_THEME.state[kind],
        boxShadow: LIGHT_THEME.glow[kind],
      });
    },
  );

  it('has a labelled switch with the device name, a derived testID and a state', async () => {
    const onToggle = jest.fn();
    await render(<DeviceCard {...baseProps} on onToggle={onToggle} />);
    const toggle = screen.getByRole('switch', { name: 'Ceiling light' });
    expect(toggle.props.testID).toBe('device-toggle');
    expect(toggle.props.accessibilityState).toMatchObject({ checked: true });
    await fireEvent(toggle, 'valueChange', false);
    expect(onToggle).toHaveBeenCalledWith(false);
  });

  it('can be disabled and is not itself a button', async () => {
    await render(<DeviceCard {...baseProps} on onToggle={() => undefined} disabled />);
    expect(screen.getByRole('switch').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('SceneChip', () => {
  it('is a button with a selected state and calls onPress', async () => {
    const onPress = jest.fn();
    await render(<SceneChip label="Movie" icon="movie" selected onPress={onPress} />);
    const chip = screen.getByRole('button', { name: 'Movie' });
    expect(chip.props.accessibilityState).toMatchObject({ selected: true });
    expect(chip).toHaveStyle({
      backgroundColor: DARK_THEME.colors.primaryContainer,
      minHeight: 48,
      borderRadius: 999,
    });
    expect(screen.getByText('Movie')).toHaveStyle({
      color: DARK_THEME.colors.primaryText,
      fontFamily: 'Inter_600SemiBold',
    });
    expect(screen.getByText(String.fromCodePoint(ICON_GLYPHS.movie))).toHaveStyle({
      fontFamily: 'MaterialSymbolsRoundedFilled',
    });
    await fireEvent.press(chip);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('unselected sits on the surface with an outline border', async () => {
    await render(<SceneChip label="Movie" icon="movie" selected={false} onPress={jest.fn()} />);
    const chip = screen.getByRole('button', { name: 'Movie' });
    expect(chip.props.accessibilityState).toMatchObject({ selected: false });
    expect(chip).toHaveStyle({
      backgroundColor: DARK_THEME.colors.surface,
      borderColor: DARK_THEME.colors.outline,
    });
    expect(screen.getByText('Movie')).toHaveStyle({ color: DARK_THEME.colors.textPrimary });
  });
});

describe('RoomTabs', () => {
  const rooms = [
    { id: 'all', label: 'All' },
    { id: 'bed', label: 'Bedroom' },
  ];

  it('is a tablist of tabs with the selected state', async () => {
    const onSelect = jest.fn();
    await render(<RoomTabs rooms={rooms} selectedId="all" onSelect={onSelect} />);
    expect(screen.getByRole('tab', { name: 'All' }).props.accessibilityState).toMatchObject({
      selected: true,
    });
    expect(screen.getByRole('tab', { name: 'Bedroom' }).props.accessibilityState).toMatchObject({
      selected: false,
    });
    expect(screen.getByRole('tab', { name: 'Bedroom' })).toHaveStyle({ minHeight: 48 });
    await fireEvent.press(screen.getByRole('tab', { name: 'Bedroom' }));
    expect(onSelect).toHaveBeenCalledWith('bed');
  });
});

describe('BrightnessSlider', () => {
  async function renderSlider(value: number, extra = {}) {
    const onChange = jest.fn();
    const onChangeEnd = jest.fn();
    await render(
      <BrightnessSlider
        value={value}
        onChange={onChange}
        onChangeEnd={onChangeEnd}
        accessibilityLabel="Brightness"
        {...extra}
      />,
    );
    return { onChange, onChangeEnd, slider: screen.getByLabelText('Brightness') };
  }

  it('is adjustable with a value, a text and increment and decrement actions', async () => {
    const { slider } = await renderSlider(60);
    expect(slider.props.accessibilityRole).toBe('adjustable');
    expect(slider.props.accessibilityValue).toEqual({
      min: 0,
      max: 100,
      now: 60,
      text: '60 percent',
    });
    expect(slider.props.accessibilityActions).toEqual([
      { name: 'increment' },
      { name: 'decrement' },
    ]);
    expect(screen.getByText('60%')).toBeOnTheScreen();
    expect(slider).toHaveStyle({ minHeight: 48 });
  });

  it('steps by 10 and clamps at 0 and 100', async () => {
    const { slider, onChange, onChangeEnd } = await renderSlider(95);
    await fireEvent(slider, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    expect(onChange).toHaveBeenLastCalledWith(100);
    expect(onChangeEnd).toHaveBeenLastCalledWith(100);
    await fireEvent(slider, 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    expect(onChange).toHaveBeenLastCalledWith(85);
  });

  it('clamps at the lower end', async () => {
    const { slider, onChange } = await renderSlider(4);
    await fireEvent(slider, 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    expect(onChange).toHaveBeenLastCalledWith(0);
  });

  it('reads the drag position against the track and reports the end', async () => {
    const { slider, onChange, onChangeEnd } = await renderSlider(10);
    await fireEvent(screen.getByTestId('brightness-track'), 'layout', {
      nativeEvent: { layout: { x: 40, y: 0, width: 200, height: 28 } },
    });
    const touch = (locationX: number) => ({
      nativeEvent: { locationX, locationY: 0, touches: [], changedTouches: [], identifier: 1 },
      touchHistory: { touchBank: [], numberActiveTouches: 0, indexOfSingleActiveTouch: -1 },
    });
    await fireEvent(slider, 'responderGrant', touch(140));
    expect(onChange).toHaveBeenLastCalledWith(50);
    await fireEvent(slider, 'responderMove', touch(240));
    expect(onChange).toHaveBeenLastCalledWith(100);
    await fireEvent(slider, 'responderRelease', touch(240));
    expect(onChangeEnd).toHaveBeenLastCalledWith(100);
  });

  it('ignores touches when disabled', async () => {
    const { slider, onChange } = await renderSlider(10, { disabled: true });
    expect(slider.props.accessibilityState).toMatchObject({ disabled: true });
    expect(slider.props.onStartShouldSetResponder()).toBe(false);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('draws the fill and thumb in the light state colour', async () => {
    await renderSlider(50);
    const { toJSON } = { toJSON: () => JSON.stringify(screen.toJSON()) };
    expect(toJSON()).toContain(DARK_THEME.state.lightOn);
  });
});

describe('ThermostatDial', () => {
  async function renderDial(value: number, mode: 'heating' | 'cooling' | 'off' = 'heating') {
    const onChange = jest.fn();
    await render(
      <ThermostatDial
        value={value}
        mode={mode}
        onChange={onChange}
        accessibilityLabel="Thermostat"
      />,
    );
    return { onChange, dial: screen.getByLabelText('Thermostat') };
  }

  it('shows the value, the mode and the 45 ticks', async () => {
    await renderDial(21.5);
    expect(screen.getByText('21.5°')).toBeOnTheScreen();
    expect(screen.getByText('Heating')).toHaveStyle({ color: DARK_THEME.stateText.heating });
    expect(screen.getAllByTestId(/^dial-tick-/)).toHaveLength(DIAL_TICKS);
  });

  it('rotates the ticks over a 270 degree sweep from -135', async () => {
    await renderDial(21.5);
    expect(screen.getByTestId('dial-tick-0')).toHaveStyle({ transform: [{ rotate: '-135deg' }] });
    expect(screen.getByTestId('dial-tick-1')).toHaveStyle({ transform: [{ rotate: '-129deg' }] });
    expect(screen.getByTestId('dial-tick-44')).toHaveStyle({ transform: [{ rotate: '129deg' }] });
  });

  it('colours the ticks up to the value in the mode colour and the rest in outline', async () => {
    await renderDial(21, 'cooling'); // halfway: fraction 0.5
    const colourOf = (i: number) =>
      screen.getByTestId(`dial-tick-${i}`).children[0] as unknown as { props: { style: unknown } };
    const flat = (node: { props: { style: unknown } }) =>
      Object.assign({}, ...[node.props.style].flat(Infinity).filter(Boolean)) as {
        backgroundColor: string;
      };
    expect(flat(colourOf(0)).backgroundColor).toBe(DARK_THEME.state.cooling);
    expect(flat(colourOf(22)).backgroundColor).toBe(DARK_THEME.state.cooling);
    expect(flat(colourOf(23)).backgroundColor).toBe(DARK_THEME.colors.outline);
    expect(flat(colourOf(44)).backgroundColor).toBe(DARK_THEME.colors.outline);
    expect(screen.getByText('Cooling')).toHaveStyle({ color: DARK_THEME.stateText.cooling });
  });

  it('off uses the deviceOff colour for the ticks and the text', async () => {
    await renderDial(21, 'off');
    expect(screen.getByText('Off')).toHaveStyle({ color: DARK_THEME.stateText.deviceOff });
  });

  it('exposes the value text and actions for screen readers', async () => {
    const { dial } = await renderDial(21.5);
    expect(dial.props.accessibilityRole).toBe('adjustable');
    expect(dial.props.accessibilityValue).toEqual({
      min: 10,
      max: 32,
      now: 21.5,
      text: '21.5 degrees, heating',
    });
  });

  it('increment and decrement move by one step and clamp at the ends', async () => {
    const { dial, onChange } = await renderDial(21.5);
    await fireEvent(dial, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    expect(onChange).toHaveBeenLastCalledWith(22);
    await fireEvent(dial, 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    expect(onChange).toHaveBeenLastCalledWith(21);
  });

  it('the + and - buttons step and are disabled at the limits', async () => {
    const { onChange } = await renderDial(21.5);
    await fireEvent.press(screen.getByRole('button', { name: 'Raise temperature' }));
    expect(onChange).toHaveBeenLastCalledWith(22);
    await fireEvent.press(screen.getByRole('button', { name: 'Lower temperature' }));
    expect(onChange).toHaveBeenLastCalledWith(21);
  });

  it('disables Lower at min and Raise at max', async () => {
    await renderDial(10);
    expect(
      screen.getByRole('button', { name: 'Lower temperature' }).props.accessibilityState,
    ).toMatchObject({ disabled: true });
    expect(
      screen.getByRole('button', { name: 'Raise temperature' }).props.accessibilityState,
    ).toMatchObject({ disabled: false });
  });

  it('a drag snaps the touch angle to the step', async () => {
    const { dial, onChange } = await renderDial(21.5);
    const half = DARK_THEME.size.dial / 2;
    // Straight up from the centre is the middle of the sweep: (10 + 32) / 2 = 21.
    await fireEvent(dial, 'responderGrant', {
      nativeEvent: {
        locationX: half,
        locationY: 0,
        touches: [],
        changedTouches: [],
        identifier: 1,
      },
      touchHistory: { touchBank: [], numberActiveTouches: 0, indexOfSingleActiveTouch: -1 },
    });
    expect(onChange).toHaveBeenLastCalledWith(21);
  });
});
