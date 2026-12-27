// Pure blend spine editing (parity line 199 — the "wiring it into the blend
// tool UI/spine editing remains" gap). Edit primitives over the blend spine
// path: move/insert/remove points and arc-length resampling. Every operation
// returns a new path (source preserved); invalid indices or non-finite
// coordinates are no-ops (null). Pure data; no canvas.
import { pointAtDistance, polylineLength } from './polyline-arc'

export interface SpinePoint { x: number; y: number }

function validPoint(p: { x: number; y: number }): boolean {
  return Number.isFinite(p.x) && Number.isFinite(p.y)
}

/** Move the spine point at `index`; out-of-range index or non-finite
 *  coordinates are no-ops (null). */
export function setSpinePoint(path: readonly SpinePoint[], index: number, x: number, y: number): SpinePoint[] | null {
  if (!Number.isInteger(index) || index < 0 || index >= path.length) return null
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null
  return path.map((p, i) => (i === index ? { x, y } : { ...p }))
}

/** Insert a point at `index` (clamped into the path); out-of-bounds index or
 *  non-finite coordinates are no-ops (null). */
export function insertSpinePoint(path: readonly SpinePoint[], index: number, x: number, y: number): SpinePoint[] | null {
  if (!Number.isInteger(index) || !Number.isFinite(x) || !Number.isFinite(y)) return null
  const clamped = Math.max(0, Math.min(path.length, index))
  const out = path.map(p => ({ ...p }))
  out.splice(clamped, 0, { x, y })
  return out
}

/** Remove the spine point at `index`; out-of-range index or a result below
 *  two points (a blend needs both endpoints) is a no-op (null). */
export function removeSpinePoint(path: readonly SpinePoint[], index: number): SpinePoint[] | null {
  if (!Number.isInteger(index) || index < 0 || index >= path.length) return null
  if (path.length <= 2) return null
  return path.filter((_, i) => i !== index).map(p => ({ ...p }))
}

/** Replace the whole spine; any non-finite point rejects (null). */
export function replaceSpine(path: readonly SpinePoint[], points: readonly SpinePoint[]): SpinePoint[] | null {
  if (points.length === 0 || !points.every(validPoint)) return null
  return points.map(p => ({ ...p }))
}

/** Resample the spine into `count` evenly arc-length-spaced points (via the
 *  shared polyline arc-length sampler). Fewer than 2 points, a count below 2,
 *  a zero-length path or non-finite input rejects (null). */
export function resampleSpine(path: readonly SpinePoint[], count: number): SpinePoint[] | null {
  const n = Math.floor(count)
  if (path.length < 2 || n < 2) return null
  if (!path.every(validPoint)) return null
  const total = polylineLength(path)
  if (!(total > 0)) return null
  const out: SpinePoint[] = []
  for (let i = 0; i < n; i++) out.push({ ...pointAtDistance(path, (total * i) / (n - 1)).point })
  return out
}
