// Pure colour replacement (parity: Replace Color / tolerance-based recolor
// without the canvas). Replaces pixels whose RGB is within a tolerance of a
// source colour with a target colour. Pure data; no canvas.

export interface ReplaceColorOptions {
  /** Source colour to match (RGB). */
  from: [number, number, number]
  /** Replacement colour (RGB). */
  to: [number, number, number]
  /** Maximum per-channel distance (0..255) to count as a match; default 32. */
  tolerance?: number
}

/** Replace pixels within `tolerance` (max per-channel distance) of `from`
 *  with `to`, preserving alpha; null for an empty buffer or a non-multiple-
 *  of-4 length. Returns the replacement count. */
export function replaceColorPixels(pixels: Uint8ClampedArray, opts: ReplaceColorOptions): { pixels: Uint8ClampedArray; replaced: number } | null {
  if (pixels.length === 0 || pixels.length % 4 !== 0) return null
  const tol = Math.max(0, Math.min(255, opts.tolerance ?? 32))
  const out = new Uint8ClampedArray(pixels.length)
  let replaced = 0
  for (let i = 0; i < pixels.length; i += 4) {
    const dr = Math.abs(pixels[i] - opts.from[0])
    const dg = Math.abs(pixels[i + 1] - opts.from[1])
    const db = Math.abs(pixels[i + 2] - opts.from[2])
    if (dr <= tol && dg <= tol && db <= tol) {
      out[i] = opts.to[0]; out[i + 1] = opts.to[1]; out[i + 2] = opts.to[2]; out[i + 3] = pixels[i + 3]
      replaced++
    } else {
      out[i] = pixels[i]; out[i + 1] = pixels[i + 1]; out[i + 2] = pixels[i + 2]; out[i + 3] = pixels[i + 3]
    }
  }
  return { pixels: out, replaced }
}
