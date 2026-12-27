// Pure paste/blit (parity: compositing a region into another buffer without
// the canvas). Pastes a source RGBA buffer into a destination at an offset,
// clipping to the destination bounds. Pure data; no canvas.

/** Paste `src` (sw*sh*4 RGBA) into `dst` (dw*dh*4) at (dx, dy), clipping to
 *  dst bounds; null for non-positive dimensions or a short dst/src buffer.
 *  Returns a new destination buffer; inputs are never mutated. */
export function pastePixels(dst: Uint8ClampedArray, dw: number, dh: number, src: Uint8ClampedArray, sw: number, sh: number, dx: number, dy: number): Uint8ClampedArray | null {
  const DW = Math.floor(dw), DH = Math.floor(dh), SW = Math.floor(sw), SH = Math.floor(sh)
  if (!(DW > 0 && DH > 0 && SW > 0 && SH > 0)) return null
  if (dst.length < DW * DH * 4 || src.length < SW * SH * 4) return null
  const out = new Uint8ClampedArray(dst)
  for (let sy = 0; sy < SH; sy++) {
    const ty = dy + sy
    if (ty < 0 || ty >= DH) continue
    for (let sx = 0; sx < SW; sx++) {
      const tx = dx + sx
      if (tx < 0 || tx >= DW) continue
      const s = (sy * SW + sx) * 4
      const d = (ty * DW + tx) * 4
      out[d] = src[s]; out[d + 1] = src[s + 1]; out[d + 2] = src[s + 2]; out[d + 3] = src[s + 3]
    }
  }
  return out
}
