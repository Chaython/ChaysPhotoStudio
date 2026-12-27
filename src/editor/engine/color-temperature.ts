// Pure color-temperature shift (warming/cooling). Positive temperature warms
// (red boosted, blue reduced); negative cools. Pure per-pixel math, no canvas.
export interface Rgb { r: number; g: number; b: number }

/** Shift an sRGB color by `temperature` (-100 cool .. +100 warm). Red is scaled
 *  up and blue down when warming (and vice versa); green is untouched. Inputs
 *  clamp to the documented ranges and results to 0-255 integers. */
export function applyColorTemperature(rgb: Rgb, temperature: number): Rgb {
  const t = Math.max(-100, Math.min(100, temperature)) / 100
  const rBoost = 1 + t * 0.6
  const bBoost = 1 - t * 0.6
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)))
  return { r: clamp(rgb.r * rBoost), g: clamp(rgb.g), b: clamp(rgb.b * bBoost) }
}
