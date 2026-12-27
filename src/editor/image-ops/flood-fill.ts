// Pure flood fill (parity: the Paint Bucket tool without the canvas). Fills a
// contiguous region of similar colour from a seed pixel with a tolerance.
// Pure data; no canvas.

/** Flood-fill from (x, y): replace the contiguous 4-connected region of
 *  pixels within `tolerance` (max per-channel distance) of the seed colour
 *  with `fill`; null for out-of-range coordinates or a buffer shorter than
 *  w*h*4. Returns the filled-pixel count. */
export function floodFillPixels(pixels: Uint8ClampedArray, w: number, h: number, x: number, y: number, fill: [number, number, number, number], tolerance = 32): { pixels: Uint8ClampedArray; filled: number } | null {
  const sw = Math.floor(w), sh = Math.floor(h)
  if (!(sw > 0 && sh > 0) || pixels.length < sw * sh * 4) return null
  const sx = Math.floor(x), sy = Math.floor(y)
  if (sx < 0 || sx >= sw || sy < 0 || sy >= sh) return null
  const tol = Math.max(0, Math.min(255, tolerance))
  const seed = (sy * sw + sx) * 4
  const sr = pixels[seed], sg = pixels[seed + 1], sb = pixels[seed + 2], sa = pixels[seed + 3]
  const out = new Uint8ClampedArray(pixels)
  const matches = (i: number) => Math.abs(pixels[i] - sr) <= tol && Math.abs(pixels[i + 1] - sg) <= tol && Math.abs(pixels[i + 2] - sb) <= tol && Math.abs(pixels[i + 3] - sa) <= tol
  const visited = new Uint8Array(sw * sh)
  const stack = [sy * sw + sx]
  visited[sy * sw + sx] = 1
  let filled = 0
  while (stack.length) {
    const p = stack.pop()!
    const i = p * 4
    out[i] = fill[0]; out[i + 1] = fill[1]; out[i + 2] = fill[2]; out[i + 3] = fill[3]
    filled++
    const px = p % sw, py = (p - px) / sw
    if (px > 0 && !visited[p - 1] && matches((p - 1) * 4)) { visited[p - 1] = 1; stack.push(p - 1) }
    if (px < sw - 1 && !visited[p + 1] && matches((p + 1) * 4)) { visited[p + 1] = 1; stack.push(p + 1) }
    if (py > 0 && !visited[p - sw] && matches((p - sw) * 4)) { visited[p - sw] = 1; stack.push(p - sw) }
    if (py < sh - 1 && !visited[p + sw] && matches((p + sw) * 4)) { visited[p + sw] = 1; stack.push(p + sw) }
  }
  return { pixels: out, filled }
}
