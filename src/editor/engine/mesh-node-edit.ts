// Pure gradient-mesh node editing (parity line 198 — the editable mesh).
// Moves a mesh node to a new normalized position and sets a node's colour/
// opacity, both clamped and source-preserving; the direct node-drag/edit
// primitives the mesh UI consumes. Pure data; no canvas.
import type { GradientMeshSpec } from '../types'
import { isValidGradientMeshSpec } from './gradient-mesh'

const clamp01 = (v: number) => Math.max(0, Math.min(1, v))

/** Move the node at `index` to normalized (`u`,`v`) clamped to 0..1; null for
 *  an invalid spec, out-of-range index or non-finite coordinates. */
export function moveGradientMeshNode(
  mesh: GradientMeshSpec, index: number, u: number, v: number,
): GradientMeshSpec | null {
  if (!isValidGradientMeshSpec(mesh)) return null
  if (!Number.isInteger(index) || index < 0 || index >= mesh.nodes.length) return null
  if (!Number.isFinite(u) || !Number.isFinite(v)) return null
  const nodes = mesh.nodes.map((node, i) =>
    i === index ? { ...node, u: clamp01(u), v: clamp01(v) } : { ...node })
  return { ...mesh, nodes }
}

/** Set the node at `index` colour (hex) and opacity clamped to 0..100; null
 *  for an invalid spec, out-of-range index, malformed colour or non-finite
 *  opacity. */
export function setGradientMeshNodeColor(
  mesh: GradientMeshSpec, index: number, color: string, opacity: number,
): GradientMeshSpec | null {
  if (!isValidGradientMeshSpec(mesh)) return null
  if (!Number.isInteger(index) || index < 0 || index >= mesh.nodes.length) return null
  if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) return null
  if (!Number.isFinite(opacity)) return null
  const nodes = mesh.nodes.map((node, i) =>
    i === index
      ? { ...node, color: color.toLowerCase(), opacity: Math.max(0, Math.min(100, opacity)) }
      : { ...node })
  return { ...mesh, nodes }
}
