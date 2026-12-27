// Pure .cube LUT interchange (parity line 69 — "1-D .cube shaper sections,
// 3D LUT export and per-LUT metadata fields"). Writes 1-D and 3-D .cube
// documents with TITLE/DOMAIN metadata and arbitrary extra metadata lines,
// and round-trips through the existing .cube parser. Pure data; no canvas.
import { parseCubeFile, type Lut1D, type Lut3D } from '../plugins/gimp-lut'

export interface CubeLutMeta {
  title?: string
  domainMin?: [number, number, number]
  domainMax?: [number, number, number]
  /** Extra metadata lines written as `KEY "value"` (e.g. LOOK_NAME, COPYRIGHT). */
  fields?: Record<string, string>
}

function metaLines(meta: CubeLutMeta): string[] {
  const lines: string[] = []
  if (meta.title) lines.push(`TITLE "${meta.title}"`)
  for (const [key, value] of Object.entries(meta.fields ?? {})) lines.push(`${key} "${value}"`)
  return lines
}

/** Serialize a 1-D .cube LUT (LUT_1D_SIZE + RGB rows) with metadata. */
export function exportCubeLut1D(lut: Lut1D, meta: CubeLutMeta = {}): string {
  const lines = metaLines(meta)
  lines.push(`LUT_1D_SIZE ${lut.size}`)
  if (meta.domainMin) lines.push(`DOMAIN_MIN ${meta.domainMin.join(' ')}`)
  if (meta.domainMax) lines.push(`DOMAIN_MAX ${meta.domainMax.join(' ')}`)
  for (let i = 0; i < lut.data.length; i += 4) {
    lines.push(`${lut.data[i].toFixed(6)} ${lut.data[i + 1].toFixed(6)} ${lut.data[i + 2].toFixed(6)}`)
  }
  return lines.join('\n') + '\n'
}

/** Serialize a 3-D .cube LUT (LUT_3D_SIZE + RGB rows) with metadata; the
 *  domain falls back to the LUT's own when the meta does not override it. */
export function exportCubeLut3D(lut: Lut3D, meta: CubeLutMeta = {}): string {
  const lines = metaLines(meta)
  lines.push(`LUT_3D_SIZE ${lut.size}`)
  const dmin = meta.domainMin ?? lut.domainMin
  const dmax = meta.domainMax ?? lut.domainMax
  if (dmin) lines.push(`DOMAIN_MIN ${dmin.join(' ')}`)
  if (dmax) lines.push(`DOMAIN_MAX ${dmax.join(' ')}`)
  for (let i = 0; i < lut.data.length; i += 4) {
    lines.push(`${lut.data[i].toFixed(6)} ${lut.data[i + 1].toFixed(6)} ${lut.data[i + 2].toFixed(6)}`)
  }
  return lines.join('\n') + '\n'
}
