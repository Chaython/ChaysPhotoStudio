// Pure path boolean mask operations (parity line 196 — boolean
// reconstruction on the mask components the compound-shape path uses).
// Applies union/subtract/intersect/exclude to two same-size mask alpha
// buffers (0..255): union = max, subtract = a*(1-b), intersect = min,
// exclude = |a-b|. Size mismatch or empty inputs reject (null). Pure data;
// no canvas.

export type PathBooleanOperation = 'union' | 'subtract' | 'intersect' | 'exclude'

/** Combine two mask alpha buffers with a boolean operation; null when the
 *  buffers differ in size or are empty. */
export function applyPathBooleanMask(
  a: Uint8ClampedArray, b: Uint8ClampedArray, operation: PathBooleanOperation,
): Uint8ClampedArray | null {
  if (a.length === 0 || b.length === 0 || a.length !== b.length) return null
  const out = new Uint8ClampedArray(a.length)
  for (let i = 0; i < a.length; i++) {
    const x = a[i], y = b[i]
    switch (operation) {
      case 'union': out[i] = Math.max(x, y); break
      case 'subtract': out[i] = Math.round(x * (255 - y) / 255); break
      case 'intersect': out[i] = Math.min(x, y); break
      case 'exclude': out[i] = Math.abs(x - y); break
    }
  }
  return out
}
