// Pure halftone screen (parity: a halftone/dot-screen effect without the
// canvas). Each cell gets a black dot whose radius grows with the cell's
// darkness, on a white background. Pure data; no canvas.

/** Halftone an RGBA buffer into `cellSize` x `cellSize` cells: each cell draws
 *  a black dot at its centre with radius (1 - avgLuminance/255) * cellSize/2 on
 *  a white background; null for an empty buffer, a non-multiple-of-4 length,
 *  a non-positive cell size, or a buffer shorter than w*h*4. An all-white cell
 *  draws no dot. */
export function halftonePixels(src: Uint8ClampedArray, w: number, h: number, cellSize: number): Uint8ClampedArray | null {
  if (src.length === 0 || src.length % 4 !== 0) return null
  const sw = Math.floor(w), sh = Math.floor(h), cs = Math.floor(cellSize)
  if (!(sw > 0 && sh > 0 && cs > 0) || src.length < sw * sh * 4) return null
  const out = new Uint8ClampedArray(sw * sh * 4)
  for (let i = 0; i < out.length; i += 4) { out[i] = 255; out[i + 1] = 255; out[i + 2] = 255; out[i + 3] = 255 }
  for (let by = 0; by < sh; by += cs) {
    const yEnd = Math.min(sh, by + cs)
    for (let bx = 0; bx < sw; bx += cs) {
      const xEnd = Math.min(sw, bx + cs)
      let lum = 0, n = 0
      for (let y = by; y < yEnd; y++) {
        for (let x = bx; x < xEnd; x++) {
          const s = (y * sw + x) * 4
          lum += 0.299 * src[s] + 0.587 * src[s + 1] + 0.114 * src[s + 2]; n++
        }
      }
      const radius = (1 - lum / n / 255) * (cs / 2)
      if (radius <= 0) continue
      const cx = bx + cs / 2, cy = by + cs / 2
      for (let y = by; y < yEnd; y++) {
        for (let x = bx; x < xEnd; x++) {
          const dx = x - cx, dy = y - cy
          if (dx * dx + dy * dy <= radius * radius) {
            const o = (y * sw + x) * 4
            out[o] = 0; out[o + 1] = 0; out[o + 2] = 0; out[o + 3] = 255
          }
        }
      }
    }
  }
  return out
}
