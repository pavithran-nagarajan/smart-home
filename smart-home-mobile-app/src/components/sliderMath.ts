// Pure maths for BrightnessSlider and ThermostatDial (design 003, 4.5).

export const DIAL_START_ANGLE = -135;
export const DIAL_SWEEP = 270;

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Round away binary floating point noise (21.500000000000004 gives 21.5). */
function tidy(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** The nearest multiple of `step` counted from `min`, kept within `min` and `max`. */
export function snap(value: number, step: number, min: number, max: number): number {
  const snapped = min + Math.round((value - min) / step) * step;
  return tidy(clamp(snapped, min, max));
}

/** Slider position to 0..100: `x` is the touch, `trackX` and `trackWidth` describe the track. */
export function valueFromX(x: number, trackX: number, trackWidth: number): number {
  if (trackWidth <= 0) return 0;
  return Math.round(clamp((x - trackX) / trackWidth, 0, 1) * 100);
}

/**
 * Touch on the dial to a temperature. `angle` is in degrees clockwise from 12 o'clock, from
 * atan2(dx, -dy), so it is in (-180, 180]. The dial sweeps -135 to 135; the 90 degree gap at the
 * bottom snaps to the nearer end.
 */
export function valueFromAngle(angle: number, min: number, max: number, step: number): number {
  let fraction: number;
  if (angle > DIAL_START_ANGLE + DIAL_SWEEP) fraction = 1;
  else if (angle < DIAL_START_ANGLE) fraction = 0;
  else fraction = (angle - DIAL_START_ANGLE) / DIAL_SWEEP;
  return snap(min + fraction * (max - min), step, min, max);
}

/** Angle in degrees clockwise from 12 o'clock for a touch `dx`, `dy` from the dial centre (y down). */
export function angleFromOffset(dx: number, dy: number): number {
  return (Math.atan2(dx, -dy) * 180) / Math.PI;
}
