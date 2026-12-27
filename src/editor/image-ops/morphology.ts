// Pure mask morphology (parity: selection/mask refinement without the
// canvas). Dilates and erodes a binary mask (nonzero = set) with a square
// kernel of the given radius, clamped at the borders. Pure data; no canvas.

function morphMask(mask: Uint8Array, w: number, h: number, radius: number, mode: 'dilate' | 'erode'): Uint8Array | null {
  const sw = Math.floor(w), sh = Math.floor(h)
  if (!(sw > 0 && sh > 0) || mask.length < sw * sh) return null
  const r = Math.max(0, Math.floor(radius))
  const out = new Uint8Array(sw * sh)
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      let anySet = false, anyClear = false
      for (let dy = -r; dy <= r; dy++) {
        const yy = Math.max(0, Math.min(sh - 1, y + dy))
        for (let dx = -r; dx <= r; dx++) {
          const xx = Math.max(0, Math.min(sw - 1, x + dx))
          if (mask[yy * sw + xx]) anySet = true; else anyClear = true
        }
      }
      out[y * sw + x] = mode === 'dilate' ? (anySet ? 255 : 0) : (anyClear ? 0 : 255)
    }
  }
  return out
}

/** Dilate a binary mask by `radius` (square kernel); null for non-positive
 *  dimensions or a mask shorter than w*h. */
export function dilateMask(mask: Uint8Array, w: number, h: number, radius: number): Uint8Array | null {
  return morphMask(mask, w, h, radius, 'dilate')
}

/** Erode a binary mask by `radius` (square kernel); same guards as dilate. */
export function erodeMask(mask: Uint8Array, w: number, h: number, radius: number): Uint8Array | null {
  return morphMask(mask, w, h, radius, 'erode')
}
