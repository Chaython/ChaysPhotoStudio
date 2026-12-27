// Pure connected-component labeling (parity: mask/selection region analysis
// without the canvas). Labels 4-connected runs of set pixels in a binary
// mask. Pure data; no canvas.

export interface ComponentLabeling { labels: Uint16Array; count: number }

/** Label 4-connected set pixels (nonzero) in a binary mask; labels are
 *  1..count (scan order), 0 = unset. Null for non-positive dimensions or a
 *  mask shorter than w*h. */
export function labelConnectedComponents(mask: Uint8Array, w: number, h: number): ComponentLabeling | null {
  const sw = Math.floor(w), sh = Math.floor(h)
  if (!(sw > 0 && sh > 0) || mask.length < sw * sh) return null
  const labels = new Uint16Array(sw * sh)
  let count = 0
  const stack: number[] = []
  for (let start = 0; start < sw * sh; start++) {
    if (!mask[start] || labels[start]) continue
    count++
    labels[start] = count
    stack.push(start)
    while (stack.length) {
      const p = stack.pop()!
      const x = p % sw, y = (p - x) / sw
      if (x > 0 && mask[p - 1] && !labels[p - 1]) { labels[p - 1] = count; stack.push(p - 1) }
      if (x < sw - 1 && mask[p + 1] && !labels[p + 1]) { labels[p + 1] = count; stack.push(p + 1) }
      if (y > 0 && mask[p - sw] && !labels[p - sw]) { labels[p - sw] = count; stack.push(p - sw) }
      if (y < sh - 1 && mask[p + sw] && !labels[p + sw]) { labels[p + sw] = count; stack.push(p + sw) }
    }
  }
  return { labels, count }
}
