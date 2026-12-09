/** Pure gradient-mesh sampling and rasterization helpers.
 *
 * The model stores a rectangular grid of editable color nodes in row-major
 * order. Each cell uses bilinear interpolation in linear-light sRGB so the
 * intermediate colors do not darken as ordinary gamma-space interpolation
 * can. Rendering is bounded to the vector object's local rectangle; the
 * document renderer clips that result to the object's path.
 */
export interface GradientMeshNode {
  color: string
}

export interface GradientMeshData {
  rows: number
  columns: number
  nodes: GradientMeshNode[]
}

type LinearRgb = [number, number, number]

function decodeChannel(value: number): number {
  const v = value / 255
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}

function encodeChannel(value: number): number {
  const v = Math.max(0, Math.min(1, value))
  return Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055))
}

function parseColor(color: string): LinearRgb {
  const match = /^#?([0-9a-f]{6})$/i.exec(color)
  if (!match) throw new Error(`Invalid gradient mesh color: ${color}`)
  const value = match[1]
  return [
    decodeChannel(parseInt(value.slice(0, 2), 16)),
    decodeChannel(parseInt(value.slice(2, 4), 16)),
    decodeChannel(parseInt(value.slice(4, 6), 16)),
  ]
}

export function validateGradientMesh(mesh: GradientMeshData): void {
  if (!Number.isInteger(mesh.rows) || !Number.isInteger(mesh.columns) ||
    mesh.rows < 2 || mesh.columns < 2 || mesh.rows > 32 || mesh.columns > 32) {
    throw new Error('Gradient mesh dimensions must be between 2 and 32 nodes')
  }
  if (mesh.nodes.length !== mesh.rows * mesh.columns) {
    throw new Error('Gradient mesh node count does not match its grid dimensions')
  }
  for (const node of mesh.nodes) parseColor(node.color)
}

/** Sample a mesh at normalized coordinates (0..1), returning an sRGB hex color. */
export function sampleGradientMesh(mesh: GradientMeshData, u: number, v: number): string {
  validateGradientMesh(mesh)
  const x = Math.max(0, Math.min(1, u)) * (mesh.columns - 1)
  const y = Math.max(0, Math.min(1, v)) * (mesh.rows - 1)
  const column = Math.min(mesh.columns - 2, Math.floor(x))
  const row = Math.min(mesh.rows - 2, Math.floor(y))
  const tx = x - column, ty = y - row
  const colors = mesh.nodes.map(node => parseColor(node.color))
  const at = (r: number, c: number) => colors[r * mesh.columns + c]
  const corners = [at(row, column), at(row, column + 1), at(row + 1, column), at(row + 1, column + 1)]
  const channels = [0, 1, 2].map(channel => {
    const top = corners[0][channel] * (1 - tx) + corners[1][channel] * tx
    const bottom = corners[2][channel] * (1 - tx) + corners[3][channel] * tx
    return encodeChannel(top * (1 - ty) + bottom * ty)
  })
  return `#${channels.map(value => value.toString(16).padStart(2, '0')).join('')}`
}

/** Render a bounded tile of the local mesh into an optional caller-owned RGBA buffer.
 * Tiling keeps peak temporary memory independent of the object's full area. */
export function renderGradientMeshTile(
  mesh: GradientMeshData,
  totalWidth: number,
  totalHeight: number,
  tileX: number,
  tileY: number,
  width: number,
  height: number,
  target?: Uint8ClampedArray,
): Uint8ClampedArray {
  validateGradientMesh(mesh)
  const totalW = Math.max(1, Math.floor(totalWidth)), totalH = Math.max(1, Math.floor(totalHeight))
  const w = Math.max(1, Math.floor(width)), h = Math.max(1, Math.floor(height))
  const pixels = target ?? new Uint8ClampedArray(w * h * 4)
  if (pixels.length !== w * h * 4) throw new Error('Gradient mesh tile buffer has an invalid length')
  const colors = mesh.nodes.map(node => parseColor(node.color))
  const maxX = mesh.columns - 1, maxY = mesh.rows - 1
  for (let py = 0; py < h; py++) {
    const gy = (Math.max(0, Math.min(totalH - 1, tileY + py)) / Math.max(1, totalH - 1)) * maxY
    const row = Math.min(mesh.rows - 2, Math.floor(gy))
    const ty = gy - row
    for (let px = 0; px < w; px++) {
      const gx = (Math.max(0, Math.min(totalW - 1, tileX + px)) / Math.max(1, totalW - 1)) * maxX
      const column = Math.min(mesh.columns - 2, Math.floor(gx))
      const tx = gx - column
      const tl = colors[row * mesh.columns + column]
      const tr = colors[row * mesh.columns + column + 1]
      const bl = colors[(row + 1) * mesh.columns + column]
      const br = colors[(row + 1) * mesh.columns + column + 1]
      const offset = (py * w + px) * 4
      for (let channel = 0; channel < 3; channel++) {
        const top = tl[channel] * (1 - tx) + tr[channel] * tx
        const bottom = bl[channel] * (1 - tx) + br[channel] * tx
        pixels[offset + channel] = encodeChannel(top * (1 - ty) + bottom * ty)
      }
      pixels[offset + 3] = 255
    }
  }
  return pixels
}

/** Produce RGBA pixels for a local mesh rectangle without depending on DOM APIs. */
export function renderGradientMeshPixels(mesh: GradientMeshData, width: number, height: number): Uint8ClampedArray {
  const w = Math.max(1, Math.floor(width)), h = Math.max(1, Math.floor(height))
  return renderGradientMeshTile(mesh, w, h, 0, 0, w, h)
}
