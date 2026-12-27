// Pure object-blend interpolation (parity line 199: Illustrator blend tool and
// spine). Generates evenly-spaced intermediate polygons between two
// equal-length point lists with selectable easing. No canvas/DOM.
export interface BlendPoint { x: number; y: number }
export type BlendEasing = 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out'

/** Map a normalized blend parameter t (0..1) through an easing curve. */
export function blendEasing(t: number, easing: BlendEasing = 'linear'): number {
  const x = Math.max(0, Math.min(1, t))
  switch (easing) {
    case 'ease-in': return x * x
    case 'ease-out': return 1 - (1 - x) * (1 - x)
    case 'ease-in-out': return x * x * (3 - 2 * x)
    default: return x
  }
}

/** Generate `steps` intermediate polygons evenly spaced between a and b
 *  (t = i/(steps+1), endpoints excluded). Mismatched or empty inputs and a
 *  non-positive step count yield an empty blend. */
export function interpolateBlendShapes(
  a: readonly BlendPoint[],
  b: readonly BlendPoint[],
  steps: number,
  easing: BlendEasing = 'linear',
): BlendPoint[][] {
  const count = Math.floor(steps)
  if (count <= 0 || a.length === 0 || a.length !== b.length) return []
  const out: BlendPoint[][] = []
  for (let i = 1; i <= count; i++) {
    const e = blendEasing(i / (count + 1), easing)
    out.push(a.map((p, idx) => ({
      x: p.x + (b[idx].x - p.x) * e,
      y: p.y + (b[idx].y - p.y) * e,
    })))
  }
  return out
}
