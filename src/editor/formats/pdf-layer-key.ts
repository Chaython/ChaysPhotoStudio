/**
 * A short key that describes how a recovered layer looks.
 *
 * The import remembers the key of every layer it recovers. The export compares
 * the key of the layer with the key of the import: when the two differ, the
 * user changed the mark of the layer, so the export draws the layer itself
 * instead of copying the appearance of the source.
 *
 * The place of the layer is not part of the key: the appearance of an
 * annotation is drawn inside the box of the annotation, so a mark that was only
 * moved still looks right. The points of a path are part of the key, because
 * the appearance of an ink stroke holds the points of the source.
 */
import type { ShapeSpec } from '../types'

/** The parts of a layer that decide how it looks. */
export interface PdfLayerLook {
  /** The kind of the layer: shape, text, raster or smart object. */
  kind: string
  /** The opacity of the layer in percent. */
  opacity?: number
  /** The geometry and the colors of a shape layer. */
  shape?: Partial<ShapeSpec> | null
}

/** Round a number, so a tiny difference does not change the key. */
function keyNumber(value: number | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'x'
  return value.toFixed(3)
}

/** Colors are compared as they are written, without spaces or upper case. */
function keyColor(value: string | null | undefined): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '-'
}

/** The key of a shape: its size, its colors and its path. */
function shapeKey(shape: Partial<ShapeSpec>): string {
  const parts = [
    shape.shape ?? '-',
    keyNumber(shape.w), keyNumber(shape.h),
    keyNumber(shape.radius), keyNumber(shape.sides), keyNumber(shape.starInset),
    keyColor(shape.fill), keyNumber(shape.fillOpacity),
    keyColor(shape.stroke), keyNumber(shape.strokeWidth), keyNumber(shape.strokeOpacity),
    shape.dash ?? '-',
  ]
  const anchors = shape.pathAnchors
  if (anchors?.length) {
    parts.push(`p${anchors.length}`)
    for (const anchor of anchors) {
      parts.push([
        keyNumber(anchor.x), keyNumber(anchor.y),
        keyNumber(anchor.inX), keyNumber(anchor.inY),
        keyNumber(anchor.outX), keyNumber(anchor.outY),
      ].join(','))
    }
    if (shape.pathClosed) parts.push('closed')
  }
  return parts.join('|')
}

/**
 * The key of a layer, or undefined when the layer has nothing to describe.
 *
 * Only a shape layer has a key: the text of a text layer and the pixels of a
 * raster layer are compared by the export itself.
 */
export function pdfLayerKey(layer: PdfLayerLook): string | undefined {
  if (layer.kind !== 'shape' || !layer.shape) return undefined
  const text = `${layer.kind}|${keyNumber(layer.opacity ?? 100)}|${shapeKey(layer.shape)}`
  return hashText(text)
}

/** A short hash of a text, so the key stays small in the project file. */
function hashText(text: string): string {
  let hash = 0x811c9dc5
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}
