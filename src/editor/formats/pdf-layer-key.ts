/**
 * A short key that describes how a recovered layer looks.
 *
 * The import remembers the key of every layer it recovers. The export compares
 * the key of the layer with the key of the import: when the two differ, the
 * user changed the mark of the layer, so the export draws the layer itself
 * instead of copying the appearance of the source.
 *
 * The place of a shape layer is not part of the key: the appearance of an
 * annotation is drawn inside the box of the annotation, so a mark that was only
 * moved still looks right. The points of a path are part of the key, because
 * the appearance of an ink stroke holds the points of the source.
 *
 * The place of a text layer is part of the key, because the text of a free-text
 * annotation is drawn at that place inside the box of the annotation.
 */
import type { ShapeSpec, TextSpec } from '../types'

/** The parts of a layer that decide how it looks. */
export interface PdfLayerLook {
  /** The kind of the layer: shape, text, raster or smart object. */
  kind: string
  /** The opacity of the layer in percent. */
  opacity?: number
  /** The geometry and the colors of a shape layer. */
  shape?: Partial<ShapeSpec> | null
  /** The text and its looks of a text layer. */
  text?: Partial<TextSpec> | null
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

/** The key of a text: its words, its face and the place it stands. */
function textKey(text: Partial<TextSpec>): string {
  const parts = [
    text.content ?? '',
    keyNumber(text.x), keyNumber(text.y),
    keyNumber(text.fontSize), text.fontFamily ?? '-',
    keyColor(text.color),
    text.bold ? 'b' : '-', text.italic ? 'i' : '-',
    keyNumber(text.fontWeight),
    text.align ?? '-',
    keyNumber(text.lineHeight), keyNumber(text.tracking),
    keyNumber(text.wordSpacing), keyNumber(text.baselineShift),
    keyNumber(text.boxWidth), keyNumber(text.boxHeight),
  ]
  return parts.join('|')
}

/**
 * The key of a layer, or undefined when the layer has nothing to describe.
 *
 * A shape layer and a text layer have a key: the geometry and the colors of a
 * shape and the words and the face of a text decide how they look. A raster
 * layer has no key: the pixels of a picture are compared by the export itself.
 */
export function pdfLayerKey(layer: PdfLayerLook): string | undefined {
  if (layer.kind === 'shape' && layer.shape) {
    const text = `${layer.kind}|${keyNumber(layer.opacity ?? 100)}|${shapeKey(layer.shape)}`
    return hashText(text)
  }
  if (layer.kind === 'text' && layer.text) {
    const text = `${layer.kind}|${keyNumber(layer.opacity ?? 100)}|${textKey(layer.text)}`
    return hashText(text)
  }
  return undefined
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
