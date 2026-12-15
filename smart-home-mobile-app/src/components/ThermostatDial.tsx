import { useState } from 'react';
import { PanResponder, View, type AccessibilityActionEvent } from 'react-native';

import { makeStyles } from '../theme/makeStyles';
import { useTheme } from '../theme/ThemeProvider';
import AppText from './AppText';
import IconButton from './IconButton';
import { DIAL_START_ANGLE, DIAL_SWEEP, angleFromOffset, snap, valueFromAngle } from './sliderMath';
import { useLatest } from './useLatest';

export const DIAL_TICKS = 45;
const MODE_TEXT = { heating: 'Heating', cooling: 'Cooling', off: 'Off' } as const;

export interface ThermostatDialProps {
  /** Degrees Celsius. */
  value: number;
  min?: number;
  max?: number;
  step?: number;
  mode: 'heating' | 'cooling' | 'off';
  onChange: (value: number) => void;
  accessibilityLabel: string;
}

/**
 * A ring of 45 ticks (a 270 degree sweep) around the value. Plain Views, rotated about the
 * centre, and a PanResponder; no SVG or reanimated, so no native module is needed.
 */
export default function ThermostatDial({
  value,
  min = 10,
  max = 32,
  step = 0.5,
  mode,
  onChange,
  accessibilityLabel,
}: ThermostatDialProps) {
  const theme = useTheme();
  const styles = useStyles();
  const latest = useLatest({ onChange, min, max, step });
  const half = theme.size.dial / 2;

  const [responder] = useState(() => {
    const update = (x: number, y: number) => {
      const { onChange: change, min: lo, max: hi, step: increment } = latest();
      const angle = angleFromOffset(x - half, y - half);
      change(valueFromAngle(angle, lo, hi, increment));
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (event) =>
        update(event.nativeEvent.locationX, event.nativeEvent.locationY),
      onPanResponderMove: (event) =>
        update(event.nativeEvent.locationX, event.nativeEvent.locationY),
    });
  });

  const stepBy = (direction: 1 | -1) => onChange(snap(value + direction * step, step, min, max));

  const onAccessibilityAction = (event: AccessibilityActionEvent) =>
    stepBy(event.nativeEvent.actionName === 'increment' ? 1 : -1);

  const fraction = (value - min) / (max - min);
  const activeColor =
    mode === 'heating'
      ? theme.state.heating
      : mode === 'cooling'
        ? theme.state.cooling
        : theme.state.deviceOff;
  const stateName = mode === 'off' ? 'deviceOff' : mode;

  return (
    <View style={styles.wrap}>
      <View
        {...responder.panHandlers}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={accessibilityLabel}
        accessibilityValue={{ min, max, now: value, text: `${value} degrees, ${mode}` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={onAccessibilityAction}
        style={styles.dial}
      >
        <View style={styles.inner}>
          {Array.from({ length: DIAL_TICKS }, (_, i) => (
            <View
              key={i}
              testID={`dial-tick-${i}`}
              style={[
                styles.tickBox,
                {
                  transform: [{ rotate: `${DIAL_START_ANGLE + (i * DIAL_SWEEP) / DIAL_TICKS}deg` }],
                },
              ]}
            >
              <View
                style={[
                  styles.tick,
                  {
                    backgroundColor:
                      i <= fraction * (DIAL_TICKS - 1) ? activeColor : theme.colors.outline,
                  },
                ]}
              />
            </View>
          ))}
          <View style={styles.centre}>
            <AppText variant="display">{`${value.toFixed(1)}°`}</AppText>
            <AppText variant="label" color={`state.${stateName}`}>
              {MODE_TEXT[mode]}
            </AppText>
          </View>
        </View>
      </View>
      <View style={styles.buttons}>
        <IconButton
          icon="remove"
          variant="tonal"
          accessibilityLabel="Lower temperature"
          onPress={() => stepBy(-1)}
          disabled={value <= min}
        />
        <IconButton
          icon="add"
          variant="tonal"
          accessibilityLabel="Raise temperature"
          onPress={() => stepBy(1)}
          disabled={value >= max}
        />
      </View>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  wrap: { alignItems: 'center', gap: t.space.md },
  dial: { width: t.size.dial, height: t.size.dial },
  // Children never take the touch: the dial reads the position.
  inner: { width: t.size.dial, height: t.size.dial, pointerEvents: 'none' },
  tickBox: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: t.size.dial,
    height: t.size.dial,
    alignItems: 'center',
  },
  tick: {
    width: t.size.dialTickWidth,
    height: t.size.dialTickLength,
    borderRadius: t.radius.pill,
  },
  centre: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttons: { flexDirection: 'row', gap: t.space.lg },
}));
