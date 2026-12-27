// Pure gradient mesh pixel tile renderer (parity row 198 — mesh renderer
// wiring). Renders a document-space tile of a mesh into a caller-sized RGBA
// buffer by sampling curved cell colour per pixel (sampleMeshCellColor):
// pixel -> normalized (u,v) -> containing cell -> premultiplied colour and
// opacity. Invalid mesh/frame/tile rejects (null). Pure data; no canvas.
import type { GradientMeshSpec } from '../types'
import { isValidGradientMeshSpec, type GradientMeshFrame, type GradientMeshTile } from './gradient-mesh'
import { sampleMeshCellColor } from './mesh-cell-color'

/** Render one document-space mesh tile into an RGBA buffer (width*height*4
 *  bytes). Pixels outside the mesh clamp to its edge cells. */
export function renderMeshTilePixels(
  mesh: GradientMeshSpec, frame: GradientMeshFrame, tile: GradientMeshTile,
): Uint8ClampedArray | null {
  if (!isValidGradientMeshSpec(mesh)) return null
  if (!Number.isFinite(frame.x) || !Number.isFinite(frame.y) || !(frame.width > 0) || !(frame.height > 0)) return null
  if (!Number.isInteger(tile.x) || !Number.isInteger(tile.y) || !(tile.width > 0) || !(tile.height > 0)) return null
  const out = new Uint8ClampedArray(tile.width * tile.height * 4)
  for (let py = 0; py < tile.height; py++) {
    for (let px = 0; px < tile.width; px++) {
      const u = Math.max(0, Math.min(1, (tile.x + px + 0.5 - frame.x) / frame.width))
      const v = Math.max(0, Math.min(1, (tile.y + py + 0.5 - frame.y) / frame.height))
      const row = Math.max(0, Math.min(mesh.rows - 2, Math.floor(v * (mesh.rows - 1))))
      const col = Math.max(0, Math.min(mesh.columns - 2, Math.floor(u * (mesh.columns - 1))))
      const sample = sampleMeshCellColor(mesh, row, col, u * (mesh.columns - 1) - col, v * (mesh.rows - 1) - row)
      if (!sample) return null
      const i = (py * tile.width + px) * 4
      out[i] = sample.color[0]
      out[i + 1] = sample.color[1]
      out[i + 2] = sample.color[2]
      out[i + 3] = Math.round(sample.opacity * 255 / 100)
    }
  }
  return out
}
