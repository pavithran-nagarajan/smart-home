import { useState } from 'react';
import {
  PanResponder,
  View,
  type AccessibilityActionEvent,
  type LayoutChangeEvent,
} from 'react-native';

import { makeStyles } from '../theme/makeStyles';
import { useTheme } from '../theme/ThemeProvider';
import AppText from './AppText';
import Icon from './Icon';
import { clamp, valueFromX } from './sliderMath';
import { useLatest, useMutableBox } from './useLatest';

const STEP = 10;

export interface BrightnessSliderProps {
  /** 0 to 100. */
  value: number;
  onChange: (value: number) => void;
  onChangeEnd?: (value: number) => void;
  accessibilityLabel: string;
  disabled?: boolean;
}

/**
 * Drag with the core PanResponder (no gesture-handler or reanimated). Touch positions are read
 * relative to the whole control, so its children do not take touches themselves.
 */
export default function BrightnessSlider({
  value,
  onChange,
  onChangeEnd,
  accessibilityLabel,
  disabled = false,
}: BrightnessSliderProps) {
  const theme = useTheme();
  const styles = useStyles();
  const track = useMutableBox({ x: 0, width: 0 });
  const last = useMutableBox(value);
  const latest = useLatest({ onChange, onChangeEnd, disabled, value });

  const [responder] = useState(() => {
    const read = (x: number) => {
      const { x: trackX, width } = track.get();
      return valueFromX(x, trackX, width);
    };
    const move = (x: number) => {
      const next = read(x);
      last.set(next);
      latest().onChange(next);
    };
    const end = () => latest().onChangeEnd?.(last.get());
    return PanResponder.create({
      onStartShouldSetPanResponder: () => !latest().disabled,
      onMoveShouldSetPanResponder: () => !latest().disabled,
      onPanResponderGrant: (event) => move(event.nativeEvent.locationX),
      onPanResponderMove: (event) => move(event.nativeEvent.locationX),
      onPanResponderRelease: end,
      onPanResponderTerminate: end,
    });
  });

  const onTrackLayout = (event: LayoutChangeEvent) => {
    const { x, width } = event.nativeEvent.layout;
    track.set({ x, width });
  };

  const onAccessibilityAction = (event: AccessibilityActionEvent) => {
    const direction = event.nativeEvent.actionName === 'increment' ? 1 : -1;
    const next = clamp(value + direction * STEP, 0, 100);
    onChange(next);
    onChangeEnd?.(next);
  };

  const fill = `${clamp(value, 0, 100)}%` as const;

  const halfThumb = theme.size.sliderThumb / 2;
  return (
    <View
      {...responder.panHandlers}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ min: 0, max: 100, now: value, text: `${value} percent` }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={onAccessibilityAction}
      accessibilityState={{ disabled }}
      style={[styles.container, disabled && styles.disabled]}
    >
      <View style={styles.row}>
        <Icon name="light_mode" color="state.lightOn" />
        <View testID="brightness-track" style={styles.trackBox} onLayout={onTrackLayout}>
          <View style={styles.track}>
            <View style={[styles.fill, { width: fill }]} />
          </View>
          <View style={[styles.thumb, { left: fill, marginLeft: -halfThumb }]} />
        </View>
        <AppText variant="label" style={styles.valueText}>
          {`${value}%`}
        </AppText>
      </View>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  container: { alignSelf: 'stretch', minHeight: t.size.touch, justifyContent: 'center' },
  disabled: { opacity: t.opacity.disabled },
  // Children never take the touch: the container reads the position.
  row: { flexDirection: 'row', alignItems: 'center', gap: t.space.md, pointerEvents: 'none' },
  trackBox: { flex: 1, height: t.size.sliderThumb, justifyContent: 'center' },
  track: {
    height: t.size.sliderTrack,
    borderRadius: t.radius.pill,
    backgroundColor: t.colors.surfaceRaised,
    overflow: 'hidden',
  },
  fill: { height: t.size.sliderTrack, backgroundColor: t.state.lightOn },
  thumb: {
    position: 'absolute',
    width: t.size.sliderThumb,
    height: t.size.sliderThumb,
    borderRadius: t.radius.pill,
    backgroundColor: t.colors.thumb,
    borderWidth: t.border.focus,
    borderColor: t.state.lightOn,
  },
  valueText: { minWidth: t.size.touch, textAlign: 'right' },
}));
