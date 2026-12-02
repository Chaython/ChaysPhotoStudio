/**
 * The defaults of a layer that comes from a parsed document.
 *
 * A parser names only the parts of a layer it knows. The engine fills the rest
 * with these values, so a layer of an imported document always looks the same,
 * whether the parser named every part or not.
 */
import type { ShapeSpec, TextSpec } from '../types'

export const DEFAULT_TEXT: TextSpec = {
  content: 'Type here', fontFamily: 'Arial', fontSize: 48, color: '#000000',
  bold: false, italic: false, align: 'left', lineHeight: 1.2, tracking: 0, x: 0, y: 48,
}

export const DEFAULT_SHAPE: ShapeSpec = {
  shape: 'rect', x: 0, y: 0, w: 100, h: 100, radius: 0,
  fill: '#000000', fillOpacity: 100, stroke: null, strokeWidth: 0, strokeOpacity: 100,
  sides: 5, starInset: 50,
}
