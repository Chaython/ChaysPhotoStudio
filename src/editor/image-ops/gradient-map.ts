// Pure gradient map (the "gradient-map" adjustment layer currently returns
// 'none'). Maps each pixel's luminance through a gradient defined by colour
// stops, producing a duotone/tritone/tint effect. Pure data; no canvas.

export interface GradientStop { pos: number; r: number; g: number; b: number }

/** Sample the gradient at normalised t (clamped 0..1): linear interpolation
 *  between the two stops bracketing t, clamped to the end stops outside the
 *  range. Stops are sorted by position; an empty stop list yields black. */
export function sampleGradient(stops: readonly GradientStop[], t: number): [number, number, number] {
  if (stops.length === 0) return [0, 0, 0]
  const sorted = [...stops].sort((a, b) => a.pos - b.pos)
  const x = Math.max(0, Math.min(1, t))
  if (x <= sorted[0].pos) return [sorted[0].r, sorted[0].g, sorted[0].b]
  const last = sorted[sorted.length - 1]
  if (x >= last.pos) return [last.r, last.g, last.b]
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i], b = sorted[i + 1]
    if (x <= b.pos) {
      const span = b.pos - a.pos
      const f = span > 0 ? (x - a.pos) / span : 0
      return [a.r + (b.r - a.r) * f, a.g + (b.g - a.g) * f, a.b + (b.b - a.b) * f]
    }
  }
  return [last.r, last.g, last.b]
}

/** Gradient-map every pixel by its Rec.709 luminance (alpha preserved);
 *  returns a new buffer of the same length. An empty stop list returns a
 *  copy; a single stop fills every pixel with that colour. */
export function gradientMapPixels(pixels: Uint8ClampedArray, stops: readonly GradientStop[]): Uint8ClampedArray {
  const out = new Uint8ClampedArray(pixels.length)
  if (stops.length === 0) { out.set(pixels); return out }
  for (let i = 0; i < pixels.length; i += 4) {
    const lum = (0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2]) / 255
    const [r, g, b] = sampleGradient(stops, lum)
    out[i] = r; out[i + 1] = g; out[i + 2] = b; out[i + 3] = pixels[i + 3]
  }
  return out
}
