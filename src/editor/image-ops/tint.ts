// Pure tint / photo filter (parity: the Photo Filter / colour-overlay
// operation without the canvas). Mixes each pixel toward a tint colour by a
// strength. Pure data; no canvas.

/** Mix every pixel of an RGBA buffer toward `tint` by `strength` (0 = source,
 *  1 = tint, clamped; alpha preserved); null for an empty buffer or a non-
 *  multiple-of-4 length. */
export function tintPixels(pixels: Uint8ClampedArray, tint: readonly [number, number, number], strength: number): Uint8ClampedArray | null {
  if (pixels.length === 0 || pixels.length % 4 !== 0) return null
  const s = Math.max(0, Math.min(1, strength))
  const out = new Uint8ClampedArray(pixels.length)
  for (let i = 0; i < pixels.length; i += 4) {
    out[i] = pixels[i] + (tint[0] - pixels[i]) * s
    out[i + 1] = pixels[i + 1] + (tint[1] - pixels[i + 1]) * s
    out[i + 2] = pixels[i + 2] + (tint[2] - pixels[i + 2]) * s
    out[i + 3] = pixels[i + 3]
  }
  return out
}
