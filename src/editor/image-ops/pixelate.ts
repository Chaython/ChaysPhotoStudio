// Pure pixelate/mosaic (parity: the pixelate filter without the canvas).
// Averages each blockSize x blockSize block into a flat colour, keeping the
// buffer dimensions. Pure data; no canvas.

/** Pixelate an RGBA buffer into `blockSize` x `blockSize` blocks (each block
 *  flattened to its average RGBA); null for an empty buffer, a non-multiple-
 *  of-4 length, a non-positive block size, or a buffer shorter than w*h*4.
 *  blockSize 1 reproduces the source. */
export function pixelatePixels(pixels: Uint8ClampedArray, w: number, h: number, blockSize: number): Uint8ClampedArray | null {
  if (pixels.length === 0 || pixels.length % 4 !== 0) return null
  const sw = Math.floor(w), sh = Math.floor(h), bs = Math.floor(blockSize)
  if (!(sw > 0 && sh > 0 && bs > 0) || pixels.length < sw * sh * 4) return null
  const out = new Uint8ClampedArray(pixels.length)
  for (let by = 0; by < sh; by += bs) {
    const yEnd = Math.min(sh, by + bs)
    for (let bx = 0; bx < sw; bx += bs) {
      const xEnd = Math.min(sw, bx + bs)
      let r = 0, g = 0, b = 0, a = 0, n = 0
      for (let y = by; y < yEnd; y++) {
        for (let x = bx; x < xEnd; x++) {
          const s = (y * sw + x) * 4
          r += pixels[s]; g += pixels[s + 1]; b += pixels[s + 2]; a += pixels[s + 3]; n++
        }
      }
      const fr = r / n, fg = g / n, fb = b / n, fa = a / n
      for (let y = by; y < yEnd; y++) {
        for (let x = bx; x < xEnd; x++) {
          const o = (y * sw + x) * 4
          out[o] = fr; out[o + 1] = fg; out[o + 2] = fb; out[o + 3] = fa
        }
      }
    }
  }
  return out
}
