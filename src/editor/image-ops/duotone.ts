// Pure duotone (parity: the Duotone / two-colour gradient map without the
// canvas). Maps each pixel's luminance linearly between a shadow and a
// highlight colour. Pure data; no canvas.

/** Duotone an RGBA buffer: map Rec.601 luminance linearly from `shadow` to
 *  `highlight` (alpha preserved); null for an empty buffer or a non-multiple-
 *  of-4 length. */
export function duotonePixels(pixels: Uint8ClampedArray, shadow: readonly [number, number, number], highlight: readonly [number, number, number]): Uint8ClampedArray | null {
  if (pixels.length === 0 || pixels.length % 4 !== 0) return null
  const out = new Uint8ClampedArray(pixels.length)
  for (let i = 0; i < pixels.length; i += 4) {
    const lum = 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2]
    const t = Math.max(0, Math.min(1, lum / 255))
    out[i] = shadow[0] + (highlight[0] - shadow[0]) * t
    out[i + 1] = shadow[1] + (highlight[1] - shadow[1]) * t
    out[i + 2] = shadow[2] + (highlight[2] - shadow[2]) * t
    out[i + 3] = pixels[i + 3]
  }
  return out
}
