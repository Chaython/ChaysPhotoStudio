/**
 * Vector-preserving PDF export.
 *
 * Shape layers with native geometry are emitted as real PDF paths. Simple
 * horizontal text is emitted as real, selectable PDF text using bundled
 * metric-compatible fonts (see `pdf-fonts.ts`). Smart Objects, rasters,
 * effect-baked shapes and text that needs browser-only layout are embedded as
 * transparent PNG layers. A document whose appearance depends on adjustment
 * layers, clipping groups, Blend If, a channel target or a blend mode PDF
 * cannot express falls back to the flattened page writer.
 *
 * An imported PDF that the user did not touch is written from the original
 * content of the source, so the text, the vectors and the images of its pages
 * stay real PDF objects that can be selected, searched, copied and edited. The
 * form controls of an imported form are written back as real fields, so the
 * export stays a fillable form; a control that cannot become a field keeps the
 * appearance of the imported widget. A page the user changed and a document
 * with its own PDF layers keep their rendered page image instead.
 *
 * PDF has no notion of the editor's live layer objects, so this is a visual
 * export: the paths are editable in vector tools and the text is copyable,
 * searchable and writable by PDF tools, but neither is linked back to the
 * document. Each exported layer is wrapped in an optional-content group so
 * viewers can toggle it in their Layers panel. Eligible text can optionally be
 * written as AcroForm text fields instead of static text, and an optional
 * signature widget can be added. Imported PDF form controls stay hidden native
 * layers by default; revealing one lets the field writer re-register the
 * original field name, rectangle, value and flags. Widgets recovered from the
 * same source field become widgets of one field so edits stay in sync. Revealed
 * checkboxes and radio buttons become real AcroForm button fields, revealed
 * dropdowns and list boxes become choice fields with their source option lists,
 * and revealed signature widgets become empty signature fields that keep the
 * mark of the source. A signed field keeps the mark of its signature, but the
 * signature itself cannot survive a rewrite, so the field is written empty and
 * can be signed once more. The JavaScript additional actions of recovered
 * fields can be written back with the `formActions` option.
 */
import {
  BlendMode as PdfBlendMode,
  LineCapStyle,
  LineJoinStyle,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFOperator,
  PDFOperatorNames,
  PDFRef,
  PDFStream,
  PDFString,
  TextAlignment,
  TextRenderingMode,
  appendBezierCurve,
  beginText,
  clip,
  closePath,
  colorToComponents,
  concatTransformationMatrix,
  degrees,
  drawObject,
  drawRectangle,
  drawText,
  endPath,
  endText,
  fill as fillPath,
  fillAndStroke,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  rgb,
  setDashPattern,
  setFillingColor,
  setFontAndSize,
  setLineJoin,
  setLineWidth,
  setStrokingRgbColor,
  setTextRenderingMode,
  showText,
  stroke,
  rotateAndSkewTextRadiansAndTranslate,
  type PDFCheckBox,
  type PDFDropdown,
  type PDFObject,
  type PDFFont,
  type PDFOptionList,
  type PDFPage,
  type PDFRadioGroup,
  type PDFTextField,
  type PDFWidgetAnnotation,
} from 'pdf-lib'
import type {
  BlendMode, Layer, PdfHandledAnnotation, PdfSourceNamedDestination, PdfSourceOutline,
  PdfSourceOwnership, PsDocument, ShapeSpec, TextSpec,
} from '../types'
import {
  applyPdfMetadata,
  MAX_PDF_PAGE_POINTS,
  mergePdfMetadata,
  writePdfXmpMetadata,
  type PdfMetadata,
} from './pdf-pages'
import { safePdfLinkUrl, pdfStandardStampName } from './pdf-native'
import { pdfLayerKey } from './pdf-layer-key'
import {
  isCanonicalPdfFingerprint,
  pdfRasterFingerprint,
  pdfSourcePageFingerprint,
} from './pdf-raster-fingerprint'
import {
  normalizePdfSourceId,
  pdfCanonicalSourceObjectKey,
  pdfLayerCanvasRect as resolvePdfLayerCanvasRect,
  pdfLooksLikePdfContentSourceObjectKey,
  pdfPositiveCanvasRect,
  pdfRecoveredSourceObjectKind,
  pdfRecoveredSourcePageNumber,
  pdfSourceAnnotationIdentityState,
  pdfSourceContainerState,
  pdfSourcePageState,
} from './pdf-source-object'
import { isCanonicalPdfAnnotationId, normalizePdfAnnotationId } from './pdf-annotation-identity'
import { cloneCanvas, ctx2d } from '../utils/canvas'
import { layersForActiveArtboard } from '../artboards'
import {
  canonicalPdfPageNumber,
  partitionLayersByPdfSourcePage,
  pdfSourcePageNumberForExport,
} from './pdf-page-groups'
import { pdfSourceFieldInfo, type PdfSourceFieldInfo } from './pdf-form-source'
import { pdfCalculationRefs, writePdfCalculationOrder } from './pdf-form-order'
import { raisePdfVersion } from './pdf-version'
import { pdfXmpPacket } from './pdf-metadata'
import {
  PdfSourceIndex,
  type PdfCarriedAnnotation,
  type RecoveredPdfAnnotation,
  type StaticPdfAppearance,
} from './pdf-source-index'
import { canvasPageSourcesToPdf, defaultPdfMetadata, type PdfPageSource } from './pdf-multipage-export'
import {
  PDF_ANNOTATION_HIDDEN,
  PDF_ANNOTATION_INVISIBLE,
  PDF_ANNOTATION_NO_VIEW,
  PDF_ANNOTATION_PRINT,
} from './pdf-annotation-entries'
import {
  PdfFontProvider,
  pdfFontCanEncode,
  pdfFontRoleFor,
  pdfFontStyleFor,
  type PdfFontLoader,
} from './pdf-fonts'

const MAX_LAYER_PIXELS = 100_000_000

/** Resource names used for the invisible text layer fonts. */
let pdfInvisibleFontCounter = 0
/** Resource names used for the appearances of imported widgets. */
let pdfSourceWidgetCounter = 0
/** Standard cubic approximation of a quarter circle. */
const KAPPA = 0.5522847498307936

export interface PdfSignatureFieldOptions {
  /** Fully qualified AcroForm field name; defaults to "Signature". */
  name?: string
  /** Widget width in PDF points; defaults to 180. */
  width?: number
  /** Widget height in PDF points; defaults to 54. */
  height?: number
  /** Margin from the page's right and bottom edges in PDF points; defaults to 18. */
  margin?: number
}

export interface VectorPdfOptions {
  metadata?: PdfMetadata
  /** Document resolution in pixels per inch; defaults to the document value. */
  ppi?: number
  /** Output scale relative to document pixels; default 1. */
  scale?: number
  /** JPEG quality for the flattened fallback, 0..1; default 0.92. */
  quality?: number
  /** Prepared document-space surface with masks, vector masks, FX and filters baked in. */
  prepareLayer: (layer: Layer) => HTMLCanvasElement | null
  /** Full flattened composite, used only when vectors cannot be preserved. */
  flatten: () => HTMLCanvasElement
  /**
   * Flatten one page of an imported PDF. A fallback keeps every imported page,
   * so the caller renders the layers of a single source page into a canvas of
   * the requested document-pixel size.
   */
  flattenPage?: (layers: readonly Layer[], width: number, height: number) => HTMLCanvasElement | null
  /** Override for the bundled PDF font loader; used by validation harnesses. */
  fontLoader?: PdfFontLoader
  /**
   * Write eligible text layers as fillable AcroForm text fields, re-register
   * revealed imported checkboxes/radio buttons as button fields, restore
   * revealed dropdown/list boxes as choice fields, and recreate revealed
   * signature widgets as empty signature fields that keep the mark of the
   * source.
   */
  textFields?: boolean
  /**
   * Re-emit the JavaScript additional actions (`/AA`) recovered from imported
   * form fields. Off by default because exported scripts run in the reader.
   */
  formActions?: boolean
  /**
   * Export the structure recovered from an imported PDF - its text, vectors,
   * images and annotations - instead of the imported page image. The result is
   * editable and much smaller, but content that could not be recovered is lost.
   */
  preferPdfStructure?: boolean
  /** Add an empty AcroForm signature widget so the export can be signed. */
  signatureField?: boolean | PdfSignatureFieldOptions
}

export interface VectorPdfResult {
  blob: Blob
  /** PDF pages written; an imported PDF keeps one page per source page. */
  pages: number
  /** Shape layers emitted as native PDF vector paths. */
  vectorLayers: number
  /** Text layers emitted as selectable PDF text with an embedded font. */
  textLayers: number
  /** Text written as fillable AcroForm text fields; linked widgets count once. */
  textFields: number
  /** Imported checkboxes/radio buttons re-registered as AcroForm button fields. */
  buttonFields: number
  /** Imported dropdowns/list boxes re-registered as AcroForm choice fields; linked widgets count once. */
  choiceFields: number
  /** Recovered external links written back as clickable URI annotations. */
  linkAnnotations: number
  /** Recovered stamps written back as Stamp annotations. */
  stampAnnotations: number
  /** Recovered sticky notes written back as Text annotations. */
  noteAnnotations: number
  /** Recovered text markup written back as Highlight/Underline/StrikeOut/Squiggly annotations. */
  markupAnnotations: number
  /** Recovered free-text annotations written back as FreeText annotations. */
  freeTextAnnotations: number
  /** Recovered ink and geometric annotations written back as PDF annotations. */
  drawingAnnotations: number
  /** Recovered paperclips written back as FileAttachment annotations. */
  attachmentAnnotations: number
  /** Layers embedded as transparent raster images. */
  rasterLayers: number
  /** Toggleable optional-content groups written for the exported layers. */
  layerGroups: number
  /** Imported pages written from the original content of the source PDF. */
  sourcePages: number
  /** Annotations the editor cannot edit that were written back as annotations. */
  carriedAnnotations: number
  /** Bookmarks of the imported document written back into the export. */
  bookmarks: number
  /** Embedded files of the imported document copied into the export. */
  attachments: number
  /** Named destinations of the imported document written back into the export. */
  namedDestinations: number
  /** True when the open action of the imported document was kept. */
  openAction: boolean
  /** True when the additional actions of the imported document were kept. */
  documentActions: boolean
  /** Document-level scripts of the imported document that were kept. */
  documentScripts: number
  /** Page transitions and display durations copied from the imported document. */
  pageTransitions: number
  /** Page thumbnails copied from the imported document. */
  pageThumbnails: number
  /** True when the document information of the imported document was kept. */
  documentInfo: boolean
  /** Structure elements of the imported document copied into the export. */
  structureElements: number
  /** Pages of the imported document that kept their structure. */
  structurePages: number
  /** Annotations of the imported document put back into the structure. */
  structureAnnotations: number
  /** Article threads of the imported document written back into the export. */
  threads: number
  /** Article beads of the pages of the imported document written back. */
  beads: number
  /** Output intents (color profiles) of the imported document kept in the export. */
  outputIntents: number
  /** Legal notice and private data of the imported document kept in the export. */
  documentDetails: number
  /** Associated files of the imported document kept in the export. */
  associatedFiles: number
  /** Fields of the imported document kept in the calculation order of the form. */
  calculationOrder: number
  /** AcroForm signature widgets added to the page. */
  signatureFields: number
  /** True when the whole page had to be flattened. */
  flattened: boolean
  /** Human-readable reason for a flattened fallback. */
  reason?: string
}

interface PdfColor {
  color: ReturnType<typeof rgb>
  alpha: number
}

interface LayerSurface {
  canvas: HTMLCanvasElement
  x: number
  y: number
}

/**
 * pdf-lib's BlendMode enum omits the four non-separable PDF blend modes, but
 * the PDF specification defines them and readers support them. The enum is a
 * plain object at runtime, so the missing names can be registered once.
 */
const PDF_EXTRA_BLEND_MODES = ['Hue', 'Saturation', 'Color', 'Luminosity'] as const
for (const mode of PDF_EXTRA_BLEND_MODES) {
  if (!(mode in PdfBlendMode)) {
    (PdfBlendMode as unknown as Record<string, string>)[mode] = mode
  }
}

/** PDF blend mode names, including the non-separable modes pdf-lib omits. */
export type PdfBlendModeName =
  | PdfBlendMode
  | 'Hue' | 'Saturation' | 'Color' | 'Luminosity'

const PDF_BLEND_MODES: Record<BlendMode, PdfBlendModeName | null> = {
  normal: PdfBlendMode.Normal,
  multiply: PdfBlendMode.Multiply,
  screen: PdfBlendMode.Screen,
  overlay: PdfBlendMode.Overlay,
  darken: PdfBlendMode.Darken,
  lighten: PdfBlendMode.Lighten,
  'color-dodge': PdfBlendMode.ColorDodge,
  'color-burn': PdfBlendMode.ColorBurn,
  // PDF has no plus-lighter equivalent of CSS linear-dodge.
  'linear-dodge': null,
  'hard-light': PdfBlendMode.HardLight,
  'soft-light': PdfBlendMode.SoftLight,
  difference: PdfBlendMode.Difference,
  exclusion: PdfBlendMode.Exclusion,
  hue: 'Hue',
  saturation: 'Saturation',
  color: 'Color',
  luminosity: 'Luminosity',
  'linear-burn': null,
  'lighter-color': null,
  'vivid-light': null,
  'linear-light': null,
  'pin-light': null,
  'hard-mix': null,
  'subtract': null,
  'divide': null,
}

/** Map an editor blend mode to a PDF blend mode, or null when PDF cannot express it. */
export function pdfBlendModeFor(mode: BlendMode): PdfBlendModeName | null {
  return PDF_BLEND_MODES[mode] ?? null
}

/**
 * pdf-lib types its drawing options with its own blend-mode enum. The extra
 * PDF modes are registered on that enum above, so this cast only satisfies
 * the compiler.
 */
function pdfLibBlendMode(mode: PdfBlendModeName | undefined): PdfBlendMode | undefined {
  return mode as PdfBlendMode | undefined
}

/** True when a shape layer can be emitted as a native PDF path without losing effects. */
export function isVectorShapeLayer(layer: Layer): layer is Layer & { shape: ShapeSpec } {
  if (layer.kind !== 'shape' || !layer.shape) return false
  const spec = layer.shape
  // PDF has no equivalent for the editor's gradient-mesh fill. Keep this
  // layer out of the native vector path so its prepared raster preview is
  // embedded instead of silently substituting the shape's flat fill.
  if (spec.gradientMesh) return false
  if (spec.shape === 'line') {
    // Lines are painted with one stroke operation, so layer opacity and blend
    // apply exactly as they do on the canvas.
    if (!spec.stroke && !spec.fill) return false
    if ((spec.strokeOpacity ?? 100) <= 0) return false
    const color = parsePdfColor(spec.stroke || spec.fill || '#ffffff')
    if (!color || color.alpha <= 0) return false
    // Arrowheads are a second paint operation; like fill+stroke below, only
    // keep them vector when the layer composites once.
    if ((spec.arrowStart || spec.arrowEnd) &&
        ((layer.opacity ?? 100) < 100 || layer.blendMode !== 'normal')) return false
    return true
  }
  const fillRequested = !!spec.fill && !isNoColor(spec.fill) && (spec.fillOpacity ?? 100) > 0
  const strokeRequested = !!spec.stroke && !isNoColor(spec.stroke) &&
    (spec.strokeWidth ?? 0) > 0 && (spec.strokeOpacity ?? 100) > 0
  if (!fillRequested && !strokeRequested) return false
  const fill = fillRequested ? parsePdfColor(spec.fill!) : null
  const stroke = strokeRequested ? parsePdfColor(spec.stroke!) : null
  // PDF cannot represent CSS named/HSL colors here. Rasterize instead of
  // silently substituting black.
  if ((fillRequested && !fill) || (strokeRequested && !stroke)) return false
  const paintsFill = !!fill && fill.alpha > 0
  const paintsStroke = !!stroke && stroke.alpha > 0
  if (!paintsFill && !paintsStroke) return false
  // PDF only has centered strokes. Inside/outside alignment needs the editor's
  // clipping/punch-out pass, so that single layer is rasterized instead.
  if (paintsStroke && (spec.strokeAlign === 'inside' || spec.strokeAlign === 'outside')) return false
  if (layer.maskEnabled && layer.mask) return false
  if (layer.vectorMask && layer.vectorMask.enabled !== false) return false
  if (layer.fx) return false
  if (layer.smartFilters?.length) return false
  // A fill and a stroke are two paint operations. The canvas renderer applies
  // layer opacity/blend to their combined result, while PDF applies it to each
  // operation. Rasterize that one layer when the difference could show.
  if (paintsFill && paintsStroke && ((layer.opacity ?? 100) < 100 || layer.blendMode !== 'normal')) {
    return false
  }
  return true
}

/**
 * True when a text layer can be emitted as real PDF text without losing
 * browser-only layout. Vertical text, warped text, small caps, font-stretch and
 * decoration-only layouts alter glyph placement in ways this writer does not
 * reproduce, so those layers stay raster. Glyph coverage is checked separately
 * once the embedded face is loaded.
 */
export function isStructuredTextLayer(layer: Layer): layer is Layer & { text: TextSpec } {
  if (layer.kind !== 'text' || !layer.text) return false
  const spec = layer.text
  // An imported choice field can legitimately have no selected value, and an
  // imported text field may be intentionally blank. Their text layers still
  // represent live widgets, so they are not empty content.
  if ((!spec.content && !pdfChoiceFieldSource(layer) &&
      !pdfTextFieldSource(layer).recovered) ||
      !Number.isFinite(spec.fontSize) || spec.fontSize <= 0) return false
  if (spec.direction === 'vertical') return false
  if (spec.warpStyle && spec.warpStyle !== 'none') return false
  if (Math.abs(Number(spec.warpBend) || 0) > 0.001) return false
  if (Math.abs(Number(spec.warpHorizontal) || 0) > 0.001) return false
  if (Math.abs(Number(spec.warpVertical) || 0) > 0.001) return false
  if (spec.smallCaps) return false
  if ((spec.fontStretch ?? 'normal') !== 'normal') return false
  // The bundled faces only have regular and bold weights; other numeric
  // weights would silently snap to one of them and change the layout.
  const weight = Math.round(Number(spec.fontWeight) || (spec.bold ? 700 : 400))
  if (weight !== 400 && weight !== 700) return false
  // pdf-lib shapes text with fontkit's default kerning/ligatures. Canvas can
  // disable them per layer, which the PDF writer cannot mirror.
  if (spec.kerning === false || spec.ligatures === false) return false
  if (layer.maskEnabled && layer.mask) return false
  if (layer.vectorMask && layer.vectorMask.enabled !== false) return false
  if (layer.fx) return false
  if (layer.smartFilters?.length) return false
  // Unsupported CSS color syntax must rasterize rather than render black.
  const color = parsePdfColor(spec.color)
  if (!color) return false
  // The canvas flattens decorations and glyphs inside the layer before layer
  // opacity/blend is applied. Separate PDF paint operations would composite
  // twice where a strike-through crosses a glyph.
  if ((spec.underline || spec.strikethrough) &&
      (color.alpha < 1 || (layer.opacity ?? 100) < 100 ||
       (layer.blendMode ?? 'normal') !== 'normal')) return false
  return true
}

/** Normalize editor whitespace for a PDF text run. */
function pdfTextContent(spec: TextSpec): string {
  return (spec.content || '').replace(/\r\n?/g, '\n').replace(/\t/g, ' ')
}

function pdfTextWidth(
  font: PDFFont,
  text: string,
  fontSize: number,
  tracking: number,
  wordSpacing: number,
): number {
  let spaces = 0
  for (const ch of text) if (/\s/.test(ch)) spaces++
  return font.widthOfTextAtSize(text, fontSize) +
    Math.max(0, text.length - 1) * tracking +
    spaces * wordSpacing
}

/** Mirror `wrapTextRows` from the canvas renderer using PDF font metrics. */
function wrapPdfTextRows(font: PDFFont, spec: TextSpec, content: string): string[] {
  const raw = content.split('\n')
  const width = spec.boxWidth
  if (!width || width <= 1) return raw
  const tracking = Number(spec.tracking) || 0
  const wordSpacing = Number(spec.wordSpacing) || 0
  const measure = (text: string) => pdfTextWidth(font, text, spec.fontSize, tracking, wordSpacing)
  const out: string[] = []
  const pushLongWord = (word: string) => {
    let part = ''
    for (const ch of word) {
      const next = part + ch
      if (part && measure(next) > width) {
        out.push(part)
        part = ch
      } else part = next
    }
    if (part) out.push(part)
  }

  for (const paragraph of raw) {
    if (!paragraph) { out.push(''); continue }
    const words = paragraph.trim().split(/\s+/)
    let line = ''
    for (const word of words) {
      const candidate = line ? line + ' ' + word : word
      if (measure(candidate) <= width) {
        line = candidate
        continue
      }
      if (line) out.push(line)
      if (measure(word) > width) {
        pushLongWord(word)
        line = ''
      } else line = word
    }
    if (line) out.push(line)
  }
  return out.length ? out : ['']
}

function pdfTextColor(spec: TextSpec): PdfColor | null {
  return parsePdfColor(spec.color)
}

/**
 * True when an eligible text layer can become a fillable field. Fields are
 * regenerated from `/DA` after a viewer edits them, which cannot carry
 * per-layer opacity, blend modes or decorations, so those stay static text.
 */
function canBecomeFormField(layer: Layer & { text: TextSpec }): boolean {
  const spec = layer.text
  if (spec.underline || spec.strikethrough) return false
  if ((layer.opacity ?? 100) < 100) return false
  if ((layer.blendMode ?? 'normal') !== 'normal') return false
  const fill = parsePdfColor(spec.color)
  return !!fill && fill.alpha >= 1
}

interface StructuredTextLayout {
  spec: TextSpec
  content: string
  font: PDFFont
  fill: PdfColor
  lines: string[]
  widths: number[]
  fontSize: number
  sizePdf: number
  tracking: number
  wordSpacing: number
  baselineShift: number
  lineHeight: number
  areaWidth: number
  alignX: (lineWidth: number) => number
}

async function layoutStructuredText(
  layer: Layer & { text: TextSpec },
  provider: PdfFontProvider,
  pointsPerPixel: number,
  asField: boolean,
): Promise<StructuredTextLayout | null> {
  const spec = layer.text
  const content = pdfTextContent(spec)
  // An imported choice field may have no selection, and an imported text
  // field may be intentionally blank. Both still need a live widget, so allow
  // an empty layout for recovered form layers.
  if (!content && !(asField &&
      (pdfChoiceFieldSource(layer) || pdfTextFieldSource(layer).recovered))) return null
  const weight = Math.max(100, Math.min(900,
    Math.round(Number(spec.fontWeight) || (spec.bold ? 700 : 400))))
  const role = pdfFontRoleFor(spec.fontFamily)
  const style = pdfFontStyleFor(spec.bold || weight >= 600, spec.italic)
  // Fillable fields are meant to be edited, so embed the whole face rather
  // than a subset. A subset would miss glyphs typed after export.
  const font = await provider.get(role, style, !asField)
  if (!pdfFontCanEncode(font, content)) return null
  const fill = pdfTextColor(spec)
  if (!fill) return null
  const fontSize = spec.fontSize
  const tracking = Number(spec.tracking) || 0
  const wordSpacing = Number(spec.wordSpacing) || 0
  const baselineShift = Number(spec.baselineShift) || 0
  const lineHeight = fontSize * (spec.lineHeight || 1.2)
  const lines = wrapPdfTextRows(font, spec, content)
  const widths = lines.map(line => pdfTextWidth(font, line, fontSize, tracking, wordSpacing))
  const maxWidth = Math.max(...widths, 1)
  const areaWidth = Math.max(1, spec.boxWidth ?? maxWidth)
  const sizePdf = fontSize * pointsPerPixel
  const alignX = (lineWidth: number) => {
    if (spec.align === 'center') return spec.x + (areaWidth - lineWidth) / 2
    if (spec.align === 'right') return spec.x + (areaWidth - lineWidth)
    return spec.x
  }
  return {
    spec, content, font, fill, lines, widths, fontSize, sizePdf,
    tracking, wordSpacing, baselineShift, lineHeight, areaWidth, alignX,
  }
}

/** Page-space origin and baseline of one laid-out line, in PDF points. */
function textLinePosition(
  layout: StructuredTextLayout,
  lineIndex: number,
  pageHeight: number,
  pointsPerPixel: number,
): { x: number; y: number } {
  const baseline = layout.spec.y + layout.fontSize * 0.85 +
    lineIndex * layout.lineHeight - layout.baselineShift
  return {
    x: layout.alignX(layout.widths[lineIndex]) * pointsPerPixel,
    y: pageHeight - baseline * pointsPerPixel,
  }
}

/** True when the export keeps the imported page image, so its text is only pixels. */
function pdfKeepsPageImage(layers: readonly Layer[]): boolean {
  return layers.some(layer => layer.visible && (layer.opacity ?? 100) > 0 &&
    layer.pdfSource?.sourceFormat === 'pdf' && layer.pdfSource?.visualReference === true)
}

/**
 * True when the layer is an annotation recovered from an imported PDF.
 *
 * The recovered annotations are hidden behind the page image of the import.
 * A page that is written from the original content of the source has no page
 * image, so its annotations are written as real annotations again.
 */
function isRecoveredPdfAnnotation(layer: Layer): boolean {
  const kind = layer.pdfSource?.editableObject
  return kind === 'link' || kind === 'annotationMarkup' || kind === 'annotationNote' ||
    kind === 'annotationStamp' || kind === 'annotationFileAttachment' ||
    kind === 'annotationFreeText' || kind === 'annotationInk' || kind === 'annotationShape'
}

/** True when the layer stands for recovered text, vector or image content. */
function isRecoveredPdfContent(layer: Layer): boolean {
  return pdfRecoveredSourceObjectKind(layer.pdfSource) !== null
}

/**
 * True when a recovered PDF annotation can paint a mark into the page raster.
 *
 * A link is a transparent hit area. Removing its rectangle from the visual
 * reference would erase the artwork beneath it instead of removing a visible
 * mark, so links are excluded from pixel redaction even though their
 * structure is still handled by the exporter.
 */
function isPaintedRecoveredPdfAnnotation(layer: Layer): boolean {
  return layer.pdfSource?.editableObject !== 'link' && isRecoveredPdfAnnotation(layer)
}

/**
 * True when the layer is a form control recovered from an imported PDF.
 *
 * The appearance of a form control lives in its widget annotation and not in
 * the content of the page, so a page with a control needs real fields in the
 * export before its content can be written.
 */
function isRecoveredPdfForm(layer: Layer): boolean {
  const kind = layer.pdfSource?.editableObject
  return kind === 'formText' || kind === 'formChoice' || kind === 'formSignature' ||
    kind === 'formCheckbox' || kind === 'formRadio' || kind === 'formPushButton'
}

/**
 * True when a layer stands for a signature widget of an imported form.
 *
 * A signature widget is a control of its own, so it is not a text field and
 * not a choice field.
 */
function isRecoveredPdfSignature(layer: Layer): boolean {
  return layer.pdfSource?.editableObject === 'formSignature'
}

/** The stable identity and ordinal of a recovered source annotation. */
function pdfSourceAnnotationIdentity(
  source: { sourceAnnotationId?: unknown; sourceAnnotationOrdinal?: unknown },
): {
  sourceId?: string
  ordinal?: number
  identityState: 'exact' | 'legacy-geometry' | 'missing' | 'malformed'
} {
  const record = { sourceFormat: 'pdf', ...source } as Record<string, unknown>
  const identityState = pdfSourceAnnotationIdentityState(record)
  const normalizedSourceId = normalizePdfAnnotationId(source.sourceAnnotationId)
  const sourceId = isCanonicalPdfAnnotationId(normalizedSourceId)
    ? normalizedSourceId
    : undefined
  const ordinal = source.sourceAnnotationOrdinal
  const validOrdinal = Number.isSafeInteger(ordinal) && (ordinal as number) >= 0
  if (identityState === 'malformed') {
    throw new Error('PDF export cannot use malformed live annotation identity evidence')
  }
  return {
    ...(sourceId ? { sourceId } : {}),
    ...(validOrdinal ? { ordinal: ordinal as number } : {}),
    identityState,
  }
}

/**
 * The annotations of the source document that the import recovered.
 *
 * The subtype and the rectangle of the source document are kept in the layer
 * metadata, so every recovered layer can be matched with the annotation of
 * the retained bytes that it stands for.
 */
function recoveredSourceAnnotations(layers: readonly Layer[]): RecoveredPdfAnnotation[] {
  const recovered: RecoveredPdfAnnotation[] = []
  for (const layer of layers) {
    const info = layer.pdfSource
    if (!info || info.sourceFormat !== 'pdf') continue
    const form = isRecoveredPdfForm(layer)
    if (!form && !isRecoveredPdfAnnotation(layer)) continue
    const rawRect = info.sourcePdfRect
    const validRect = Array.isArray(rawRect) && rawRect.length === 4 &&
      rawRect.every(value => typeof value === 'number' && Number.isFinite(value)) &&
      rawRect[2] > rawRect[0] && rawRect[3] > rawRect[1]
    const identity = pdfSourceAnnotationIdentity(info)
    const identityState = identity.identityState === 'malformed' ||
      (identity.sourceId && !isCanonicalPdfAnnotationId(identity.sourceId))
      ? 'malformed'
      : identity.identityState === 'exact'
        ? 'exact'
        : identity.identityState === 'legacy-geometry' && validRect
          ? 'legacy-geometry'
          : identity.identityState === 'missing' ? 'missing' : 'malformed'
    const subtype = typeof info.sourceAnnotationSubtype === 'string'
      ? info.sourceAnnotationSubtype
      : form ? 'Widget' : ''
    if (form !== (subtype === 'Widget')) {
      throw new Error('PDF export cannot use contradictory live annotation form status')
    }
    recovered.push({
      form,
      subtype,
      rect: validRect ? (rawRect as number[]).slice() : [],
      ...(identity.sourceId ? { sourceId: identity.sourceId } : {}),
      ...(identity.ordinal !== undefined ? { ordinal: identity.ordinal } : {}),
      ...(form && typeof info.sourceFieldName === 'string' && info.sourceFieldName
        ? { fieldName: info.sourceFieldName }
        : {}),
      identityState,
    })
  }
  return recovered
}

/** How a deletion tombstone relates to the destination PDF source. */
type PdfTombstoneOwnership = 'owned' | 'foreign' | 'ambiguous' | 'malformed'

/** Resolve the ownership of a deletion tombstone without guessing. */
function pdfHandledAnnotationOwnership(
  annotation: PdfHandledAnnotation,
  doc: PsDocument,
): PdfTombstoneOwnership {
  const containerState = pdfSourceContainerState({ sourceFormat: 'pdf', ...annotation })
  if (containerState === 'malformed') return 'malformed'
  const annotationId = normalizePdfSourceId(annotation.sourcePdfId)
  const ownership = pdfExportOwnership(doc)
  // A tombstone without ownership metadata cannot be proven to belong to the
  // retained source. Treat it as ambiguous instead of letting copied legacy
  // state hide an object of an unrelated PDF.
  if (!ownership.known) return 'ambiguous'
  if (ownership.sourcePdfId) {
    // A tombstone without the destination identity may have arrived from a
    // copied legacy layer. It cannot safely hide an object from this source.
    if (!annotationId) return 'ambiguous'
    return annotationId === ownership.sourcePdfId ? 'owned' : 'foreign'
  }
  // Legacy documents may know their imported pages without a container id.
  // Neither an identity-less record nor an unrelated identity can be proven
  // to belong to that source, so the export must fail closed.
  return 'ambiguous'
}

/** Validate the identity evidence of an ordinary annotation tombstone. */
function pdfTombstoneIdentityState(
  annotation: PdfHandledAnnotation,
): 'exact' | 'legacy-geometry' | 'missing' | 'malformed' {
  const hasSourceId = Object.prototype.hasOwnProperty.call(annotation, 'sourceAnnotationId')
  const normalizedSourceId = normalizePdfAnnotationId(annotation.sourceAnnotationId)
  const malformedSourceId = hasSourceId &&
    (!normalizedSourceId || !isCanonicalPdfAnnotationId(normalizedSourceId))
  const hasOrdinal = Object.prototype.hasOwnProperty.call(annotation, 'sourceAnnotationOrdinal')
  const validOrdinal = Number.isSafeInteger(annotation.sourceAnnotationOrdinal) &&
    (annotation.sourceAnnotationOrdinal as number) >= 0
  const malformedOrdinal = hasOrdinal && !validOrdinal
  const validRect = Array.isArray(annotation.rect) && annotation.rect.length === 4 &&
    annotation.rect.every(value => typeof value === 'number' && Number.isFinite(value)) &&
    annotation.rect[2] > annotation.rect[0] && annotation.rect[3] > annotation.rect[1]
  const parsed = annotation.sourceIdentityState
  const malformedState = parsed !== undefined &&
    parsed !== 'exact' && parsed !== 'legacy-geometry' &&
    parsed !== 'missing' && parsed !== 'malformed'
  const malformedFormStatus = (annotation.form && annotation.subtype !== 'Widget') ||
    (!annotation.form && annotation.subtype === 'Widget')
  const derived: 'exact' | 'legacy-geometry' | 'missing' | 'malformed' =
    malformedSourceId || malformedOrdinal || malformedFormStatus
    ? 'malformed'
    : isCanonicalPdfAnnotationId(normalizedSourceId) || validOrdinal
      ? 'exact'
      : validRect ? 'legacy-geometry' : 'missing'
  if (malformedState || (parsed !== undefined && parsed !== derived)) return 'malformed'
  return derived
}

/** Validate every durable deletion record before any source page is written. */
function validatePdfHandledAnnotations(doc: PsDocument): void {
  const ownership = pdfExportOwnership(doc)
  for (const annotation of doc.pdfHandledAnnotations ?? []) {
    const relation = pdfHandledAnnotationOwnership(annotation, doc)
    if (relation === 'foreign') continue
    if (relation === 'ambiguous') {
      throw new Error(
        `PDF export cannot prove that a deletion tombstone on source page ${annotation.pageNumber} belongs to this document`,
      )
    }
    if (relation === 'malformed') {
      throw new Error(
        `PDF export cannot use a malformed deletion tombstone on source page ${annotation.pageNumber}`,
      )
    }
    if (annotation.documentWide) {
      throw new Error(
        'PDF export cannot use a document-wide deletion tombstone with unresolved source provenance',
      )
    }
    if (ownership.known && !ownership.importedPages.has(annotation.pageNumber - 1)) {
      throw new Error(
        `PDF export cannot use a deletion tombstone for unimported source page ${annotation.pageNumber}`,
      )
    }

    if (annotation.sourceObjectKind) {
      const validContentKind = annotation.sourceObjectKind === 'text' ||
        annotation.sourceObjectKind === 'vector' || annotation.sourceObjectKind === 'image'
      const parsedObjectKey = pdfCanonicalSourceObjectKey(annotation.sourceObjectKey)
      if (!validContentKind || annotation.sourceIdentityState !== 'exact' ||
          !parsedObjectKey || parsedObjectKey.pageNumber !== annotation.pageNumber ||
          parsedObjectKey.kind !== annotation.sourceObjectKind) {
        throw new Error(
          `PDF export cannot use recovered content with an unresolved identity on source page ${annotation.pageNumber}`,
        )
      }
      continue
    }

    if (pdfLooksLikePdfContentSourceObjectKey(annotation.sourceObjectKey)) {
      throw new Error(
        `PDF export cannot use recovered content without an identity discriminator on source page ${annotation.pageNumber}`,
      )
    }
    const identityState = pdfTombstoneIdentityState(annotation)
    if (identityState === 'exact' && isCanonicalPdfAnnotationId(annotation.sourceAnnotationId) &&
        (!doc.pdfSource?.bytes || doc.pdfSource.bytes.byteLength < 8)) {
      throw new Error(
        `PDF export cannot verify the exact annotation identity on source page ${annotation.pageNumber}`,
      )
    }
    if (identityState === 'missing' || identityState === 'malformed') {
      throw new Error(
        `PDF export cannot use an unresolved deletion tombstone on source page ${annotation.pageNumber}`,
      )
    }
  }
}

/** The persisted tombstones of one imported source page. */
function handledPdfTombstones(
  doc: PsDocument,
  pageNumber: number,
): PdfHandledAnnotation[] {
  const ownership = pdfExportOwnership(doc)
  if (ownership.known && !ownership.importedPages.has(pageNumber - 1)) return []
  const handled: PdfHandledAnnotation[] = []
  for (const annotation of doc.pdfHandledAnnotations ?? []) {
    if (annotation.pageNumber !== pageNumber) continue
    const relation = pdfHandledAnnotationOwnership(annotation, doc)
    if (relation === 'foreign') continue
    if (relation === 'ambiguous') {
      throw new Error(
        `PDF export cannot prove that a deletion tombstone on source page ${pageNumber} belongs to this document`,
      )
    }
    if (relation === 'malformed') {
      throw new Error(
        `PDF export cannot use a malformed deletion tombstone on source page ${pageNumber}`,
      )
    }
    if (annotation.sourceObjectKind) {
      const validContentKind = annotation.sourceObjectKind === 'text' ||
        annotation.sourceObjectKind === 'vector' || annotation.sourceObjectKind === 'image'
      const parsedObjectKey = pdfCanonicalSourceObjectKey(annotation.sourceObjectKey)
      if (validContentKind && annotation.sourceIdentityState === 'exact' &&
          parsedObjectKey && parsedObjectKey.pageNumber === annotation.pageNumber &&
          parsedObjectKey.kind === annotation.sourceObjectKind) {
        handled.push(annotation)
        continue
      }
      throw new Error(
        `PDF export cannot use recovered content with an unresolved identity on source page ${pageNumber}`,
      )
    }
    // A content-shaped stable key without its explicit discriminator cannot be
    // downgraded to an ordinary annotation. Doing so could resolve an
    // unrelated source annotation by geometry and let the deleted page
    // content return.
    if (pdfLooksLikePdfContentSourceObjectKey(annotation.sourceObjectKey)) {
      throw new Error(
        `PDF export cannot use recovered content without an identity discriminator on source page ${pageNumber}`,
      )
    }
    const identityState = pdfTombstoneIdentityState(annotation)
    if (identityState === 'exact' && isCanonicalPdfAnnotationId(annotation.sourceAnnotationId) &&
        (!doc.pdfSource?.bytes || doc.pdfSource.bytes.byteLength < 8)) {
      throw new Error(
        `PDF export cannot verify the exact annotation identity on source page ${annotation.pageNumber}`,
      )
    }
    if (identityState === 'missing' || identityState === 'malformed') {
      throw new Error(
        `PDF export cannot use an unresolved deletion tombstone on source page ${pageNumber}`,
      )
    }
    handled.push(annotation)
  }
  return handled
}

/** The persisted tombstones in the shape the source index understands. */
function pdfHandledSourceAnnotations(
  doc: PsDocument,
  pageNumber: number,
): RecoveredPdfAnnotation[] {
  const handled: RecoveredPdfAnnotation[] = []
  for (const annotation of handledPdfTombstones(doc, pageNumber)) {
    // Recovered page content has no annotation identity in the source index.
    // Its tombstone blocks whole-page content reuse and redacts its pixels.
    if (annotation.sourceObjectKind) continue
    const hasValidRect = Array.isArray(annotation.rect) && annotation.rect.length === 4 &&
      annotation.rect.every(value => typeof value === 'number' && Number.isFinite(value)) &&
      annotation.rect[2] > annotation.rect[0] && annotation.rect[3] > annotation.rect[1]
    const identity = pdfSourceAnnotationIdentity(annotation)
    const identityState = annotation.sourceIdentityState ??
      (identity.sourceId || identity.ordinal !== undefined
        ? 'exact'
        : hasValidRect ? 'legacy-geometry' : 'missing')
    handled.push({
      form: annotation.form,
      subtype: annotation.form ? 'Widget' : annotation.subtype,
      rect: Array.isArray(annotation.rect) ? annotation.rect.slice() : [],
      ...identity,
      tombstone: true,
      identityState,
    })
  }
  return handled
}

/** The rectangle of a recovered object in rendered-page pixels. */
function pdfLayerCanvasRect(layer: Layer): number[] | null {
  return resolvePdfLayerCanvasRect(layer)
}

/** A human-readable kind for a recovered PDF object in export errors. */
function recoveredPdfObjectLabel(layer: Layer): string {
  const contentKind = pdfRecoveredSourceObjectKind(layer.pdfSource)
  if (contentKind) return contentKind
  if (isRecoveredPdfForm(layer)) return 'form control'
  if (isRecoveredPdfAnnotation(layer)) return 'annotation'
  return 'object'
}

/**
 * Require the original rendered-page bounds of a recovered object.
 *
 * Recovered content may be moved in the editor, but its baked appearance stays
 * at the bounds captured by the import. Without those bounds the exporter
 * cannot remove the object from the visual reference without risking damage
 * to unrelated artwork, so it must fail closed.
 */
function requirePdfRecoveredCanvasRect(
  layer: Layer,
  pageNumber: number,
  action: 'hide' | 'exclude' | 'delete',
  pageWidth?: number,
  pageHeight?: number,
): number[] {
  const rect = pdfLayerCanvasRect(layer)
  if (!rect) {
    throw new Error(
      `PDF export cannot safely ${action} recovered ${recoveredPdfObjectLabel(layer)} ` +
      `from source page ${pageNumber}: missing original rendered-page bounds`,
    )
  }
  if (pageWidth !== undefined && pageHeight !== undefined) {
    const epsilon = 0.001
    if (!(pageWidth > 0 && pageHeight > 0) ||
        rect[0] < -epsilon || rect[1] < -epsilon ||
        rect[0] + rect[2] > pageWidth + epsilon ||
        rect[1] + rect[3] > pageHeight + epsilon) {
      throw new Error(
        `PDF export cannot safely ${action} recovered ${recoveredPdfObjectLabel(layer)} ` +
        `from source page ${pageNumber}: original rendered-page bounds are outside the page`,
      )
    }
  }
  return rect
}

/**
 * Redact baked annotation appearances from a visual-reference layer.
 *
 * PDF.js renders annotations into the page raster. A recovered object that is
 * explicitly hidden, excluded by the active artboard or deleted therefore has
 * to be removed from that raster as well, or it returns visually in the
 * export. The live canvas is never changed.
 */
function redactPdfVisualReference(layer: Layer, rects: readonly number[][]): Layer {
  if (layer.pdfSource?.sourceFormat !== 'pdf' ||
      layer.pdfSource.visualReference !== true || !rects.length) return layer
  if (!layer.canvas || typeof layer.canvas.getContext !== 'function') {
    throw new Error('PDF export cannot redact recovered content without a visual-reference canvas')
  }
  const canvas = cloneCanvas(layer.canvas)
  const context = ctx2d(canvas)
  context.save()
  context.globalCompositeOperation = 'destination-out'
  context.fillStyle = '#000000'
  for (const rect of rects) {
    const valid = pdfPositiveCanvasRect(rect)
    if (!valid) {
      throw new Error('PDF export cannot redact recovered content with invalid rendered-page bounds')
    }
    const [x, y, width, height] = valid
    const epsilon = 0.001
    if (x < -epsilon || y < -epsilon ||
        x + width > canvas.width + epsilon ||
        y + height > canvas.height + epsilon) {
      throw new Error('PDF export cannot redact recovered content outside the visual-reference canvas')
    }
    const left = Math.max(0, Math.floor(x))
    const top = Math.max(0, Math.floor(y))
    const right = Math.min(canvas.width, Math.ceil(x + width))
    const bottom = Math.min(canvas.height, Math.ceil(y + height))
    if (!(right > left && bottom > top)) {
      throw new Error('PDF export cannot redact recovered content from the visual-reference canvas')
    }
    context.fillRect(left, top, right - left, bottom - top)
  }
  context.restore()
  // A fresh version prevents prepareLayer() from reusing the unredacted cache
  // of the live layer.
  return {
    ...layer,
    canvas,
    _v: (layer._v ?? 0) + 1,
    _mv: (layer._mv ?? 0) + 1,
  }
}

/**
 * True when the page may be written from the original content of the source.
 *
 * The original content is only used when the import left the page alone: the
 * page image is visible and unchanged, every recovered text and vector layer
 * is still hidden by the import, and every annotation of the page was
 * recovered or can keep its look through its own appearance. The recovered
 * annotations and controls are written again as real objects, so they do not
 * need the page image. Otherwise the page image stays the page, because it is
 * the only complete picture of the source.
 */
function canWriteSourcePage(
  group: PdfPageGroup,
  source: PdfSourceIndex | null,
  recovered: readonly RecoveredPdfAnnotation[],
): boolean {
  if (!source || group.pageNumber < 1) return false
  // A pixel edit in the rendered page image cannot be represented by the
  // original page-content stream. Reusing that stream would silently discard
  // the edit, so the edited raster is exported instead.
  if (group.visualReferenceModified) return false
  // Deleted recovered text, vectors or images cannot be removed from the
  // original page-content stream. The exporter writes the redacted visual
  // reference instead, so the deleted object cannot return.
  if (group.handledSourceContent) return false
  // Original page content cannot be selectively removed. If the active view
  // omitted any source-owned layer, writing the source content would bring
  // that omitted structure back into the export.
  if (group.omittedSourceLayers.length) return false
  let image: Layer | null = null
  for (const layer of group.layers) {
    const info = layer.pdfSource
    if (!info || info.sourceFormat !== 'pdf') continue
    if (info.visualReference === true) {
      image = layer
      continue
    }
    // An explicit user hide clears the import marker. The original content
    // cannot selectively remove that object, so the page must not reuse it.
    // Check this before the recovered-object cases below, otherwise an
    // explicitly hidden annotation or form control would be restored.
    if (!layer.visible && info.defaultHidden !== true) return false
    if (isRecoveredPdfAnnotation(layer)) {
      // A recovered annotation is written as a real annotation, so the page
      // keeps its original content: the annotation is drawn once, as the
      // annotation of the export, and not twice.
      continue
    }
    if (isRecoveredPdfForm(layer)) {
      // A recovered control is written as a field or as the appearance of the
      // imported widget, so the page keeps its original content as well.
      continue
    }
    // A revealed layer means the user changed the page.
    if (layer.visible) return false
  }
  if (!image) return false
  // The import hides the page image of every page but the first one; the
  // export writes it anyway, so the page keeps its picture.
  const imageWritten = image.visible || image.pdfSource?.defaultHidden === true
  if (!imageWritten) return false
  if ((image.opacity ?? 100) !== 100 || image.blendMode !== 'normal') return false
  if (image.transform || image.offsetX || image.offsetY || image.clipped ||
      image.fx || (image.maskEnabled && image.mask) || image.vectorMask) return false
  // The appearance of a form field lives in its widget annotation, so every
  // widget of the page needs a recovered control: a widget without one would
  // lose its appearance with the page image.
  if (!source.coveredWidgets(group.pageNumber, recovered)) return false
  // An annotation that the import did not recover would be lost with the page
  // image. Its own appearance is drawn on the page instead, but only when that
  // appearance can be copied.
  return source.canPlaceAnnotations(group.pageNumber, recovered)
}

/**
 * Merge the form entries recovered from the original PDF bytes into the
 * imported layers. PDF.js does not expose the rich-text value (`/RV`), the
 * default style (`/DS`), the partial field name (`/TI`), the mapping name
 * (`/TM`), the quadding (`/Q`) of a choice field or the action (`/A`) of a
 * field, so they are read from the
 * retained source document and matched by the fully qualified field name. A
 * rich-text value also fills an empty recovered text widget, so the field keeps
 * its content even though its formatting cannot be reproduced.
 */
function applySourceFieldInfo(
  layers: readonly Layer[],
  fields: ReadonlyMap<string, PdfSourceFieldInfo>,
): Layer[] {
  if (!fields.size) return [...layers]
  return layers.map(layer => {
    const source = layer.pdfSource
    if (!source || source.sourceFormat !== 'pdf') return layer
    const name = typeof source.sourceFieldName === 'string' ? source.sourceFieldName : ''
    if (!name) return layer
    const info = fields.get(name)
    if (!info) return layer
    const pdfSource: Record<string, unknown> = { ...source }
    if (info.richText) pdfSource.sourceRichText = info.richText
    if (info.richTextXml) pdfSource.sourceRichTextXml = info.richTextXml
    if (info.defaultStyle) pdfSource.sourceDefaultStyle = info.defaultStyle
    if (info.partialName) pdfSource.sourcePartialName = info.partialName
    if (info.mappingName) pdfSource.sourceMappingName = info.mappingName
    if (info.quadding !== undefined) pdfSource.sourceQuadding = info.quadding
    if (info.actionScripts?.length) pdfSource.sourceActionScripts = info.actionScripts
    const text = layer.kind === 'text' && layer.text &&
      !(layer.text.content ?? '').trim() && info.richText
      ? { ...layer.text, content: info.richText }
      : layer.text
    return { ...layer, pdfSource, text }
  })
}

/** One PDF page worth of layers. */
interface PdfPageGroup {
  /** Source page number (1-based), or 0 for a document without PDF pages. */
  pageNumber: number
  layers: Layer[]
  /** Page size in document pixels. */
  width: number
  height: number
  /** PDF points per document pixel. */
  pointsPerPixel: number
  /**
   * Exported PDF points per source PDF point. The source page may declare a
   * `/UserUnit`, and the export scale multiplies the page, so a length kept in
   * source points (a widget border width) has to be scaled by this factor.
   */
  unitFactor: number
  /** True when the page carries recovered structure besides its page image. */
  hasStructure: boolean
  /** Source-owned layers omitted by the active artboard. */
  omittedSourceLayers: Layer[]
  /** Recovered annotations/forms omitted by the active artboard. */
  omittedRecovered: RecoveredPdfAnnotation[]
  /** True when deleted recovered page content blocks source-page reuse. */
  handledSourceContent?: boolean
  /** True when the live visual-reference raster no longer matches its import. */
  visualReferenceModified?: boolean
}

/** One exported PDF page: the page group and the layers it writes. */
interface PdfPageExport {
  group: PdfPageGroup
  layers: Layer[]
}

interface PdfExportOwnership {
  /** Identity of the PDF that owns the imported pages. */
  sourcePdfId?: string
  /** Zero-based indices of the pages imported from that PDF. */
  importedPages: Set<number>
  /** One-based pages whose annotation recovery was incomplete. */
  annotationOverflowPages: Set<number>
  /** True when the navigation of the source was not recovered completely. */
  navigationIncomplete: boolean
  /** True when the document carries PDF ownership information. */
  known: boolean
}

/** Resolve durable PDF ownership even when the original bytes are gone. */
function pdfExportOwnership(doc: PsDocument): PdfExportOwnership {
  const durable = doc.pdfSourceOwnership
  const live = doc.pdfSource
  if (!durable && !live) {
    return {
      importedPages: new Set(), annotationOverflowPages: new Set(),
      navigationIncomplete: false, known: false,
    }
  }

  const readContainer = (
    value: Record<string, unknown> | undefined,
    label: string,
  ): { sourcePdfId?: string; malformed: boolean } => {
    if (!value) return { malformed: false }
    const hasSourcePdfId = Object.prototype.hasOwnProperty.call(value, 'sourcePdfId')
    const sourcePdfId = normalizePdfSourceId(value.sourcePdfId)
    const declaredState = value.sourcePdfIdState
    const malformedState = declaredState !== undefined &&
      declaredState !== 'exact' && declaredState !== 'missing' && declaredState !== 'malformed'
    const contradictoryState = declaredState === 'exact' && !sourcePdfId ||
      declaredState === 'missing' && !!sourcePdfId
    const malformed = (hasSourcePdfId && !sourcePdfId) ||
      value.sourcePdfIdMalformed === true || malformedState ||
      contradictoryState || declaredState === 'malformed'
    if (malformed) {
      throw new Error(`PDF export cannot use malformed ${label} source-container identity`)
    }
    return { ...(sourcePdfId ? { sourcePdfId } : {}), malformed: false }
  }

  const readImportedPages = (
    value: Record<string, unknown> | undefined,
    label: string,
  ): Set<number> => {
    const pages = new Set<number>()
    if (!value) return pages
    const raw = value.importedPages
    if (!Array.isArray(raw) || value.importedPagesMalformed === true) {
      throw new Error(`PDF export cannot use malformed ${label} imported-page ownership`)
    }
    for (const page of raw) {
      if (!Number.isSafeInteger(page) || (page as number) < 0 || pages.has(page as number)) {
        throw new Error(`PDF export cannot use malformed ${label} imported-page ownership`)
      }
      pages.add(page as number)
    }
    return pages
  }

  const readOverflowPages = (
    value: Record<string, unknown> | undefined,
    label: string,
  ): Set<number> => {
    const pages = new Set<number>()
    if (!value) return pages
    const raw = value.annotationOverflowPages
    if (raw === undefined) return pages
    if (!Array.isArray(raw) || value.annotationOverflowPagesMalformed === true) {
      throw new Error(`PDF export cannot use malformed ${label} annotation-overflow ownership`)
    }
    for (const page of raw) {
      if (!Number.isSafeInteger(page) || (page as number) <= 0 || pages.has(page as number)) {
        throw new Error(`PDF export cannot use malformed ${label} annotation-overflow ownership`)
      }
      pages.add(page as number)
    }
    return pages
  }

  const readNavigation = (
    value: Record<string, unknown> | undefined,
    label: string,
  ): boolean => {
    if (!value) return false
    const marker = value.navigationIncomplete
    const hasMarker = Object.prototype.hasOwnProperty.call(value, 'navigationIncomplete') &&
      marker !== undefined
    if (hasMarker && marker !== true) {
      throw new Error(`PDF export cannot use malformed ${label} navigation ownership`)
    }
    if (value.navigationIncompleteMalformed === true) {
      throw new Error(`PDF export cannot use malformed ${label} navigation ownership`)
    }
    return marker === true
  }

  const durableRecord = durable as unknown as Record<string, unknown> | undefined
  const liveRecord = live as unknown as Record<string, unknown> | undefined
  const durableContainer = readContainer(durableRecord, 'durable')
  const liveContainer = readContainer(liveRecord, 'retained')
  const durablePages = readImportedPages(durableRecord, 'durable')
  const livePages = readImportedPages(liveRecord, 'retained')
  const durableOverflow = readOverflowPages(durableRecord, 'durable')
  const liveOverflow = readOverflowPages(liveRecord, 'retained')
  const durableNavigation = readNavigation(durableRecord, 'durable')
  const liveNavigation = readNavigation(liveRecord, 'retained')

  const sameSet = (left: ReadonlySet<number>, right: ReadonlySet<number>): boolean =>
    left.size === right.size && [...left].every(value => right.has(value))

  if (durable && live) {
    if (durableContainer.sourcePdfId !== liveContainer.sourcePdfId) {
      throw new Error('PDF export cannot reconcile durable and retained source-container identities')
    }
    if (!sameSet(durablePages, livePages)) {
      throw new Error('PDF export cannot reconcile durable and retained imported-page ownership')
    }
    if (!sameSet(durableOverflow, liveOverflow)) {
      throw new Error('PDF export cannot reconcile durable and retained annotation-overflow ownership')
    }
    if (durableNavigation !== liveNavigation) {
      throw new Error('PDF export cannot reconcile durable and retained navigation ownership')
    }
  }

  const ownership = durable ?? live!
  const container = durable ? durableContainer : liveContainer
  const importedPages = durable ? durablePages : livePages
  const annotationOverflowPages = durable ? durableOverflow : liveOverflow
  const navigationIncomplete = durable ? durableNavigation : liveNavigation
  return {
    ...(container.sourcePdfId ? { sourcePdfId: container.sourcePdfId } : {}),
    importedPages,
    annotationOverflowPages,
    navigationIncomplete,
    known: true,
  }
}

/**
 * True when a layer's PDF provenance belongs to the document's source.
 *
 * Legacy documents without identities keep their historical behavior. Once a
 * source identity exists, a layer from another PDF must never be matched
 * against the destination's page, annotation or form objects. The durable
 * ownership is used after a project reopen, when the source bytes are gone.
 */
function pdfLayerMatchesDocumentSource(layer: Layer, doc: PsDocument): boolean {
  const layerSource = layer.pdfSource
  if (!layerSource || layerSource.sourceFormat !== 'pdf') return true
  const ownership = pdfExportOwnership(doc)
  if (!ownership.known) return true

  const containerState = pdfSourceContainerState(layerSource)
  if (containerState === 'malformed') {
    throw new Error('PDF export cannot use malformed layer source-container provenance')
  }
  const layerId = normalizePdfSourceId(layerSource.sourcePdfId)
  const documentId = ownership.sourcePdfId
  if (documentId) {
    // A legacy layer without container evidence cannot be proven to belong to
    // this source. It is detached as ordinary artwork by the caller.
    return containerState === 'exact' && !!layerId && layerId === documentId
  }
  // Legacy documents may know their imported pages without a container id.
  // An identity-bearing layer is foreign in that case; an identity-less layer
  // retains the historical legacy behavior.
  return containerState !== 'exact'
}

/** True when a canonical one-based provenance page was imported. */
function pdfLayerPageIsImported(layer: Layer, doc: PsDocument): boolean {
  const pageState = pdfSourcePageState(layer.pdfSource)
  if (pageState === 'malformed') {
    throw new Error('PDF export cannot use malformed layer source-page provenance')
  }
  if (pageState !== 'exact') return false
  const pageNumber = pdfRecoveredSourcePageNumber(layer.pdfSource)
  if (pageNumber === null) return false
  const ownership = pdfExportOwnership(doc)
  if (!ownership.known) return true
  return ownership.importedPages.has(pageNumber - 1)
}

/**
 * Make foreign or unimported PDF provenance exporter-neutral for this export.
 *
 * The live layer keeps its detached provenance for the Pages tree and project
 * round trips. The exporter treats the copy as ordinary editable artwork so
 * destination PDF bytes, annotations and fields cannot be matched to it.
 * Malformed evidence is different from foreign evidence: it cannot prove that
 * the layer belongs to another container, so the export fails closed.
 */
function detachForeignPdfProvenance(layer: Layer, doc: PsDocument): Layer {
  if (!layer.pdfSource || layer.pdfSource.sourceFormat !== 'pdf') return layer
  const containerState = pdfSourceContainerState(layer.pdfSource)
  if (containerState === 'malformed') {
    throw new Error('PDF export cannot use malformed layer source-container provenance')
  }
  // Validate every export-critical part of the live record before deciding
  // that its container is foreign. A malformed page or annotation cannot prove
  // that the object belongs to another PDF, so it must never be detached.
  if (pdfSourcePageState(layer.pdfSource) === 'malformed') {
    throw new Error('PDF export cannot use malformed layer source-page provenance')
  }
  const contentKind = pdfRecoveredSourceObjectKind(layer.pdfSource)
  if (contentKind === 'malformed' ||
      (!contentKind && pdfLooksLikePdfContentSourceObjectKey(layer.pdfSource.sourceObjectKey))) {
    throw new Error('PDF export cannot use malformed recovered-content provenance')
  }
  if (isRecoveredPdfAnnotation(layer) || isRecoveredPdfForm(layer)) {
    const identityState = pdfSourceAnnotationIdentityState(layer.pdfSource)
    if (identityState === 'malformed') {
      throw new Error('PDF export cannot use malformed live annotation identity evidence')
    }
  }
  const ownership = pdfExportOwnership(doc)
  const documentId = ownership.sourcePdfId
  const layerId = normalizePdfSourceId(layer.pdfSource.sourcePdfId)

  // A valid foreign identity, or a legacy layer without identity beside a
  // container-bound document, is safely exporter-neutral. All malformed
  // evidence was rejected before this point.
  if (ownership.known && documentId && containerState === 'missing') {
    return { ...layer, pdfSource: undefined }
  }
  if (ownership.known && documentId && layerId !== undefined && layerId !== documentId) {
    return { ...layer, pdfSource: undefined }
  }
  if (ownership.known && !documentId && containerState === 'exact') {
    return { ...layer, pdfSource: undefined }
  }

  if (pdfLayerMatchesDocumentSource(layer, doc) && pdfLayerPageIsImported(layer, doc)) {
    return layer
  }
  return { ...layer, pdfSource: undefined }
}

/**
 * Group the document layers by the imported PDF page they belong to.
 *
 * An imported PDF keeps every page in one document: each page contributes a
 * rendered reference image plus the text, vectors, images and annotations that
 * were recovered from it. A PDF export writes one page per imported page, so
 * the layers are grouped by their source page and every group keeps its own
 * page size and raster scale. Layers the user created in the editor are not
 * tied to a source page and join the page they were drawn on.
 */
function groupPdfPages(
  layers: readonly Layer[],
  doc: PsDocument,
  scale: number,
  fallbackPointsPerPixel: number,
  preferStructure: boolean,
): PdfPageGroup[] {
  const partition = partitionLayersByPdfSourcePage(layers, {
    resolvePageNumber: layer => pdfSourcePageNumberForExport(layer.pdfSource),
  })
  if (!partition.sourcePages.length) {
    return [{
      pageNumber: 0,
      layers: [...layers],
      width: doc.width,
      height: doc.height,
      pointsPerPixel: fallbackPointsPerPixel,
      unitFactor: 1,
      hasStructure: false,
      omittedSourceLayers: [],
      omittedRecovered: [],
    }]
  }
  const groups: PdfPageGroup[] = partition.sourcePages
    .map(({ pageNumber, layers: groupLayers }) => {
      const image = groupLayers.find(layer => layer.pdfSource?.visualReference === true)
      const rasterScale = Number(image?.pdfSource?.rasterScale)
      const userUnit = Number(image?.pdfSource?.sourceUserUnit)
      return {
        pageNumber,
        layers: groupLayers,
        width: image?.canvas?.width || doc.width,
        height: image?.canvas?.height || doc.height,
        // The page image was rendered at the raster scale of its source page,
        // so one document pixel is one PDF point divided by that scale.
        pointsPerPixel: Number.isFinite(rasterScale) && rasterScale > 0
          ? scale / rasterScale
          : fallbackPointsPerPixel,
        // The exported page is the source page scaled by the export scale and
        // by the source `/UserUnit`.
        unitFactor: (Number.isFinite(userUnit) && userUnit > 0 ? userUnit : 1) * scale,
        // The page image is only replaced when the page really writes
        // recovered structure; a page whose recovered layers the user hid
        // keeps its image.
        hasStructure: groupLayers.some(layer =>
          layer.pdfSource?.visualReference !== true &&
          (layer.visible || (preferStructure && layer.pdfSource?.defaultHidden === true))),
        omittedSourceLayers: [],
        omittedRecovered: [],
        handledSourceContent: false,
      }
    })
  // The user's own layers belong to the page they were drawn on: the one with
  // the visible reference image, or the first page of the import.
  const target = groups.find(group => group.layers.some(layer =>
    layer.pdfSource?.visualReference === true && layer.visible)) ?? groups[0]
  target.layers = [...target.layers, ...partition.untaggedLayers]
  return groups
}

/** True when the live PDF page raster differs from the raster captured on import. */
async function pdfVisualReferenceModified(layer: Layer, doc: PsDocument): Promise<boolean> {
  const source = layer.pdfSource
  if (!source || source.sourceFormat !== 'pdf' || source.visualReference !== true) return false
  const expected = source.sourceRasterFingerprint
  // A missing or malformed baseline cannot prove that the raster is untouched.
  // The original page content is therefore not reused for that page.
  if (!isCanonicalPdfFingerprint(expected)) return true
  const actual = layer.canvas ? await pdfRasterFingerprint(layer.canvas) : undefined
  if (!actual || actual !== expected) return true

  // The pixel digest alone does not say which source page those pixels came
  // from. The page fingerprint binds the raster to its one-based page and its
  // PDF container; copied or swapped page metadata therefore cannot reuse the
  // wrong original page.
  const pageState = pdfSourcePageState(source)
  const containerState = pdfSourceContainerState(source)
  const pageNumber = pdfRecoveredSourcePageNumber(source)
  const sourcePdfId = normalizePdfSourceId(source.sourcePdfId)
  const expectedPage = source.sourcePageFingerprint
  // Source-page reuse requires a container/page binding. A legacy raster
  // digest alone cannot prove that the pixels came from the named page.
  if (pageState !== 'exact' || containerState !== 'exact') return true
  if (pageNumber === null || !sourcePdfId) return true
  const ownership = pdfExportOwnership(doc)
  if (ownership.known && ownership.sourcePdfId &&
      ownership.sourcePdfId !== sourcePdfId) return true
  if (!isCanonicalPdfFingerprint(expectedPage)) return true
  const actualPage = await pdfSourcePageFingerprint(sourcePdfId, pageNumber, actual)
  return !actualPage || actualPage !== expectedPage
}

/**
 * Apply the active artboard to already-grouped PDF pages.
 *
 * Grouping first is important: a source page's visual reference carries its
 * dimensions, raster scale and UserUnit even when that reference layer is not
 * part of the active artboard. Scope each group afterwards and omit only
 * groups that have no layer in the active view.
 */
async function scopePdfPageGroups(
  groups: readonly PdfPageGroup[],
  doc: PsDocument,
  preferStructure: boolean,
): Promise<PdfPageGroup[]> {
  const scoped = layersForActiveArtboard(doc.layers, doc.artboards ?? [], doc.activeArtboardId)
  const scopedIds = new Set(scoped.map(layer => layer.id))
  const scopedGroups = await Promise.all(groups.map(async group => {
    const layers = group.layers.filter(layer => scopedIds.has(layer.id))
    // Keep an empty page group. Dropping it would make the exporter fall back
    // to the unscoped document composite, which could restore the live page
    // raster (and its deleted or hidden recovered content) that the active
    // artboard deliberately excluded. The empty group is exported as a blank
    // page after all omitted-object and tombstone checks below.
    const omittedSourceLayers = group.layers.filter(layer =>
      !scopedIds.has(layer.id) && layer.pdfSource?.sourceFormat === 'pdf')
    const redactions: number[][] = []
    for (const layer of [...layers, ...omittedSourceLayers]) {
      if (!isPaintedRecoveredPdfAnnotation(layer) && !isRecoveredPdfForm(layer) &&
          !isRecoveredPdfContent(layer)) continue
      const explicitlyHidden = !layer.visible && layer.pdfSource?.defaultHidden !== true
      const omitted = omittedSourceLayers.includes(layer)
      if (!explicitlyHidden && !omitted) continue
      const action = omitted ? 'exclude' : 'hide'
      redactions.push(requirePdfRecoveredCanvasRect(
        layer, group.pageNumber, action, group.width, group.height,
      ))
    }
    const tombstones = handledPdfTombstones(doc, group.pageNumber)
    for (const annotation of tombstones) {
      if (annotation.sourceObjectKind && annotation.sourceIdentityState !== 'exact') {
        throw new Error(
          `PDF export cannot safely delete recovered content with an unresolved identity from source page ${group.pageNumber}`,
        )
      }
      // A link has no painted mark. Its rectangle is a hit area, so redacting
      // it would erase unrelated artwork underneath the link.
      if (!annotation.sourceObjectKind && annotation.subtype === 'Link') continue
      const kind = annotation.sourceObjectKind ??
        (annotation.form ? 'form control' : 'annotation')
      const rect = pdfPositiveCanvasRect(annotation.canvasRect)
      if (!rect) {
        throw new Error(
          `PDF export cannot safely delete recovered ${kind} from source page ` +
          `${group.pageNumber}: missing original rendered-page bounds`,
        )
      }
      const epsilon = 0.001
      if (!(group.width > 0 && group.height > 0) ||
          rect[0] < -epsilon || rect[1] < -epsilon ||
          rect[0] + rect[2] > group.width + epsilon ||
          rect[1] + rect[3] > group.height + epsilon) {
        throw new Error(
          `PDF export cannot safely delete recovered ${kind} from source page ` +
          `${group.pageNumber}: original rendered-page bounds are outside the page`,
        )
      }
      redactions.push(rect)
    }
    if (redactions.length) {
      const visualReference = group.layers.find(layer =>
        layer.pdfSource?.sourceFormat === 'pdf' && layer.pdfSource.visualReference === true)
      if (!visualReference?.canvas || typeof visualReference.canvas.getContext !== 'function') {
        throw new Error(
          `PDF export cannot redact recovered content on source page ${group.pageNumber} without a visual-reference canvas`,
        )
      }
    }
    const modified = (await Promise.all(
      group.layers.map(layer => pdfVisualReferenceModified(layer, doc)))).some(Boolean)
    return [{
      ...group,
      layers: layers.map(layer => redactPdfVisualReference(layer, redactions)),
      hasStructure: layers.some(layer =>
        layer.pdfSource?.visualReference !== true &&
        (layer.visible || (preferStructure && layer.pdfSource?.defaultHidden === true))),
      omittedSourceLayers,
      omittedRecovered: recoveredSourceAnnotations(omittedSourceLayers),
      handledSourceContent: tombstones.some(annotation =>
        annotation.sourceObjectKind === 'malformed' ||
        annotation.sourceObjectKind === 'text' ||
        annotation.sourceObjectKind === 'vector' ||
        annotation.sourceObjectKind === 'image'),
      visualReferenceModified: modified,
    }]
  }))
  return scopedGroups.flat()
}

/**
 * Resolve the layers a page writes.
 *
 * An imported PDF keeps the rendered page as its visible reference and hides
 * the recovered text, vectors, images and annotations behind it. A structure
 * export replaces that page image with the recovered content: the reference is
 * dropped for the exported page, and the layers the import hid are written
 * too. Layers the user showed or hid afterwards keep their own visibility.
 *
 * A PDF export writes every imported page. A page image that the import hid
 * still belongs to its page, so it is written as that page's content; only a
 * page image the user hid themselves is left out.
 */
function pageExportLayers(group: PdfPageGroup, preferStructure: boolean): Layer[] {
  const result: Layer[] = []
  for (const layer of group.layers) {
    const source = layer.pdfSource
    const isPageImage = source?.sourceFormat === 'pdf' && source.visualReference === true
    if (isPageImage) {
      const hiddenByImport = source?.defaultHidden === true
      if (!layer.visible && !hiddenByImport) continue
      if (preferStructure && group.hasStructure) continue
      result.push(layer.visible ? layer : { ...layer, visible: true })
      continue
    }
    if (preferStructure && source?.sourceFormat === 'pdf' && source.defaultHidden === true) {
      result.push({ ...layer, visible: true })
      continue
    }
    result.push(layer)
  }
  return result
}

/**
 * Recovered text runs that the page image already shows. They are written as
 * invisible text so a flat export stays selectable, searchable and copyable
 * instead of being a picture of words. Text the user revealed is skipped: it
 * is already written as real text and would otherwise be copied twice.
 *
 * A flattened page paints every text layer into the page image, so it asks for
 * the visible runs as well: nothing else in the file carries their words.
 *
 * A layer the user hid after the import stays out of the export: the import
 * hid it behind the page image, but the user decided that it should not be
 * part of the document anymore.
 */
function pdfInvisibleTextLayers(
  layers: readonly Layer[],
  includeVisible = false,
): Array<Layer & { text: TextSpec }> {
  const visibleKeys = new Set<string>()
  if (!includeVisible) {
    for (const layer of layers) {
      if (layer.kind !== 'text' || !layer.visible) continue
      const key = layer.pdfSource?.sourceObjectKey
      if (typeof key === 'string') visibleKeys.add(key)
    }
  }
  return layers.filter((layer): layer is Layer & { text: TextSpec } =>
    layer.kind === 'text' && (includeVisible || !layer.visible) &&
    (layer.opacity ?? 100) > 0 &&
    layer.pdfSource?.sourceFormat === 'pdf' &&
    layer.pdfSource?.editableObject === 'text' && !!layer.text &&
    (layer.visible || layer.pdfSource?.defaultHidden !== false) &&
    !visibleKeys.has(typeof layer.pdfSource?.sourceObjectKey === 'string'
      ? layer.pdfSource.sourceObjectKey : ''))
}

/**
 * True when the layer holds a password field of an imported PDF.
 *
 * The words of a password field are never written as page text, because a
 * reader masks them and a copy of the page must not reveal them.
 */
function isPdfPasswordField(layer: Layer): boolean {
  const source = layer.pdfSource
  if (!source || source.sourceFormat !== 'pdf') return false
  return source.sourcePassword === true
}

/**
 * The text layers of the editor whose words a page that is written as a picture
 * needs.
 *
 * A picture carries the words as pixels, so they are written again as invisible
 * text and the page stays selectable, searchable and copyable. The text of an
 * imported PDF has its own path: it is either painted as real text or written
 * as invisible text with the recovered runs and the controls of the source.
 */
function pdfEditorTextLayers(layers: readonly Layer[]): Array<Layer & { text: TextSpec }> {
  return layers.filter((layer): layer is Layer & { text: TextSpec } =>
    layer.kind === 'text' && layer.visible && (layer.opacity ?? 100) > 0 &&
    layer.pdfSource?.sourceFormat !== 'pdf' && !!layer.text)
}

/**
 * True when the source painted the text of the layer invisibly.
 *
 * A scanned page carries its words in a text layer that is never painted, so
 * the words stay searchable without showing over the picture. The import hides
 * such a text behind the page image, and the export writes it as invisible
 * text again. A text the user showed is written as it is, so an edit of it
 * stays visible.
 */
function pdfInvisibleSourceText(layer: Layer): boolean {
  const source = layer.pdfSource
  if (!source || source.sourceFormat !== 'pdf') return false
  if (source.editableObject !== 'text') return false
  if (source.sourceInvisibleText !== true) return false
  return source.defaultHidden === true
}

/**
 * Write one text layer without painting it. The text rendering mode is set
 * inside the text object so readers that reset the text state still keep the
 * glyphs invisible while exposing them for selection and copy.
 */
function drawInvisibleText(
  page: PDFPage,
  layout: StructuredTextLayout,
  pageHeight: number,
  pointsPerPixel: number,
): void {
  const fontKey = `IT${pdfInvisibleFontCounter++}`
  page.node.setFontDictionary(PDFName.of(fontKey), layout.font.ref)
  for (let li = 0; li < layout.lines.length; li++) {
    const line = layout.lines[li]
    if (!line) continue
    const position = textLinePosition(layout, li, pageHeight, pointsPerPixel)
    page.pushOperators(
      beginText(),
      setTextRenderingMode(TextRenderingMode.Invisible),
      setFontAndSize(fontKey, layout.sizePdf),
      rotateAndSkewTextRadiansAndTranslate(0, 0, 0, position.x, position.y),
      showText(layout.font.encodeText(line)),
      endText(),
    )
  }
}

/**
 * Write the words of one layer as invisible text. The text rendering mode is
 * set inside the text object so readers that reset the text state still keep
 * the glyphs invisible while exposing them for selection and copy.
 */
async function drawInvisibleTextLayer(
  pdf: PDFDocument,
  page: PDFPage,
  layer: Layer & { text: TextSpec },
  provider: PdfFontProvider,
  pageHeight: number,
  pointsPerPixel: number,
): Promise<boolean> {
  const layout = await layoutStructuredText(layer, provider, pointsPerPixel, false)
  if (!layout) return false
  drawInvisibleText(page, layout, pageHeight, pointsPerPixel)
  return true
}

/**
 * Add the recovered text of a page image as an invisible text layer. The page
 * keeps its exact appearance while the text becomes selectable, searchable and
 * copyable in readers.
 */
async function drawInvisibleTextLayers(
  pdf: PDFDocument,
  page: PDFPage,
  layers: readonly Layer[],
  provider: PdfFontProvider,
  pageHeight: number,
  pointsPerPixel: number,
  includeVisible = false,
): Promise<number> {
  let count = 0
  for (const layer of pdfInvisibleTextLayers(layers, includeVisible)) {
    if (await drawInvisibleTextLayer(pdf, page, layer, provider, pageHeight, pointsPerPixel)) {
      count++
    }
  }
  return count
}

/**
 * Write the words of the given layers as invisible text.
 *
 * A page that is written as a picture carries its words as pixels, so they are
 * written again as invisible text and the page stays selectable, searchable and
 * copyable.
 */
async function drawInvisibleTextList(
  pdf: PDFDocument,
  page: PDFPage,
  layers: readonly (Layer & { text: TextSpec })[],
  provider: PdfFontProvider,
  pageHeight: number,
  pointsPerPixel: number,
): Promise<number> {
  let count = 0
  for (const layer of layers) {
    if (await drawInvisibleTextLayer(pdf, page, layer, provider, pageHeight, pointsPerPixel)) {
      count++
    }
  }
  return count
}

interface TextFieldBounds {
  x: number
  top: number
  width: number
  height: number
}

/** Document-space widget box. Boxed text keeps its exact clip rectangle. */
function textFieldBounds(layout: StructuredTextLayout): TextFieldBounds {
  const spec = layout.spec
  if (spec.boxWidth && spec.boxHeight) {
    return {
      x: spec.x,
      top: spec.y,
      width: Math.max(1, spec.boxWidth),
      height: Math.max(1, spec.boxHeight),
    }
  }
  return {
    x: spec.x,
    // Unboxed canvas text is not clipped to the nominal line box; leave room
    // for ascenders and a baseline shift so the widget's BBox cannot cut
    // glyph tops or descend below the first baseline.
    top: spec.y - layout.fontSize * 0.12 - layout.baselineShift,
    width: Math.max(1, spec.boxWidth ?? layout.areaWidth),
    height: layout.fontSize * 1.24 +
      Math.max(0, layout.lines.length - 1) * layout.lineHeight,
  }
}

/**
 * Border and appearance characteristics of a recovered widget.
 *
 * The values come from the imported document: PDF.js reports the border style
 * (`/BS`) and the widget appearance characteristics (`/MK`) of every widget, so
 * a re-registered field keeps the border, background and rotation of the
 * imported control.
 */
interface PdfWidgetAppearance {
  /** Border width in source PDF points; 0 means the widget has no border. */
  width: number
  /** Border style: S solid, D dashed, B beveled, I inset, U underline. */
  style?: string
  /** Dash array of a dashed border. */
  dashArray?: number[]
  /** Border color from `/MK /BC`. */
  borderColor?: ReturnType<typeof rgb>
  /** Background color from `/MK /BG`. */
  backgroundColor?: ReturnType<typeof rgb>
  /** Widget rotation from `/MK /R`. */
  rotation?: number
}

/** Read the recovered border and appearance characteristics of a widget. */
function pdfWidgetAppearance(source: Record<string, unknown>): PdfWidgetAppearance | null {
  const width = Number(source.sourceBorderWidth)
  const style = typeof source.sourceBorderStyle === 'string' ? source.sourceBorderStyle : undefined
  const rawDash = source.sourceBorderDash
  const dashArray = Array.isArray(rawDash)
    ? rawDash.filter((value): value is number =>
      typeof value === 'number' && Number.isFinite(value) && value >= 0).slice(0, 16)
    : undefined
  const borderColor = pdfSourceRgb(source.sourceBorderColor)
  const backgroundColor = pdfSourceRgb(source.sourceBackgroundColor)
  const rotation = Number(source.sourceWidgetRotation)
  if (!Number.isFinite(width) && !style && !dashArray?.length && !borderColor &&
      !backgroundColor && !Number.isFinite(rotation)) return null
  return {
    width: Number.isFinite(width) ? Math.max(0, Math.min(8, width)) : 0,
    style,
    dashArray: dashArray?.length ? dashArray : undefined,
    borderColor,
    backgroundColor,
    rotation: Number.isFinite(rotation) ? rotation : undefined,
  }
}

interface PdfTextFieldSource {
  fieldName?: string
  bounds?: TextFieldBounds
  multiline: boolean
  readOnly: boolean
  required: boolean
  exportable: boolean
  maxLength?: number
  alignment?: TextAlignment
  comb: boolean
  tooltip?: string
  /** Source `/TI` partial field name of a field split across pages. */
  partialName?: string
  /** Source `/TM` mapping name of the field. */
  mappingName?: string
  /** Source `/DV` default text, used by viewers when resetting the form. */
  defaultValue?: string
  /** Source `/RV` rich-text value, written back with its formatting. */
  richTextXml?: string
  /** Plain text of the source `/RV` value, used to detect an edited value. */
  richText?: string
  /** Source `/DS` default style, used when a reader draws the text again. */
  defaultStyle?: string
  doNotScroll: boolean
  doNotSpellCheck: boolean
  fileSelect: boolean
  /** The field holds a password, so a reader masks its value. */
  password: boolean
  /** Recovered JavaScript additional actions, re-emitted as `/AA`. */
  actions: PdfFieldAction[]
  /** JavaScript of the field action (`/A`), re-emitted with the actions. */
  actionScripts: string[]
  /** Source quadding (`/Q`) of the field. */
  quadding?: number
  /** Recovered border and appearance characteristics of the widget. */
  appearance: PdfWidgetAppearance | null
  /** Text of the imported widget, used to detect an edited value. */
  originalText?: string
  /** True when this layer is a recovered widget rather than ordinary text. */
  recovered: boolean
  /** Stable identity of the source widget. */
  sourceId?: string
  /** Geometry fallback ordinal of the source annotation. */
  ordinal?: number
}

const PDF_FIELD_FLAG_NO_EXPORT = 4
/**
 * The push-button flag of a button field (bit 17 of the field flags).
 *
 * Bit 16 marks a radio group, so a push button that carries it would behave
 * like one of the options of a radio group instead of running its action.
 */
const PDF_FIELD_FLAG_PUSH_BUTTON = 0x10000
/**
 * The no-toggle-to-off flag of a radio group (bit 15 of the field flags). It
 * keeps one button of the group selected at all times.
 */
const PDF_FIELD_FLAG_NO_TOGGLE_TO_OFF = 0x4000
/**
 * The radios-in-unison flag of a radio group (bit 26 of the field flags). The
 * buttons of the group share one on-state when they carry the same value.
 */
const PDF_FIELD_FLAG_RADIOS_IN_UNISON = 0x2000000
/**
 * The rich-text flag of a text field (bit 26 of the field flags). It tells a
 * reader that the value of the field is a rich text string.
 */
const PDF_FIELD_FLAG_RICH_TEXT = 0x2000000
// Text/choice flag bits from the PDF specification. `/DV` and these flags make
// reset-form and editing behavior match the imported source document.
const PDF_FIELD_FLAG_SORT = 0x80000
const PDF_FIELD_FLAG_FILE_SELECT = 0x100000
const PDF_FIELD_FLAG_DO_NOT_SPELL_CHECK = 0x400000
const PDF_FIELD_FLAG_DO_NOT_SCROLL = 0x800000
const PDF_FIELD_FLAG_COMMIT_ON_SEL_CHANGE = 0x4000000
/**
 * The password flag of a text field (bit 14 of the field flags). A reader
 * masks the value of such a field, so the flag of the source is kept.
 */
const PDF_FIELD_FLAG_PASSWORD = 0x2000

/** AcroForm additional action (`/AA`) recovered from an imported widget. */
interface PdfFieldAction {
  /** PDF `/AA` key: K, F, V, C, E, X, D, U, Fo or Bl. */
  event: string
  scripts: string[]
}

/** `/AA` keys that belong to a form field dictionary. */
const PDF_FIELD_ACTION_KEYS = new Set(['K', 'F', 'V', 'C', 'E', 'X', 'D', 'U', 'Fo', 'Bl'])
const MAX_FIELD_ACTION_EVENTS = 10
const MAX_FIELD_ACTION_SCRIPTS = 8
const MAX_FIELD_ACTION_SCRIPT_LENGTH = 10000
const MAX_FIELD_ACTION_TOTAL_LENGTH = 40000

/** Read recovered additional actions from a layer's PDF source metadata. */
function pdfFieldActionsFromSource(source: Record<string, unknown>): PdfFieldAction[] {
  const raw = source.sourceFieldActions
  if (!Array.isArray(raw)) return []
  const result: PdfFieldAction[] = []
  let total = 0
  for (const entry of raw.slice(0, MAX_FIELD_ACTION_EVENTS)) {
    if (!entry || typeof entry !== 'object') continue
    const action = entry as { event?: unknown; scripts?: unknown }
    if (typeof action.event !== 'string' || !PDF_FIELD_ACTION_KEYS.has(action.event)) continue
    if (!Array.isArray(action.scripts)) continue
    const scripts = action.scripts
      .filter((script): script is string => typeof script === 'string' && script.trim().length > 0)
      .map(script => script.slice(0, MAX_FIELD_ACTION_SCRIPT_LENGTH))
      .slice(0, MAX_FIELD_ACTION_SCRIPTS)
    if (!scripts.length) continue
    total += scripts.reduce((sum, script) => sum + script.length, 0)
    if (total > MAX_FIELD_ACTION_TOTAL_LENGTH) break
    result.push({ event: action.event, scripts })
  }
  return result
}

/**
 * Read the JavaScript of the field action (`/A`) from the source metadata.
 * PDF.js does not report the action of a field, so it is read back from the
 * retained source document.
 */
function pdfFieldActionScriptsFromSource(source: Record<string, unknown>): string[] {
  const raw = source.sourceActionScripts
  if (!Array.isArray(raw)) return []
  return raw
    .filter((script): script is string =>
      typeof script === 'string' && script.trim().length > 0)
    .map(script => script.slice(0, MAX_FIELD_ACTION_SCRIPT_LENGTH))
    .slice(0, MAX_FIELD_ACTION_SCRIPTS)
}

/** Read the quadding (`/Q`) of a field: 0 left, 1 center, 2 right. */
function pdfFieldQuaddingFromSource(source: Record<string, unknown>): number | undefined {
  const value = Number(source.sourceQuadding)
  return value === 0 || value === 1 || value === 2 ? value : undefined
}

/**
 * Write recovered JavaScript additional actions into a field's `/AA` entry.
 * Each event holds one JavaScript action dictionary, or an array when the
 * source field chained several scripts for that event.
 */
function writeFieldActions(
  pdf: PDFDocument, dict: PDFDict, actions: readonly PdfFieldAction[],
): void {
  if (!actions.length) return
  const additional = pdf.context.obj({})
  for (const action of actions) {
    const scripts = action.scripts.map(script => pdf.context.obj({
      S: PDFName.of('JavaScript'),
      JS: PDFHexString.fromText(script),
    }))
    additional.set(PDFName.of(action.event),
      scripts.length === 1 ? scripts[0] : pdf.context.obj(scripts))
  }
  dict.set(PDFName.of('AA'), additional)
}

/**
 * Write the JavaScript of a field action (`/A`) back into the field
 * dictionary. A source field may chain several scripts; they are written as a
 * `/Next` chain so every script still runs.
 */
function writeFieldAction(
  pdf: PDFDocument, dict: PDFDict, scripts: readonly string[],
): void {
  if (!scripts.length) return
  const actions = scripts.map(script => pdf.context.obj({
    S: PDFName.of('JavaScript'),
    JS: PDFHexString.fromText(script),
  }))
  const first = actions[0]
  let last = first
  for (let index = 1; index < actions.length; index++) {
    last.set(PDFName.of('Next'), actions[index])
    last = actions[index]
  }
  dict.set(PDFName.of('A'), first)
}

/**
 * Write the partial field name (`/TI`) of a field.
 *
 * The entry names one part of a field that is split across several pages.
 */
function writePartialName(dict: PDFDict, partialName: string): void {
  if (!partialName) return
  dict.set(PDFName.of('TI'), PDFHexString.fromText(partialName))
}

/**
 * Write the mapping name (`/TM`) of a field.
 *
 * The entry binds a field to a named entry of the data model of the document.
 * It belongs to PDF 2.0, so the document names that version when it carries one.
 */
function writeMappingName(pdf: PDFDocument, dict: PDFDict, mappingName: string): void {
  if (!mappingName) return
  dict.set(PDFName.of('TM'), PDFHexString.fromText(mappingName))
  raisePdfVersion(pdf, '2.0')
}

/**
 * Write the recovered border style (`/BS`) and appearance characteristics
 * (`/MK`) of a widget, so a reader that regenerates the field appearance keeps
 * the border and the colors of the imported control. The border width is kept
 * in source points, so it is scaled to the units of the exported page.
 */
function writeWidgetAppearance(
  pdf: PDFDocument, widget: PDFWidgetAnnotation, appearance: PdfWidgetAppearance,
  unitFactor: number,
): void {
  const border: Record<string, number | string | number[] | undefined> = {
    Type: 'Border',
    W: Math.max(0, Math.min(8, appearance.width)) * unitFactor,
  }
  if (appearance.style) border.S = appearance.style
  // Only a dashed border uses the dash array. PDF.js reports its own default
  // array for every border, so it is written for the dashed style alone.
  if (appearance.style === 'D' && appearance.dashArray?.length &&
      appearance.dashArray[0] > 0) {
    border.D = appearance.dashArray.map(value => value * unitFactor)
  }
  widget.dict.set(PDFName.of('BS'), pdf.context.obj(border))
  const characteristics: Record<string, number | number[] | undefined> = {}
  if (appearance.rotation) characteristics.R = appearance.rotation
  if (appearance.borderColor) {
    characteristics.BC = colorToComponents(appearance.borderColor)
  }
  if (appearance.backgroundColor) {
    characteristics.BG = colorToComponents(appearance.backgroundColor)
  }
  if (Object.keys(characteristics).length) {
    widget.dict.set(PDFName.of('MK'), pdf.context.obj(characteristics))
  }
}

/**
 * Recovered widgets that share one source field must become widgets of one
 * AcroForm field so a viewer edit updates every occurrence. Ordinary text
 * layers are never registered here and keep independent names; choice sources
 * are always recovered widgets and group by their source field name.
 */
interface PdfFormFieldRegistry {
  text: Map<string, PDFTextField>
  choice: Map<string, { field: PDFDropdown | PDFOptionList; combo: boolean }>
  /**
   * The fields of the export, by the name of the field of the source.
   *
   * The calculation order of the source names its fields, so the order can be
   * carried over to the fields the export registers again.
   */
  calculation: Map<string, PDFRef>
  /**
   * The fields of the export that wait for the action of the source.
   *
   * The action of a field may jump to another page, so it is copied when every
   * page of the export exists.
   */
  pendingActions: PendingPdfFieldAction[]
  /**
   * The signature fields of the export that wait for the signing rules of the
   * source. The lock names fields, so it is written when every field exists.
   */
  pendingSignatures: PendingPdfSignatureDetails[]
}

/** A signature field of the export that waits for its source signing rules. */
interface PendingPdfSignatureDetails {
  /** The dictionary of the signature field of the export. */
  dict: PDFDict
  /** The fully qualified name of the signature field of the source. */
  fieldName: string
}

/** A field of the export that waits for the action of its source field. */
interface PendingPdfFieldAction {
  /** The dictionary of the field of the export. */
  dict: PDFDict
  /** The fully qualified name of the field of the source. */
  fieldName: string
  /**
   * The place of the source widget, when the action belongs to the widget
   * instead of the field.
   */
  widget?: {
    pageNumber: number
    rect: number[] | null
    sourceId?: string
    ordinal?: number
  }
}

/**
 * Copy the action of the source field into the fields of the export.
 *
 * A field of an imported PDF may run an action when the reader activates it: a
 * web address, a jump to another page or a named action. The action is copied
 * when every page of the export exists, so a jump points at a page of the
 * export. A script is only copied when the export keeps scripts.
 */
function resolveFieldActions(
  pdf: PDFDocument,
  source: PdfSourceIndex | null,
  pages: ReadonlyMap<number, PDFPage>,
  pending: readonly PendingPdfFieldAction[],
  keepScripts: boolean,
): number {
  if (!source || !pending.length) return 0
  let written = 0
  for (const entry of pending) {
    const action = entry.widget
      ? source.widgetFieldAction(
        pdf, entry.widget.pageNumber, entry.widget.rect, pages, keepScripts,
        entry.widget.sourceId, entry.widget.ordinal)
      : source.fieldAction(pdf, entry.fieldName, pages, keepScripts)
    if (!action) continue
    entry.dict.set(PDFName.of('A'), action)
    written++
  }
  return written
}

/**
 * Remember that a field of the export waits for the action of its source.
 *
 * The action is only known when the source document is read, so a field that
 * has no source field keeps no action.
 */
function registerFieldAction(
  registry: PdfFormFieldRegistry,
  dict: PDFDict,
  fieldName: string | undefined,
): void {
  if (!fieldName) return
  registry.pendingActions.push({ dict, fieldName })
}

/**
 * Remember that a widget of the export waits for the action of its source.
 *
 * A widget may run an action of its own, even when the field of the widget has
 * none. The action of the widget is found in the source by the page and the
 * rectangle of the widget, so it is copied when every page of the export
 * exists.
 */
function registerWidgetAction(
  registry: PdfFormFieldRegistry,
  dict: PDFDict,
  layer: Layer,
): void {
  const info = layer.pdfSource
  if (!info || info.sourceFormat !== 'pdf') return
  const place = sourceWidgetPlace(layer)
  if (!place.rect || place.pageNumber < 1) return
  registry.pendingActions.push({
    dict,
    fieldName: '',
    widget: {
      pageNumber: place.pageNumber,
      rect: place.rect,
      ...(place.sourceId ? { sourceId: place.sourceId } : {}),
      ...(place.ordinal !== undefined ? { ordinal: place.ordinal } : {}),
    },
  })
}

/**
 * Remember that a signature field of the export waits for its signing rules.
 *
 * The lock of a signature field names other fields, so the rules are copied
 * when every field of the export exists.
 */
function registerSignatureDetails(
  registry: PdfFormFieldRegistry,
  dict: PDFDict,
  fieldName: string | undefined,
): void {
  if (!fieldName) return
  registry.pendingSignatures.push({ dict, fieldName })
}

/** Copy the lock and the seed value of the source signature fields. */
function resolveSignatureDetails(
  pdf: PDFDocument,
  source: PdfSourceIndex | null,
  pending: readonly PendingPdfSignatureDetails[],
): number {
  if (!source || !pending.length) return 0
  const exportedFields = new Set(pdf.getForm().getFields().map(field => field.getName()))
  let written = 0
  for (const entry of pending) {
    written += source.copySignatureDetails(pdf, entry.fieldName, entry.dict, exportedFields)
  }
  return written
}

/**
 * Recovered PDF text widgets keep their source geometry and field flags in
 * `layer.pdfSource`. When such a hidden native layer is revealed, exporting
 * with `textFields` can re-register the original field instead of only writing
 * an approximate static copy.
 */
function pdfTextFieldSource(layer: Layer): PdfTextFieldSource {
  const source = layer.pdfSource
  if (!source || source.sourceFormat !== 'pdf' || source.editableObject !== 'formText') {
    return {
      multiline: false, readOnly: false, required: false, exportable: true,
      comb: false, doNotScroll: false, doNotSpellCheck: false, fileSelect: false,
      password: false,
      actions: [], actionScripts: [], appearance: null,
      recovered: false,
    }
  }
  const fieldName = typeof source.sourceFieldName === 'string' && source.sourceFieldName.trim()
    ? source.sourceFieldName
    : undefined
  const raw = source.sourceWidgetRect
  let bounds: TextFieldBounds | undefined
  if (Array.isArray(raw) && raw.length === 4 &&
      raw.every(value => typeof value === 'number' && Number.isFinite(value))) {
    const [x, y, width, height] = raw as number[]
    if (width >= 1 && height >= 1) bounds = { x, top: y, width, height }
  }
  const maxLength = typeof source.sourceMaxLength === 'number' &&
    Number.isInteger(source.sourceMaxLength) &&
    source.sourceMaxLength > 0 && source.sourceMaxLength <= 10000
    ? source.sourceMaxLength
    : undefined
  const rawAlignment = source.sourceTextAlignment
  const alignment = rawAlignment === TextAlignment.Center
    ? TextAlignment.Center
    : rawAlignment === TextAlignment.Right ? TextAlignment.Right
      : rawAlignment === TextAlignment.Left ? TextAlignment.Left : undefined
  const tooltip = typeof source.sourceTooltip === 'string' && source.sourceTooltip.trim()
    ? source.sourceTooltip.slice(0, 2000)
    : undefined
  const partialName = typeof source.sourcePartialName === 'string' && source.sourcePartialName.trim()
    ? source.sourcePartialName.slice(0, 2000)
    : undefined
  const mappingName = typeof source.sourceMappingName === 'string' && source.sourceMappingName.trim()
    ? source.sourceMappingName.slice(0, 2000)
    : undefined
  const defaultValue = typeof source.sourceDefaultValue === 'string' &&
    source.sourceDefaultValue.length <= 2000
    ? source.sourceDefaultValue
    : undefined
  const richTextXml = typeof source.sourceRichTextXml === 'string' &&
    source.sourceRichTextXml.length > 0 &&
    source.sourceRichTextXml.length <= 100000
    ? source.sourceRichTextXml
    : undefined
  const richText = typeof source.sourceRichText === 'string' &&
    source.sourceRichText.length <= 10000
    ? source.sourceRichText
    : undefined
  const defaultStyle = typeof source.sourceDefaultStyle === 'string' &&
    source.sourceDefaultStyle.length > 0 &&
    source.sourceDefaultStyle.length <= 100000
    ? source.sourceDefaultStyle
    : undefined
  const flags = Number.isInteger(source.sourceFieldFlags)
    ? Number(source.sourceFieldFlags)
    : 0
  return {
    fieldName,
    bounds,
    multiline: source.sourceMultiline === true,
    readOnly: source.readOnlyField === true,
    required: source.sourceRequired === true,
    exportable: (flags & PDF_FIELD_FLAG_NO_EXPORT) === 0,
    maxLength,
    alignment,
    comb: source.sourceComb === true && maxLength !== undefined,
    tooltip,
    partialName,
    mappingName,
    defaultValue,
    richTextXml,
    richText,
    defaultStyle,
    doNotScroll: source.sourceDoNotScroll === true ||
      (flags & PDF_FIELD_FLAG_DO_NOT_SCROLL) !== 0,
    doNotSpellCheck: (flags & PDF_FIELD_FLAG_DO_NOT_SPELL_CHECK) !== 0,
    fileSelect: (flags & PDF_FIELD_FLAG_FILE_SELECT) !== 0,
    password: source.sourcePassword === true ||
      (flags & PDF_FIELD_FLAG_PASSWORD) !== 0,
    actions: pdfFieldActionsFromSource(source),
    actionScripts: pdfFieldActionScriptsFromSource(source),
    quadding: pdfFieldQuaddingFromSource(source),
    appearance: pdfWidgetAppearance(source),
    originalText: typeof source.sourceText === 'string' ? source.sourceText : undefined,
    recovered: true,
    ...pdfSourceAnnotationIdentity(source),
  }
}

interface PdfChoiceOption {
  value: string
  display: string
}

interface PdfChoiceSource {
  fieldName?: string
  bounds?: TextFieldBounds
  combo: boolean
  multiSelect: boolean
  editable: boolean
  readOnly: boolean
  required: boolean
  exportable: boolean
  tooltip?: string
  /** Source `/TI` partial field name of a field split across pages. */
  partialName?: string
  /** Source `/TM` mapping name of the field. */
  mappingName?: string
  /** Source `/DS` default style, used when a reader draws the text again. */
  defaultStyle?: string
  options: PdfChoiceOption[]
  selected: string[]
  /** Source `/DV` default selection, used by viewers when resetting the form. */
  defaultValue: string[]
  sort: boolean
  commitOnSelect: boolean
  doNotSpellCheck: boolean
  /** Recovered JavaScript additional actions, re-emitted as `/AA`. */
  actions: PdfFieldAction[]
  /** JavaScript of the field action (`/A`), re-emitted with the actions. */
  actionScripts: string[]
  /** Source quadding (`/Q`) of the field. */
  quadding?: number
  /** Recovered border and appearance characteristics of the widget. */
  appearance: PdfWidgetAppearance | null
  /** Stable identity of the source widget. */
  sourceId?: string
  /** Geometry fallback ordinal of the source annotation. */
  ordinal?: number
  displayText: string
  backgroundColor?: ReturnType<typeof rgb>
  borderColor?: ReturnType<typeof rgb>
  borderWidth?: number
}

/** Imported widget colors are byte components; PDF operators need 0..1. */
function pdfSourceRgb(value: unknown): ReturnType<typeof rgb> | undefined {
  if (!Array.isArray(value) || value.length < 3) return undefined
  const r = value[0], g = value[1], b = value[2]
  if (typeof r !== 'number' || !Number.isFinite(r) ||
      typeof g !== 'number' || !Number.isFinite(g) ||
      typeof b !== 'number' || !Number.isFinite(b)) return undefined
  return rgb(clamp01(r / 255), clamp01(g / 255), clamp01(b / 255))
}

/**
 * Recovered choice widgets keep their option list and selected export values in
 * `layer.pdfSource`. The text layer is the editable display value; the source
 * rectangle remains the widget bounds, mirroring imported text fields.
 */
function pdfChoiceFieldSource(layer: Layer): PdfChoiceSource | null {
  const source = layer.pdfSource
  if (!source || source.sourceFormat !== 'pdf' || source.editableObject !== 'formChoice') {
    return null
  }
  const fieldName = typeof source.sourceFieldName === 'string' && source.sourceFieldName.trim()
    ? source.sourceFieldName.trim()
    : undefined
  let bounds: TextFieldBounds | undefined
  const rawRect = source.sourceWidgetRect
  if (Array.isArray(rawRect) && rawRect.length === 4 &&
      rawRect.every(value => typeof value === 'number' && Number.isFinite(value))) {
    const [x, y, width, height] = rawRect as number[]
    if (width >= 1 && height >= 1) bounds = { x, top: y, width, height }
  }
  const options: PdfChoiceOption[] = []
  if (Array.isArray(source.sourceChoiceOptions)) {
    for (const raw of source.sourceChoiceOptions.slice(0, 500)) {
      if (!raw || typeof raw !== 'object') continue
      const option = raw as { value?: unknown; display?: unknown }
      const value = typeof option.value === 'string' ? option.value.slice(0, 2000) : ''
      const display = typeof option.display === 'string' ? option.display.slice(0, 2000) : ''
      if (value) options.push({ value, display: display || value })
    }
  }
  const rawSelected = Array.isArray(source.sourceFieldValue)
    ? source.sourceFieldValue
    : typeof source.sourceFieldValue === 'string' ? [source.sourceFieldValue] : []
  const selected = rawSelected.filter((value): value is string =>
    typeof value === 'string' && value.length > 0 && value.length <= 2000).slice(0, 100)
  if (!options.length) {
    for (const value of selected) options.push({ value, display: value })
  }
  const rawDefaults = Array.isArray(source.sourceDefaultValue)
    ? source.sourceDefaultValue
    : typeof source.sourceDefaultValue === 'string' ? [source.sourceDefaultValue] : []
  const defaultValue = rawDefaults
    .filter((value): value is string =>
      typeof value === 'string' && value.length > 0 && value.length <= 2000)
    .slice(0, 100)
  const flags = Number.isInteger(source.sourceFieldFlags)
    ? Number(source.sourceFieldFlags)
    : 0
  const displayText = typeof source.sourceChoiceDisplayText === 'string'
    ? source.sourceChoiceDisplayText
    : selected.map(value => options.find(option => option.value === value)?.display ?? value).join('\n')
  const tooltip = typeof source.sourceTooltip === 'string' && source.sourceTooltip.trim()
    ? source.sourceTooltip.slice(0, 2000)
    : undefined
  const mappingName = typeof source.sourceMappingName === 'string' && source.sourceMappingName.trim()
    ? source.sourceMappingName.slice(0, 2000)
    : undefined
  const partialName = typeof source.sourcePartialName === 'string' && source.sourcePartialName.trim()
    ? source.sourcePartialName.slice(0, 2000)
    : undefined
  const defaultStyle = typeof source.sourceDefaultStyle === 'string' &&
    source.sourceDefaultStyle.length > 0 &&
    source.sourceDefaultStyle.length <= 100000
    ? source.sourceDefaultStyle
    : undefined
  return {
    fieldName, bounds,
    combo: source.sourceChoiceCombo === true,
    multiSelect: source.sourceChoiceMultiSelect === true,
    editable: source.sourceChoiceEditable === true,
    readOnly: source.readOnlyField === true,
    required: source.sourceRequired === true,
    exportable: (flags & PDF_FIELD_FLAG_NO_EXPORT) === 0,
    tooltip,
    partialName,
    mappingName,
    defaultStyle,
    options, selected, displayText, defaultValue,
    sort: (flags & PDF_FIELD_FLAG_SORT) !== 0,
    commitOnSelect: (flags & PDF_FIELD_FLAG_COMMIT_ON_SEL_CHANGE) !== 0,
    doNotSpellCheck: (flags & PDF_FIELD_FLAG_DO_NOT_SPELL_CHECK) !== 0,
    actions: pdfFieldActionsFromSource(source),
    actionScripts: pdfFieldActionScriptsFromSource(source),
    quadding: pdfFieldQuaddingFromSource(source),
    appearance: pdfWidgetAppearance(source),
    backgroundColor: pdfSourceRgb(source.sourceBackgroundColor),
    borderColor: pdfSourceRgb(source.sourceBorderColor),
    borderWidth: typeof source.sourceBorderWidth === 'number' &&
      Number.isFinite(source.sourceBorderWidth)
      ? Math.max(0, Math.min(8, source.sourceBorderWidth))
      : undefined,
    ...pdfSourceAnnotationIdentity(source),
  }
}

interface PdfSignatureSource {
  fieldName?: string
  bounds: TextFieldBounds
  tooltip?: string
  /** Source `/TI` partial field name of a field split across pages. */
  partialName?: string
  /** Source `/TM` mapping name of the field. */
  mappingName?: string
  required: boolean
  readOnly: boolean
  exportable: boolean
  /** True when the field of the source carries a signature. */
  signed: boolean
  /** Source page number (1-based), used to find the original appearance. */
  pageNumber: number
  /** Rectangle of the widget in the points of the source document. */
  pdfRect: number[] | null
  /** Stable identity of the source widget. */
  sourceId?: string
  /** Geometry fallback ordinal of the source annotation. */
  ordinal?: number
}

/**
 * Recovered signature widgets keep their source rectangle and field flags in
 * `layer.pdfSource`. A signed widget is recovered as well: its signature cannot
 * travel into a newly written document, but the field itself can be written
 * again as an empty field that can be signed once more.
 */
function pdfSignatureFieldSource(layer: Layer): PdfSignatureSource | null {
  const source = layer.pdfSource
  if (!source || source.sourceFormat !== 'pdf' ||
      source.editableObject !== 'formSignature') return null
  const raw = source.sourceWidgetRect
  if (!Array.isArray(raw) || raw.length !== 4 ||
      !raw.every(value => typeof value === 'number' && Number.isFinite(value))) {
    return null
  }
  const [x, y, width, height] = raw as number[]
  if (!(width >= 1 && height >= 1)) return null
  const fieldName = typeof source.sourceFieldName === 'string' && source.sourceFieldName.trim()
    ? source.sourceFieldName.trim()
    : undefined
  const tooltip = typeof source.sourceTooltip === 'string' && source.sourceTooltip.trim()
    ? source.sourceTooltip.slice(0, 2000)
    : undefined
  const mappingName = typeof source.sourceMappingName === 'string' && source.sourceMappingName.trim()
    ? source.sourceMappingName.slice(0, 2000)
    : undefined
  const partialName = typeof source.sourcePartialName === 'string' && source.sourcePartialName.trim()
    ? source.sourcePartialName.slice(0, 2000)
    : undefined
  const pageNumber = pdfSourcePageNumberForExport(source)
  if (pageNumber === null) return null
  const pdfRect = Array.isArray(source.sourcePdfRect) && source.sourcePdfRect.length === 4 &&
    source.sourcePdfRect.every(value => typeof value === 'number' && Number.isFinite(value))
    ? (source.sourcePdfRect as number[]).slice()
    : null
  return {
    fieldName,
    bounds: { x, top: y, width, height },
    tooltip,
    partialName,
    mappingName,
    required: source.sourceRequired === true,
    readOnly: source.readOnlyField === true,
    exportable: (Number(source.sourceFieldFlags) & PDF_FIELD_FLAG_NO_EXPORT) === 0,
    signed: source.sourceSignedSignature === true,
    pageNumber,
    pdfRect,
    ...pdfSourceAnnotationIdentity(source),
  }
}

interface PdfInternalLinkDest {
  type: string
  args: Array<number | null>
  scale: number
  originX: number
  originY: number
  /** Source page number (1-based) the destination points at. */
  targetPage: number
}

interface PdfLinkSource {
  url?: string
  dest?: PdfInternalLinkDest
  bounds: TextFieldBounds
  /** Source page number (1-based) of the page that carries the link. */
  pageNumber: number
  /** Rectangle of the annotation in the user space of the source PDF. */
  pdfRect: number[] | null
  /** Clickable quadrilaterals in the pixels of the rendered page. */
  quadPoints?: number[]
  /** Comment and title a reader shows for the link. */
  contents?: string
  title?: string
  /** Stable identity of the source link annotation. */
  sourceId?: string
  /** Geometry fallback ordinal of the source annotation. */
  ordinal?: number
}

const PDF_INTERNAL_LINK_DEST_ARGS: Record<string, readonly [number, number]> = {
  XYZ: [2, 3], Fit: [0, 0], FitH: [1, 1], FitV: [1, 1],
  FitR: [4, 4], FitB: [0, 0], FitBH: [1, 1], FitBV: [1, 1],
}

function pdfInternalLinkDest(source: Record<string, unknown>): PdfInternalLinkDest | null {
  const raw = source.sourceDest
  if (!raw || typeof raw !== 'object') return null
  const { type, args, targetPage } = raw as {
    type?: unknown; args?: unknown; targetPage?: unknown
  }
  if (typeof type !== 'string') return null
  const range = PDF_INTERNAL_LINK_DEST_ARGS[type]
  if (!range || !Array.isArray(args) ||
      args.length < range[0] || args.length > range[1]) return null
  const values: Array<number | null> = []
  for (const value of args) {
    if (value === null) { values.push(null); continue }
    if (typeof value !== 'number' || !Number.isFinite(value)) return null
    values.push(value)
  }
  const scale = Number(source.sourcePageScale)
  const originX = Number(source.sourcePageOriginX ?? 0)
  const originY = Number(source.sourcePageOriginY ?? 0)
  if (!(scale > 0 && Number.isFinite(scale)) ||
      !Number.isFinite(originX) || !Number.isFinite(originY)) return null
  const page = canonicalPdfPageNumber(targetPage)
  if (page === null) return null
  return { type, args: values, scale, originX, originY, targetPage: page }
}

/**
 * Recovered link layers are transparent shapes that carry the source rectangle
 * and either a URI or an internal destination in `layer.pdfSource`. They are
 * written as annotations instead of page content, so they stay clickable
 * without changing the visual page.
 */
function pdfLinkSource(layer: Layer): PdfLinkSource | null {
  const source = layer.pdfSource
  if (!source || source.sourceFormat !== 'pdf' || source.editableObject !== 'link') {
    return null
  }
  const url = safePdfLinkUrl(source.sourceUrl)
  const dest = url ? null : pdfInternalLinkDest(source)
  if (!url && !dest) return null
  let bounds: TextFieldBounds | undefined
  const rawRect = source.sourceWidgetRect
  if (Array.isArray(rawRect) && rawRect.length === 4 &&
      rawRect.every(value => typeof value === 'number' && Number.isFinite(value))) {
    const [x, y, width, height] = rawRect as number[]
    if (width >= 1 && height >= 1) bounds = { x, top: y, width, height }
  }
  if (!bounds && layer.shape) {
    const shape = layer.shape
    if (shape.w >= 1 && shape.h >= 1) {
      bounds = { x: shape.x, top: shape.y, width: shape.w, height: shape.h }
    }
  }
  const pageNumber = pdfSourcePageNumberForExport(source)
  if (pageNumber === null) return null
  const rawQuads = source.sourceQuadPoints
  const quadPoints = Array.isArray(rawQuads) && rawQuads.length >= 8 &&
    rawQuads.length % 8 === 0 && rawQuads.length <= 512 &&
    rawQuads.every(value => typeof value === 'number' && Number.isFinite(value))
    ? (rawQuads as number[]).slice()
    : undefined
  return bounds
    ? {
      ...(url ? { url } : { dest: dest! }),
      bounds,
      pageNumber,
      pdfRect: pdfSourceRect(source),
      quadPoints,
      contents: typeof source.sourceContents === 'string' && source.sourceContents.trim()
        ? source.sourceContents.slice(0, 5000) : undefined,
      title: typeof source.sourceTitle === 'string' && source.sourceTitle.trim()
        ? source.sourceTitle.slice(0, 2000) : undefined,
      ...pdfSourceAnnotationIdentity(source),
    }
    : null
}

/** The rectangle of an annotation of the source, in the points of the source. */
function pdfSourceRect(source: Record<string, unknown>): number[] | null {
  const rect = source.sourcePdfRect
  if (!Array.isArray(rect) || rect.length !== 4 ||
      !rect.every(value => typeof value === 'number' && Number.isFinite(value))) return null
  return (rect as number[]).slice()
}

interface PdfStampSource {
  bounds: TextFieldBounds
  label: string
  contents: string
  author?: string
  color: ReturnType<typeof rgb>
  colorAlpha: number
  opacity: number
  stampName?: string
  modificationDate?: string
  creationDate?: string
  /** Source page number (1-based), used to find the original appearance. */
  pageNumber: number
  /** Rectangle of the annotation in the user space of the source PDF. */
  pdfRect: number[] | null
  /** Stable identity of the source annotation. */
  sourceId?: string
  /** Geometry fallback ordinal of the source annotation. */
  ordinal?: number
}

/**
 * Recovered stamps are hidden shape placeholders. They are written as Stamp
 * annotations with a generated badge appearance instead of page content, so
 * the annotation stays a real stamp and the layer group can toggle it.
 */
function pdfStampSource(layer: Layer): PdfStampSource | null {
  const source = layer.pdfSource
  if (!source || source.sourceFormat !== 'pdf' ||
      source.editableObject !== 'annotationStamp') return null
  let bounds: TextFieldBounds | undefined
  if (layer.shape) {
    const shape = layer.shape
    const width = Math.abs(shape.w), height = Math.abs(shape.h)
    if (width >= 3 && height >= 3 && width <= 4096 && height <= 4096) {
      bounds = { x: Math.min(shape.x, shape.x + shape.w),
        top: Math.min(shape.y, shape.y + shape.h), width, height }
    }
  }
  const rawRect = source.sourceWidgetRect
  if (!bounds && Array.isArray(rawRect) && rawRect.length === 4 &&
      rawRect.every(value => typeof value === 'number' && Number.isFinite(value))) {
    const [x, y, width, height] = rawRect as number[]
    if (width >= 3 && height >= 3 && width <= 4096 && height <= 4096) {
      bounds = { x, top: y, width, height }
    }
  }
  if (!bounds) return null
  const contents = typeof source.sourceContents === 'string'
    ? source.sourceContents.replace(/\s+/g, ' ').trim().slice(0, 2000)
    : ''
  const title = typeof source.sourceTitle === 'string'
    ? source.sourceTitle.replace(/\s+/g, ' ').trim().slice(0, 2000)
    : ''
  const label = (contents || title || 'Stamp').slice(0, 200)
  const color = parsePdfColor(typeof source.sourceColor === 'string'
    ? source.sourceColor : '#c00000') ?? {
    color: rgb(0.75, 0, 0), alpha: 1,
  }
  const opacity = clamp01(Number(source.sourceOpacity ?? 1))
  const stampName = typeof source.sourceStampName === 'string'
    ? pdfStandardStampName(source.sourceStampName)
    : pdfStandardStampName(label)
  const modificationDate = typeof source.sourceModificationDate === 'string' &&
    /^D:[0-9+\-Z:.']{1,60}$/.test(source.sourceModificationDate)
    ? source.sourceModificationDate : undefined
  const creationDate = typeof source.sourceCreationDate === 'string' &&
    /^D:[0-9+\-Z:.']{1,60}$/.test(source.sourceCreationDate)
    ? source.sourceCreationDate : undefined
  const pageNumber = pdfSourcePageNumberForExport(source)
  if (pageNumber === null) return null
  return {
    bounds, label, contents: contents || label,
    author: title || undefined,
    color: color.color, colorAlpha: color.alpha,
    opacity, stampName, modificationDate, creationDate,
    pageNumber,
    pdfRect: Array.isArray(source.sourcePdfRect) &&
      source.sourcePdfRect.length === 4 &&
      source.sourcePdfRect.every(value => typeof value === 'number' && Number.isFinite(value))
      ? (source.sourcePdfRect as number[]).slice()
      : null,
    ...pdfSourceAnnotationIdentity(source),
  }
}

/**
 * Scale the coordinates of an internal destination into the page space of the
 * exported document.
 *
 * A destination is expressed in the default user space of its target page, so
 * the distance from the view-box origin is scaled by the pixels per source
 * unit and by the points per pixel of the exported page.
 */
function scaledInternalLinkArgs(
  dest: Pick<PdfInternalLinkDest, 'type' | 'args' | 'scale' | 'originX' | 'originY'>,
  pointsPerPixel: number,
): Array<number | null> {
  const factor = dest.scale * pointsPerPixel
  const scale = (value: number | null | undefined, origin: number) =>
    value === null || value === undefined ? null : (value - origin) * factor
  switch (dest.type) {
    case 'XYZ': {
      const args = [scale(dest.args[0], dest.originX), scale(dest.args[1], dest.originY)]
      if (dest.args.length > 2) args.push(dest.args[2] ?? null)
      return args
    }
    case 'FitH':
    case 'FitBH':
      return [scale(dest.args[0], dest.originY)]
    case 'FitV':
    case 'FitBV':
      return [scale(dest.args[0], dest.originX)]
    case 'FitR':
      return [scale(dest.args[0], dest.originX), scale(dest.args[1], dest.originY),
        scale(dest.args[2], dest.originX), scale(dest.args[3], dest.originY)]
    default:
      return []
  }
}

/** A link whose destination points at a page that is written later. */
interface PendingPdfLink {
  annotation: PDFDict
  dest: PdfInternalLinkDest
}

/**
 * Write a clickable URI or GoTo annotation in page space.
 *
 * A destination that points at another page is written after every page
 * exists, so the target page reference can be used.
 */
function addLinkAnnotation(
  page: PDFPage,
  link: PdfLinkSource,
  pageHeight: number,
  pointsPerPixel: number,
  pending: PendingPdfLink[],
  targetPages: ReadonlySet<number>,
  sourceAnnotations: PdfSourceIndex | null,
): boolean {
  const { bounds, url, dest } = link
  const x1 = bounds.x * pointsPerPixel
  const y1 = pageHeight - (bounds.top + bounds.height) * pointsPerPixel
  const x2 = (bounds.x + bounds.width) * pointsPerPixel
  const y2 = pageHeight - bounds.top * pointsPerPixel
  if (!(x2 > x1 && y2 > y1)) return false
  if (dest && dest.targetPage !== link.pageNumber &&
      !targetPages.has(dest.targetPage)) {
    // The target page is not part of the export, so the link is left out
    // instead of pointing at a page that does not exist.
    return false
  }
  const annotation = page.doc.context.obj({
    Type: 'Annot',
    Subtype: 'Link',
    Rect: [x1, y1, x2, y2],
    Border: [0, 0, 0],
    // Print flag keeps links usable when the PDF is printed to paper.
    F: 4,
  })
  // A link that wraps over several lines is clickable on each line, not on the
  // empty corners of its bounding rectangle.
  if (link.quadPoints?.length) {
    const quads: number[] = []
    for (let index = 0; index < link.quadPoints.length; index += 2) {
      quads.push(
        link.quadPoints[index] * pointsPerPixel,
        pageHeight - link.quadPoints[index + 1] * pointsPerPixel,
      )
    }
    annotation.set(PDFName.of('QuadPoints'), page.doc.context.obj(quads))
  }
  // The comment and the title are the text a reader shows for the link. PDF.js
  // does not report the title of every link, so the retained bytes fill it in.
  const contents = link.contents ?? sourceAnnotations?.annotationText(
    link.pageNumber, 'Link', link.pdfRect, 'Contents', link.sourceId, link.ordinal)
  const title = link.title ?? sourceAnnotations?.annotationText(
    link.pageNumber, 'Link', link.pdfRect, 'T', link.sourceId, link.ordinal)
  if (contents) annotation.set(PDFName.of('Contents'), PDFHexString.fromText(contents))
  if (title) annotation.set(PDFName.of('T'), PDFHexString.fromText(title))
  // The name, subject and other details of the annotation are copied as well.
  // The action and the destination are written by the export itself.
  const details = sourceAnnotations?.annotationDetails(
    page.doc, link.pageNumber, 'Link', link.pdfRect, link.sourceId, link.ordinal)
  for (const [key, value] of details?.entries ?? []) {
    if (key.decodeText() !== 'H') annotation.set(key, value)
  }
  // The highlighting mode only changes the effect while the link is pressed,
  // so keeping it does not paint anything on the page.
  const highlighting = sourceAnnotations?.annotationHighlightingMode(
    link.pageNumber, 'Link', link.pdfRect, link.sourceId, link.ordinal)
  if (highlighting) annotation.set(PDFName.of('H'), PDFName.of(highlighting))
  if (url) {
    annotation.set(PDFName.of('A'),
      page.doc.context.obj({ S: 'URI', URI: PDFString.of(url) }))
  } else if (dest) {
    if (dest.targetPage === link.pageNumber) {
      annotation.set(PDFName.of('Dest'), page.doc.context.obj([
        page.ref,
        PDFName.of(dest.type),
        ...scaledInternalLinkArgs(dest, pointsPerPixel),
      ]))
    } else {
      pending.push({ annotation, dest })
    }
  }
  page.node.addAnnot(page.doc.context.register(annotation))
  return true
}

/**
 * Point the deferred links at the pages of the export. A destination whose
 * target page is not part of the export keeps no action, so the link does
 * not lead nowhere.
 */
function resolvePendingLinks(
  pdf: PDFDocument,
  pending: readonly PendingPdfLink[],
  targets: ReadonlyMap<number, { page: PDFPage; pointsPerPixel: number }>,
): void {
  for (const link of pending) {
    const target = targets.get(link.dest.targetPage)
    if (!target) continue
    link.annotation.set(PDFName.of('Dest'), pdf.context.obj([
      target.page.ref,
      PDFName.of(link.dest.type),
      ...scaledInternalLinkArgs(link.dest, target.pointsPerPixel),
    ]))
  }
}

/** The page a bookmark points at, with the scale of that page. */
interface PdfOutlineTarget {
  page: PDFPage
  pointsPerPixel: number
}

/** One written bookmark and the number of bookmarks below it. */
interface WrittenPdfOutline {
  first: PDFRef
  last: PDFRef
  count: number
}

/**
 * Write one level of the bookmark tree.
 *
 * A bookmark keeps its title, its nesting and its target. An internal
 * destination is written against the page of the export that carries it, and
 * its coordinates are scaled from the user space of the source page.
 */
function writePdfOutlineItems(
  pdf: PDFDocument,
  items: readonly PdfSourceOutline[],
  parent: PDFRef,
  targets: ReadonlyMap<number, PdfOutlineTarget>,
): WrittenPdfOutline | null {
  const written: Array<{ ref: PDFRef; count: number }> = []
  for (const item of items) {
    const dict = pdf.context.obj({})
    const ref = pdf.context.register(dict)
    dict.set(PDFName.of('Parent'), parent)
    dict.set(PDFName.of('Title'), PDFHexString.fromText(item.title || 'Untitled'))
    const target = item.dest ? targets.get(item.dest.targetPage) : undefined
    if (item.dest && target) {
      dict.set(PDFName.of('Dest'), pdf.context.obj([
        target.page.ref,
        PDFName.of(item.dest.type),
        ...scaledInternalLinkArgs(item.dest, target.pointsPerPixel),
      ]))
    } else if (item.url) {
      dict.set(PDFName.of('A'), pdf.context.obj({
        S: 'URI', URI: PDFString.of(item.url),
      }))
    }
    const children = writePdfOutlineItems(pdf, item.items ?? [], ref, targets)
    if (children) {
      dict.set(PDFName.of('First'), children.first)
      dict.set(PDFName.of('Last'), children.last)
      dict.set(PDFName.of('Count'),
        PDFNumber.of(item.closed ? -children.count : children.count))
    }
    // The look of the title of the source is kept, so the panel of bookmarks
    // of the export looks like the panel of the source.
    if (item.color) {
      dict.set(PDFName.of('C'), pdf.context.obj(item.color.map(value =>
        PDFNumber.of(Number(value.toFixed(4))))))
    }
    let style = 0
    if (item.italic) style |= 1
    if (item.bold) style |= 2
    if (style) dict.set(PDFName.of('F'), PDFNumber.of(style))
    written.push({ ref, count: children?.count ?? 0 })
  }
  if (!written.length) return null
  for (let index = 0; index < written.length; index++) {
    const dict = pdf.context.lookup(written[index].ref, PDFDict)
    if (index > 0) dict.set(PDFName.of('Prev'), written[index - 1].ref)
    if (index + 1 < written.length) dict.set(PDFName.of('Next'), written[index + 1].ref)
  }
  const count = written.reduce((sum, entry) => sum + 1 + entry.count, 0)
  return { first: written[0].ref, last: written[written.length - 1].ref, count }
}

/**
 * Write the named destinations of an imported PDF into the exported document.
 *
 * A named destination is a label for a place in the document. Other documents
 * and tools reach it by its name, so the name and its target are written into
 * the name tree of the catalog.
 */
export function writePdfNamedDestinations(
  pdf: PDFDocument,
  destinations: readonly PdfSourceNamedDestination[] | undefined,
  targets: ReadonlyMap<number, PdfOutlineTarget>,
): number {
  if (!destinations?.length) return 0
  const entries: PDFObject[] = []
  for (const entry of destinations) {
    const target = targets.get(entry.dest.targetPage)
    if (!target) continue
    entries.push(PDFString.of(entry.name), pdf.context.obj([
      target.page.ref,
      PDFName.of(entry.dest.type),
      ...scaledInternalLinkArgs(entry.dest, target.pointsPerPixel),
    ]))
  }
  if (!entries.length) return 0
  const names = pdf.catalog.lookupMaybe(PDFName.of('Names'), PDFDict)
  const tree = pdf.context.obj({ Names: pdf.context.obj(entries) })
  if (names) {
    names.set(PDFName.of('Dests'), pdf.context.register(tree))
  } else {
    pdf.catalog.set(PDFName.of('Names'), pdf.context.obj({
      Dests: pdf.context.register(tree),
    }))
  }
  return entries.length / 2
}

/**
 * Write the bookmarks of an imported PDF into the exported document.
 *
 * A bookmark whose target page is not part of the export keeps its title and
 * its children, so the navigation of the document survives even when a
 * destination cannot be mapped.
 */
export function writePdfOutline(
  pdf: PDFDocument,
  outline: readonly PdfSourceOutline[] | undefined,
  targets: ReadonlyMap<number, PdfOutlineTarget>,
): number {
  if (!outline?.length) return 0
  const root = pdf.context.obj({ Type: 'Outlines' })
  const rootRef = pdf.context.register(root)
  const written = writePdfOutlineItems(pdf, outline, rootRef, targets)
  if (!written) return 0
  root.set(PDFName.of('First'), written.first)
  root.set(PDFName.of('Last'), written.last)
  root.set(PDFName.of('Count'), PDFNumber.of(written.count))
  pdf.catalog.set(PDFName.of('Outlines'), rootRef)
  return written.count
}

/** Keep only characters the appearance font can encode, so a stamp never
 * fails export because its comment contains an unsupported script. */
function stampLabelForFont(font: PDFFont, text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return ''
  try {
    font.encodeText(clean)
    return clean
  } catch {
    let filtered = ''
    for (const char of clean) {
      try {
        font.encodeText(char)
        filtered += char
      } catch {
        // Skip glyphs the embedded face does not cover.
      }
    }
    return filtered.trim()
  }
}

function stampFontSize(font: PDFFont, label: string, width: number, height: number): number {
  if (!label) return 0
  let size = Math.max(3, Math.min(48, height * 0.42, width * 0.22))
  const maxWidth = Math.max(1, width - Math.max(8, width * 0.12))
  while (size > 3 && font.widthOfTextAtSize(label, size) > maxWidth) size -= 0.5
  return size
}

/** Write a recovered stamp as a real Stamp annotation. The generated
 * appearance keeps the source color and label when the native layer is shown;
 * the original stamp remains in the visual reference while it is hidden. */
async function addStampAnnotation(
  pdf: PDFDocument,
  page: PDFPage,
  stamp: PdfStampSource,
  pageHeight: number,
  pointsPerPixel: number,
  groupRef: PDFRef | undefined,
  fonts: PdfFontProvider,
  sourceAnnotations: PdfSourceIndex | null,
  unchanged: boolean,
  formActions: boolean,
): Promise<boolean> {
  const { bounds } = stamp
  const x1 = bounds.x * pointsPerPixel
  const y1 = pageHeight - (bounds.top + bounds.height) * pointsPerPixel
  const width = bounds.width * pointsPerPixel
  const height = bounds.height * pointsPerPixel
  if (!(width > 0 && height > 0)) return false

  const font = await fonts.get('sans', 'bold')
  const label = stampLabelForFont(font, stamp.label)
  const fontSize = stampFontSize(font, label, width, height)
  const margin = Math.max(1.5, Math.min(width, height) * 0.07)
  const borderWidth = Math.max(0.6, Math.min(2.4, Math.min(width, height) * 0.035))
  const operators: PDFOperator[] = [
    ...drawRectangle({
      x: margin, y: margin, width: Math.max(0, width - margin * 2),
      height: Math.max(0, height - margin * 2),
      borderColor: stamp.color, borderWidth,
      color: undefined, rotate: degrees(0), xSkew: degrees(0), ySkew: degrees(0),
    }),
    ...drawRectangle({
      x: margin + borderWidth * 1.8, y: margin + borderWidth * 1.8,
      width: Math.max(0, width - (margin + borderWidth * 1.8) * 2),
      height: Math.max(0, height - (margin + borderWidth * 1.8) * 2),
      borderColor: stamp.color, borderWidth: Math.max(0.4, borderWidth * 0.55),
      color: undefined, rotate: degrees(0), xSkew: degrees(0), ySkew: degrees(0),
    }),
  ]
  if (label && fontSize >= 3) {
    const textWidth = font.widthOfTextAtSize(label, fontSize)
    operators.push(...drawText(font.encodeText(label), {
      x: Math.max(margin, (width - textWidth) / 2),
      y: Math.max(margin, (height - fontSize) / 2 + fontSize * 0.18),
      size: fontSize, font: font.name, color: stamp.color,
      rotate: degrees(0), xSkew: degrees(0), ySkew: degrees(0),
    }))
  }
  const appearance = pdf.context.formXObject(operators, {
    BBox: [0, 0, width, height],
    Matrix: [1, 0, 0, 1, 0, 0],
    Resources: { Font: { [font.name]: font.ref } },
  })
  // The original stamp appearance is preferred, so a custom stamp survives. A
  // stamp the user changed is drawn by the export instead, so the stamp of the
  // source does not show through the new one.
  const original = unchanged
    ? sourceAnnotationAppearances(
        sourceAnnotations, pdf, stamp.pageNumber, 'Stamp', stamp.pdfRect,
        stamp.sourceId, stamp.ordinal)
    : null
  const annotation = pdf.context.obj({
    Type: 'Annot',
    Subtype: 'Stamp',
    Rect: [x1, y1, x1 + width, y1 + height],
    Border: [0, 0, 0],
    F: 4,
    C: [stamp.color.red, stamp.color.green, stamp.color.blue],
    Contents: PDFHexString.fromText(stamp.contents),
    AP: original ?? { N: pdf.context.register(appearance) },
  })
  copySourceAnnotationDetails(annotation, sourceAnnotations, pdf,
    stamp.pageNumber, 'Stamp', stamp.pdfRect, unchanged, unchanged, formActions,
    stamp.sourceId, stamp.ordinal)
  if (stamp.author) {
    annotation.set(PDFName.of('T'), PDFHexString.fromText(stamp.author))
  }
  if (stamp.stampName) annotation.set(PDFName.of('Name'), PDFName.of(stamp.stampName))
  if (stamp.modificationDate) {
    annotation.set(PDFName.of('M'), PDFString.of(stamp.modificationDate))
  }
  if (stamp.creationDate) {
    annotation.set(PDFName.of('CreationDate'), PDFString.of(stamp.creationDate))
  }
  if (stamp.opacity < 1) annotation.set(PDFName.of('CA'), pdf.context.obj(stamp.opacity))
  if (groupRef) annotation.set(PDFName.of('OC'), groupRef)
  page.node.addAnnot(pdf.context.register(annotation))
  return true
}

interface PdfFreeTextSource {
  bounds: TextFieldBounds
  contents: string
  author?: string
  color: ReturnType<typeof rgb>
  colorAlpha: number
  /** Source page number (1-based), used to find the original annotation. */
  pageNumber: number
  /** Rectangle of the annotation in the user space of the source PDF. */
  pdfRect: number[] | null
  /** Stable identity of the source annotation. */
  sourceId?: string
  /** Geometry fallback ordinal of the source annotation. */
  ordinal?: number
}

/**
 * Recovered free-text annotations are hidden text layers. They are written as
 * real FreeText annotations, so the note stays an editable comment in PDF
 * editors instead of becoming plain page text.
 */
function pdfFreeTextSource(layer: Layer): PdfFreeTextSource | null {
  const source = layer.pdfSource
  if (!source || source.sourceFormat !== 'pdf' ||
      source.editableObject !== 'annotationFreeText') return null
  const rawRect = source.sourceWidgetRect
  if (!Array.isArray(rawRect) || rawRect.length !== 4 ||
      !rawRect.every(value => typeof value === 'number' && Number.isFinite(value))) return null
  const [x, y, width, height] = rawRect as number[]
  if (!(width >= 0.5 && height >= 0.5 && width <= 4096 && height <= 4096)) return null
  // A note the user moved keeps its size and follows the text of the layer.
  const spec = layer.text
  const importedX = Number(source.sourceTextX)
  const importedY = Number(source.sourceTextY)
  const offsetX = spec && Number.isFinite(importedX) ? spec.x - importedX : 0
  const offsetY = spec && Number.isFinite(importedY) ? spec.y - importedY : 0
  const contents = typeof source.sourceContents === 'string' ? source.sourceContents : ''
  if (!contents.trim()) return null
  const requested = typeof source.sourceColor === 'string' ? source.sourceColor : '#000000'
  const parsed = parsePdfColor(requested) ?? { color: rgb(0, 0, 0), alpha: 1 }
  const author = typeof source.sourceTitle === 'string'
    ? source.sourceTitle.replace(/\s+/g, ' ').trim().slice(0, 2000) || undefined
    : undefined
  const pageNumber = pdfSourcePageNumberForExport(source)
  if (pageNumber === null) return null
  return {
    bounds: { x: x + offsetX, top: y + offsetY, width, height },
    contents: contents.slice(0, 5000),
    author,
    color: parsed.color,
    colorAlpha: parsed.alpha,
    pageNumber,
    pdfRect: pdfSourceRect(source),
    ...pdfSourceAnnotationIdentity(source),
  }
}

/** Write a recovered free-text annotation with a generated text appearance. */
function addFreeTextAnnotation(
  pdf: PDFDocument,
  page: PDFPage,
  freeText: PdfFreeTextSource,
  layout: StructuredTextLayout,
  pageHeight: number,
  pointsPerPixel: number,
  groupRef: PDFRef | undefined,
  opacity: number,
  sourceAnnotations: PdfSourceIndex | null,
  formActions: boolean,
  unchanged: boolean,
): boolean {
  const { bounds } = freeText
  const x1 = bounds.x * pointsPerPixel
  const y1 = pageHeight - (bounds.top + bounds.height) * pointsPerPixel
  const width = bounds.width * pointsPerPixel
  const height = bounds.height * pointsPerPixel
  if (!(width > 0 && height > 0)) return false
  const fontResource = { [layout.font.name]: layout.font.ref }
  const appearance = pdf.context.formXObject(
    textFieldAppearanceOperators(layout, bounds, pageHeight, pointsPerPixel),
    {
      BBox: [0, 0, width, height],
      Matrix: [1, 0, 0, 1, 0, 0],
      Resources: { Font: fontResource },
    },
  )
  // The appearance of the source is preferred, so the exact face and the exact
  // place of the words of the imported note survive. A note the user changed is
  // drawn by the export instead.
  const original = unchanged
    ? sourceAnnotationAppearances(
        sourceAnnotations, pdf, freeText.pageNumber, 'FreeText', freeText.pdfRect,
        freeText.sourceId, freeText.ordinal)
    : null
  const annotation = pdf.context.obj({
    Type: 'Annot',
    Subtype: 'FreeText',
    Rect: [x1, y1, x1 + width, y1 + height],
    Border: [0, 0, 0],
    F: 4,
    C: [freeText.color.red, freeText.color.green, freeText.color.blue],
    DA: `${setFillingColor(layout.fill.color)} ${PDFName.of(layout.font.name).toString()} ${num(layout.sizePdf)} Tf`,
    AP: original ?? { N: pdf.context.register(appearance) },
    Resources: { Font: fontResource },
  })
  annotation.set(PDFName.of('Contents'), PDFHexString.fromText(freeText.contents))
  if (freeText.author) {
    annotation.set(PDFName.of('T'), PDFHexString.fromText(freeText.author))
  }
  // `/Q` names the justification of the text in the box of the annotation. The
  // appearance of the source holds the words where the source put them, so its
  // justification is kept. Otherwise the export draws the text itself, and the
  // justification of the layer is written instead.
  const sourceJustification = sourceAnnotations?.justification(
    freeText.pageNumber, 'FreeText', freeText.pdfRect,
    freeText.sourceId, freeText.ordinal) ?? null
  const align = layout.spec.align
  const justification = original && sourceJustification !== null
    ? sourceJustification
    : align === 'center' ? 1 : align === 'right' ? 2 : 0
  annotation.set(PDFName.of('Q'), PDFNumber.of(justification))
  // A callout points at a place on the page. The line is copied from the
  // source and mapped onto the page of the export, so it keeps its place.
  const callout = sourceAnnotations?.callout(
    freeText.pageNumber, 'FreeText', freeText.pdfRect,
    page.getWidth(), page.getHeight(), freeText.sourceId, freeText.ordinal) ?? null
  if (callout) {
    annotation.set(PDFName.of('CL'), pdf.context.obj(callout))
  }
  // The border, the opacity and the interior colour of the source still
  // describe the annotation, so they are kept. The appearance state only
  // exists when the appearance of the source is used.
  copySourceAnnotationDetails(annotation, sourceAnnotations, pdf,
    freeText.pageNumber, 'FreeText', freeText.pdfRect, unchanged, true, formActions,
    freeText.sourceId, freeText.ordinal)
  // A callout without a line would confuse a reader, so the intent of the
  // source is only kept when its line could be mapped onto the page.
  if (!callout) {
    const intent = annotation.lookupMaybe(PDFName.of('IT'), PDFName)
    if (intent && /Callout/.test(intent.decodeText())) {
      annotation.delete(PDFName.of('IT'))
    }
  }
  if (opacity < 1) annotation.set(PDFName.of('CA'), pdf.context.obj(opacity))
  if (groupRef) annotation.set(PDFName.of('OC'), groupRef)
  page.node.addAnnot(pdf.context.register(annotation))
  return true
}

const PDF_DRAWING_SUBTYPES = new Set([
  'Ink', 'Line', 'Square', 'Circle', 'PolyLine', 'Polygon',
])

type PdfDrawingSubtype =
  | 'Ink' | 'Line' | 'Square' | 'Circle' | 'PolyLine' | 'Polygon'

interface PdfDrawingSource {
  subtype: PdfDrawingSubtype
  /** Canvas-space points (Y grows down). */
  points: Array<{ x: number; y: number }>
  /** Bezier control offsets relative to each point. */
  controls: Array<{ inX: number; inY: number; outX: number; outY: number }>
  closed: boolean
  stroke: PdfColor | null
  fill: PdfColor | null
  strokeWidth: number
  /** Opacity of the mark of the layer, between 0 and 1. */
  markOpacity: number
  contents: string
  author?: string
  /** Source page number (1-based), used to find the original appearance. */
  pageNumber: number
  /** Rectangle of the annotation in the user space of the source PDF. */
  pdfRect: number[] | null
  /** Stable identity of the source annotation. */
  sourceId?: string
  /** Geometry fallback ordinal of the source annotation. */
  ordinal?: number
}

/**
 * Recovered ink and geometric annotations are stored as hidden vector paths.
 * They are written back as real PDF annotations, so the marks stay editable
 * objects in PDF readers instead of becoming plain page graphics.
 */
function pdfDrawingSource(layer: Layer): PdfDrawingSource | null {
  const source = layer.pdfSource
  if (!source || source.sourceFormat !== 'pdf') return null
  const kind = source.editableObject
  if (kind !== 'annotationInk' && kind !== 'annotationShape') return null
  const subtype = typeof source.sourceAnnotationSubtype === 'string'
    ? source.sourceAnnotationSubtype : ''
  if (!PDF_DRAWING_SUBTYPES.has(subtype)) return null
  const spec = layer.shape
  if (!spec || spec.shape !== 'path' || !spec.pathAnchors?.length) return null
  if (spec.pathAnchors.length > 4000) return null
  const points: Array<{ x: number; y: number }> = []
  const controls: Array<{ inX: number; inY: number; outX: number; outY: number }> = []
  for (const anchor of spec.pathAnchors) {
    if (!Number.isFinite(anchor.x) || !Number.isFinite(anchor.y)) return null
    points.push({ x: anchor.x, y: anchor.y })
    controls.push({
      inX: Number.isFinite(anchor.inX) ? anchor.inX : 0,
      inY: Number.isFinite(anchor.inY) ? anchor.inY : 0,
      outX: Number.isFinite(anchor.outX) ? anchor.outX : 0,
      outY: Number.isFinite(anchor.outY) ? anchor.outY : 0,
    })
  }
  if (subtype === 'Line') {
    if (points.length < 2) return null
  } else if (subtype !== 'Square' && subtype !== 'Circle' && points.length < 2) {
    return null
  }
  const strokeValue = spec.stroke && !isNoColor(spec.stroke)
    ? spec.stroke
    : typeof source.sourceColor === 'string' ? source.sourceColor : ''
  const stroke = strokeValue ? parsePdfColor(strokeValue) : null
  const fillValue = spec.fill && !isNoColor(spec.fill)
    ? spec.fill
    : typeof source.sourceInteriorColor === 'string' ? source.sourceInteriorColor : ''
  const fill = fillValue ? parsePdfColor(fillValue) : null
  if (!stroke && !fill) return null
  const rawWidth = Number(spec.strokeWidth ?? source.sourceStrokeWidth ?? 1)
  const strokeWidth = Number.isFinite(rawWidth) ? Math.max(0, Math.min(64, rawWidth)) : 1
  // The mark of the layer carries the opacity of the source, so the constant
  // opacity of the annotation keeps it.
  const rawOpacity = Number(spec.pathClosed === true
    ? spec.fillOpacity ?? 100
    : spec.strokeOpacity ?? 100)
  const markOpacity = Number.isFinite(rawOpacity)
    ? Math.max(0, Math.min(1, rawOpacity / 100))
    : 1
  const contents = typeof source.sourceContents === 'string'
    ? source.sourceContents.replace(/\s+/g, ' ').trim().slice(0, 5000) : ''
  const author = typeof source.sourceTitle === 'string'
    ? source.sourceTitle.replace(/\s+/g, ' ').trim().slice(0, 2000) || undefined
    : undefined
  const pageNumber = pdfSourcePageNumberForExport(source)
  if (pageNumber === null) return null
  return {
    subtype: subtype as PdfDrawingSubtype,
    points, controls,
    closed: spec.pathClosed === true,
    stroke, fill, strokeWidth, markOpacity, contents, author,
    pageNumber,
    pdfRect: Array.isArray(source.sourcePdfRect) &&
      source.sourcePdfRect.length === 4 &&
      source.sourcePdfRect.every(value => typeof value === 'number' && Number.isFinite(value))
      ? (source.sourcePdfRect as number[]).slice()
      : null,
    ...pdfSourceAnnotationIdentity(source),
  }
}

/**
 * Write an ink or geometric annotation. The recovered geometry is written both
 * as the annotation entries (`/InkList`, `/L`, `/Vertices`, `/Rect`) and as a
 * generated appearance, so readers show the original marks and editors can
 * still move or restyle them.
 */
function addDrawingAnnotation(
  pdf: PDFDocument,
  page: PDFPage,
  drawing: PdfDrawingSource,
  pageHeight: number,
  pointsPerPixel: number,
  groupRef: PDFRef | undefined,
  opacity: number,
  sourceAnnotations: PdfSourceIndex | null,
  unchanged: boolean,
  formActions: boolean,
): boolean {
  const { points, controls } = drawing
  if (points.length < 2) return false
  const pdfPoints = points.map(point => ({
    x: point.x * pointsPerPixel,
    y: pageHeight - point.y * pointsPerPixel,
  }))
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const point of pdfPoints) {
    if (point.x < minX) minX = point.x
    if (point.x > maxX) maxX = point.x
    if (point.y < minY) minY = point.y
    if (point.y > maxY) maxY = point.y
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY) ||
      !Number.isFinite(maxX) || !Number.isFinite(maxY)) return false
  const lineWidth = Math.max(0.1, drawing.strokeWidth * pointsPerPixel)
  // The stroke is centered on the path, so the rectangle keeps room for it.
  const pad = lineWidth / 2
  const rectX = minX - pad
  const rectY = minY - pad
  // Readers ignore a border wider than half the annotation box, so thin
  // annotations keep a box that is a little wider than twice the stroke.
  const minSize = lineWidth * 2 + 0.05
  const rectWidth = Math.max(minSize, maxX - minX + pad * 2)
  const rectHeight = Math.max(minSize, maxY - minY + pad * 2)

  const operators: PDFOperator[] = [pushGraphicsState()]
  operators.push(setLineWidth(lineWidth))
  if (drawing.stroke) {
    operators.push(setStrokingRgbColor(
      drawing.stroke.color.red, drawing.stroke.color.green, drawing.stroke.color.blue))
  }
  if (drawing.fill) operators.push(setFillingColor(drawing.fill.color))
  const first = pdfPoints[0]
  operators.push(moveTo(first.x - rectX, first.y - rectY))
  for (let index = 1; index < pdfPoints.length; index++) {
    const previous = controls[index - 1]
    const current = controls[index]
    const curved = previous.outX !== 0 || previous.outY !== 0 ||
      current.inX !== 0 || current.inY !== 0
    const target = pdfPoints[index]
    if (curved) {
      const start = pdfPoints[index - 1]
      operators.push(appendBezierCurve(
        start.x - rectX + previous.outX * pointsPerPixel,
        start.y - rectY - previous.outY * pointsPerPixel,
        target.x - rectX + current.inX * pointsPerPixel,
        target.y - rectY - current.inY * pointsPerPixel,
        target.x - rectX,
        target.y - rectY,
      ))
    } else {
      operators.push(lineTo(target.x - rectX, target.y - rectY))
    }
  }
  if (drawing.closed) operators.push(closePath())
  if (drawing.fill && drawing.stroke) operators.push(fillAndStroke())
  else if (drawing.fill) operators.push(fillPath())
  else operators.push(stroke())
  operators.push(popGraphicsState())

  const appearance = pdf.context.formXObject(operators, {
    BBox: [0, 0, rectWidth, rectHeight],
    Matrix: [1, 0, 0, 1, 0, 0],
  })
  const strokeColor = drawing.stroke?.color ?? rgb(0, 0, 0)
  // The original mark is preferred, so the exact strokes of the imported
  // document survive the export. A stroke the user changed is drawn by the
  // export instead, so the mark of the source does not show through the
  // new one.
  const original = unchanged && sourceAppearanceFitsMark(
    sourceAnnotations, drawing.pageNumber, drawing.subtype, drawing.pdfRect,
    drawing.sourceId, drawing.ordinal)
    ? sourceAnnotationAppearances(
        sourceAnnotations, pdf, drawing.pageNumber, drawing.subtype, drawing.pdfRect,
        drawing.sourceId, drawing.ordinal)
    : null
  const annotation = pdf.context.obj({
    Type: 'Annot',
    Subtype: drawing.subtype,
    Rect: [rectX, rectY, rectX + rectWidth, rectY + rectHeight],
    Border: [0, 0, 0],
    F: 4,
    C: [strokeColor.red, strokeColor.green, strokeColor.blue],
    AP: original ?? { N: pdf.context.register(appearance) },
  })
  if (drawing.fill) {
    annotation.set(PDFName.of('IC'), pdf.context.obj([
      drawing.fill.color.red, drawing.fill.color.green, drawing.fill.color.blue,
    ]))
  }
  if (drawing.stroke) {
    // A solid border is written without a dash array: readers treat `/D [0]`
    // as "no border" and would drop the stroke width.
    annotation.set(PDFName.of('BS'), pdf.context.obj({
      Type: 'Border', W: lineWidth, S: 'S',
    }))
  }
  if (drawing.subtype === 'Ink') {
    const inkList: number[] = []
    for (const point of pdfPoints) inkList.push(point.x, point.y)
    annotation.set(PDFName.of('InkList'), pdf.context.obj([[...inkList]]))
  } else if (drawing.subtype === 'Line') {
    const start = pdfPoints[0]
    const end = pdfPoints[1]
    annotation.set(PDFName.of('L'), pdf.context.obj([
      start.x, start.y, end.x, end.y,
    ]))
  } else if (drawing.subtype === 'PolyLine' || drawing.subtype === 'Polygon') {
    const vertices: number[] = []
    for (const point of pdfPoints) vertices.push(point.x, point.y)
    annotation.set(PDFName.of('Vertices'), pdf.context.obj(vertices))
  }
  if (drawing.contents) {
    annotation.set(PDFName.of('Contents'), PDFHexString.fromText(drawing.contents))
  }
  if (drawing.author) {
    annotation.set(PDFName.of('T'), PDFHexString.fromText(drawing.author))
  }
  // The mark of the layer carries the opacity of the source, so the constant
  // opacity of the annotation keeps the mark as faint as it was.
  const alpha = opacity * drawing.markOpacity
  if (alpha < 1) annotation.set(PDFName.of('CA'), pdf.context.obj(alpha))
  // The details of the source are copied last, so the border, the opacity and
  // the interior colour of an unchanged mark win over the ones of the export.
  copySourceAnnotationDetails(annotation, sourceAnnotations, pdf,
    drawing.pageNumber, drawing.subtype, drawing.pdfRect, unchanged, unchanged,
    formActions, drawing.sourceId, drawing.ordinal)
  if (groupRef) annotation.set(PDFName.of('OC'), groupRef)
  page.node.addAnnot(pdf.context.register(annotation))
  return true
}

interface PdfNoteSource {
  bounds: TextFieldBounds
  contents: string
  author?: string
  color: ReturnType<typeof rgb>
  colorAlpha: number
  icon: string
  modificationDate?: string
  creationDate?: string
  /** Source page number (1-based), used to find the original appearance. */
  pageNumber: number
  /** Rectangle of the annotation in the user space of the source PDF. */
  pdfRect: number[] | null
  /** Stable identity of the source annotation. */
  sourceId?: string
  /** Geometry fallback ordinal of the source annotation. */
  ordinal?: number
}

const PDF_NOTE_ICONS = [
  'Comment', 'Key', 'Note', 'Help', 'NewParagraph', 'Paragraph', 'Insert',
] as const

function pdfNoteIcon(value: unknown): string {
  if (typeof value !== 'string') return 'Note'
  return PDF_NOTE_ICONS.find(name => name.toLowerCase() === value.toLowerCase()) ?? 'Note'
}

/**
 * Recovered notes are hidden compact placeholders. They are written as real
 * Text annotations with a generated icon appearance so the comment, author,
 * color and dates survive structured export.
 */
function pdfNoteSource(layer: Layer): PdfNoteSource | null {
  const source = layer.pdfSource
  if (!source || source.sourceFormat !== 'pdf' ||
      source.editableObject !== 'annotationNote') return null
  let bounds: TextFieldBounds | undefined
  if (layer.shape) {
    const shape = layer.shape
    const width = Math.abs(shape.w), height = Math.abs(shape.h)
    if (width >= 3 && height >= 3 && width <= 2048 && height <= 2048) {
      bounds = { x: Math.min(shape.x, shape.x + shape.w),
        top: Math.min(shape.y, shape.y + shape.h), width, height }
    }
  }
  const rawRect = source.sourceWidgetRect
  if (!bounds && Array.isArray(rawRect) && rawRect.length === 4 &&
      rawRect.every(value => typeof value === 'number' && Number.isFinite(value))) {
    const [x, y, width, height] = rawRect as number[]
    if (width >= 3 && height >= 3 && width <= 2048 && height <= 2048) {
      bounds = { x, top: y, width, height }
    }
  }
  if (!bounds) return null
  const contents = typeof source.sourceContents === 'string'
    ? source.sourceContents.replace(/\s+/g, ' ').trim().slice(0, 5000)
    : ''
  const title = typeof source.sourceTitle === 'string'
    ? source.sourceTitle.replace(/\s+/g, ' ').trim().slice(0, 2000)
    : ''
  const color = parsePdfColor(typeof source.sourceColor === 'string'
    ? source.sourceColor : '#ffff00') ?? {
    color: rgb(1, 1, 0), alpha: 1,
  }
  const modificationDate = typeof source.sourceModificationDate === 'string' &&
    /^D:[0-9+\-Z:.']{1,60}$/.test(source.sourceModificationDate)
    ? source.sourceModificationDate : undefined
  const creationDate = typeof source.sourceCreationDate === 'string' &&
    /^D:[0-9+\-Z:.']{1,60}$/.test(source.sourceCreationDate)
    ? source.sourceCreationDate : undefined
  const pageNumber = pdfSourcePageNumberForExport(source)
  if (pageNumber === null) return null
  return {
    bounds, contents, author: title || undefined,
    color: color.color, colorAlpha: color.alpha, icon: pdfNoteIcon(source.sourceIcon),
    modificationDate, creationDate,
    pageNumber,
    pdfRect: Array.isArray(source.sourcePdfRect) &&
      source.sourcePdfRect.length === 4 &&
      source.sourcePdfRect.every(value => typeof value === 'number' && Number.isFinite(value))
      ? (source.sourcePdfRect as number[]).slice()
      : null,
    ...pdfSourceAnnotationIdentity(source),
  }
}

/** Draw a small note icon in a generated appearance stream. */
function noteAppearanceOperators(
  width: number, height: number, color: ReturnType<typeof rgb>,
): PDFOperator[] {
  const size = Math.min(width, height)
  const fold = Math.max(2, size * 0.3)
  const border = Math.max(0.6, Math.min(2, size * 0.06))
  const dark = rgb(0.15, 0.15, 0.15)
  const paper = rgb(1, 1, 1)
  const lineColor = rgb(0.25, 0.25, 0.25)
  const inset = Math.max(2, size * 0.16)
  const lineHeight = Math.max(0.6, size * 0.07)
  const operators = [
    ...drawRectangle({
      x: 0, y: 0, width, height, color, borderColor: dark, borderWidth: border,
      rotate: degrees(0), xSkew: degrees(0), ySkew: degrees(0),
    }),
    ...drawRectangle({
      x: Math.max(0, width - fold), y: Math.max(0, height - fold),
      width: fold, height: fold, color: paper, borderColor: dark,
      borderWidth: Math.max(0.4, border * 0.6),
      rotate: degrees(0), xSkew: degrees(0), ySkew: degrees(0),
    }),
  ]
  for (let index = 0; index < 3; index++) {
    const lineWidth = Math.max(1, width - inset * 2 -
      (index === 2 ? Math.max(2, size * 0.3) : 0))
    operators.push(...drawRectangle({
      x: inset, y: height * (0.18 + index * 0.18),
      width: lineWidth, height: lineHeight,
      color: lineColor, borderColor: undefined, borderWidth: 0,
      rotate: degrees(0), xSkew: degrees(0), ySkew: degrees(0),
    }))
  }
  return operators
}

function addNoteAnnotation(
  pdf: PDFDocument,
  page: PDFPage,
  note: PdfNoteSource,
  pageHeight: number,
  pointsPerPixel: number,
  groupRef: PDFRef | undefined,
  opacity: number,
  sourceAnnotations: PdfSourceIndex | null,
  unchanged: boolean,
  formActions: boolean,
): boolean {
  const { bounds } = note
  const x1 = bounds.x * pointsPerPixel
  const y1 = pageHeight - (bounds.top + bounds.height) * pointsPerPixel
  const width = bounds.width * pointsPerPixel
  const height = bounds.height * pointsPerPixel
  if (!(width > 0 && height > 0)) return false
  const appearance = pdf.context.formXObject(
    noteAppearanceOperators(width, height, note.color),
    { BBox: [0, 0, width, height], Matrix: [1, 0, 0, 1, 0, 0] },
  )
  // The original note icon is preferred, so a custom icon survives. A note the
  // user changed is drawn by the export instead, so the icon of the source
  // does not show through the new one.
  const original = unchanged
    ? sourceAnnotationAppearances(
        sourceAnnotations, pdf, note.pageNumber, 'Text', note.pdfRect,
        note.sourceId, note.ordinal)
    : null
  const annotation = pdf.context.obj({
    Type: 'Annot',
    Subtype: 'Text',
    Name: note.icon,
    Rect: [x1, y1, x1 + width, y1 + height],
    Border: [0, 0, 0],
    F: 4,
    C: [note.color.red, note.color.green, note.color.blue],
    AP: original ?? { N: pdf.context.register(appearance) },
  })
  copySourceAnnotationDetails(annotation, sourceAnnotations, pdf,
    note.pageNumber, 'Text', note.pdfRect, unchanged, unchanged, formActions,
    note.sourceId, note.ordinal)
  if (note.contents) {
    annotation.set(PDFName.of('Contents'), PDFHexString.fromText(note.contents))
  }
  if (note.author) {
    annotation.set(PDFName.of('T'), PDFHexString.fromText(note.author))
  }
  if (note.modificationDate) {
    annotation.set(PDFName.of('M'), PDFString.of(note.modificationDate))
  }
  if (note.creationDate) {
    annotation.set(PDFName.of('CreationDate'), PDFString.of(note.creationDate))
  }
  if (opacity < 1) annotation.set(PDFName.of('CA'), pdf.context.obj(opacity))
  if (groupRef) annotation.set(PDFName.of('OC'), groupRef)
  const ref = pdf.context.register(annotation)
  page.node.addAnnot(ref)
  // The comment of a note lives in a pop-up window. The window is copied from
  // the source, so the note opens the same way it did in the imported
  // document.
  const popup = sourceAnnotations?.popup(pdf, note.pageNumber, 'Text', note.pdfRect,
    page.getWidth(), page.getHeight(), note.sourceId, note.ordinal) ?? null
  if (popup) {
    popup.dict.set(PDFName.of('Parent'), ref)
    popup.dict.set(PDFName.of('P'), page.ref)
    page.node.addAnnot(popup.ref)
  }
  return true
}

/** The paperclip of an imported attachment. */
interface PdfAttachmentSource {
  bounds: TextFieldBounds
  fileName: string
  description?: string
  icon: string
  /** Colour of the paperclip of the source. */
  color: ReturnType<typeof rgb> | null
  /** Source page number (1-based), used to find the original file. */
  pageNumber: number
  /** Rectangle of the annotation in the user space of the source PDF. */
  pdfRect: number[] | null
  /** Stable identity of the source annotation. */
  sourceId?: string
  /** Geometry fallback ordinal of the source annotation. */
  ordinal?: number
}

/**
 * Recovered paperclips are hidden shape placeholders. They are written as real
 * FileAttachment annotations whose file is copied from the source document, so
 * the attachment of the imported page survives the export.
 */
function pdfAttachmentSource(layer: Layer): PdfAttachmentSource | null {
  const source = layer.pdfSource
  if (!source || source.sourceFormat !== 'pdf' ||
      source.editableObject !== 'annotationFileAttachment') return null
  let bounds: TextFieldBounds | undefined
  if (layer.shape) {
    const shape = layer.shape
    const width = Math.abs(shape.w), height = Math.abs(shape.h)
    if (width >= 3 && height >= 3 && width <= 2048 && height <= 2048) {
      bounds = { x: Math.min(shape.x, shape.x + shape.w),
        top: Math.min(shape.y, shape.y + shape.h), width, height }
    }
  }
  const rawRect = source.sourceWidgetRect
  if (!bounds && Array.isArray(rawRect) && rawRect.length === 4 &&
      rawRect.every(value => typeof value === 'number' && Number.isFinite(value))) {
    const [x, y, width, height] = rawRect as number[]
    if (width >= 3 && height >= 3 && width <= 2048 && height <= 2048) {
      bounds = { x, top: y, width, height }
    }
  }
  if (!bounds) return null
  const fileName = typeof source.sourceFileName === 'string'
    ? source.sourceFileName.replace(/[\\/]/g, '/').slice(0, 200)
    : ''
  const description = typeof source.sourceFileDescription === 'string'
    ? source.sourceFileDescription.replace(/\s+/g, ' ').trim().slice(0, 500)
    : ''
  const icon = typeof source.sourceIcon === 'string' && source.sourceIcon.trim()
    ? source.sourceIcon.trim().slice(0, 64) : 'PushPin'
  const color = parsePdfColor(typeof source.sourceColor === 'string'
    ? source.sourceColor : '')?.color ?? null
  const pageNumber = pdfSourcePageNumberForExport(source)
  if (pageNumber === null) return null
  return {
    bounds, fileName, description: description || undefined, icon, color,
    pageNumber,
    pdfRect: Array.isArray(source.sourcePdfRect) &&
      source.sourcePdfRect.length === 4 &&
      source.sourcePdfRect.every(value => typeof value === 'number' && Number.isFinite(value))
      ? (source.sourcePdfRect as number[]).slice()
      : null,
    ...pdfSourceAnnotationIdentity(source),
  }
}

/**
 * Write a paperclip annotation with the file of the source document.
 *
 * The file specification points at the embedded file, so the file itself is
 * copied into the export as well.
 */
function addFileAttachmentAnnotation(
  pdf: PDFDocument,
  page: PDFPage,
  attachment: PdfAttachmentSource,
  pageHeight: number,
  pointsPerPixel: number,
  groupRef: PDFRef | undefined,
  sourceIndex: PdfSourceIndex | null,
  formActions: boolean,
): boolean {
  const { bounds } = attachment
  const x1 = bounds.x * pointsPerPixel
  const y1 = pageHeight - (bounds.top + bounds.height) * pointsPerPixel
  const width = bounds.width * pointsPerPixel
  const height = bounds.height * pointsPerPixel
  if (!(width > 0 && height > 0)) return false
  const file = sourceIndex?.fileSpec(
    pdf, attachment.pageNumber, 'FileAttachment', attachment.pdfRect,
    attachment.sourceId, attachment.ordinal) ?? null
  if (!file) return false
  const annotation = pdf.context.obj({
    Type: 'Annot',
    Subtype: 'FileAttachment',
    Name: attachment.icon,
    Rect: [x1, y1, x1 + width, y1 + height],
    Border: [0, 0, 0],
    F: 4,
    FS: file,
    ...(attachment.color
      ? { C: [attachment.color.red, attachment.color.green, attachment.color.blue] }
      : {}),
  })
  copySourceAnnotationDetails(annotation, sourceIndex, pdf,
    attachment.pageNumber, 'FileAttachment', attachment.pdfRect, true, true,
    formActions, attachment.sourceId, attachment.ordinal)
  if (attachment.description) {
    annotation.set(PDFName.of('Contents'), PDFHexString.fromText(attachment.description))
  }
  const appearance = sourceIndex?.appearance(
    pdf, attachment.pageNumber, 'FileAttachment', attachment.pdfRect,
    attachment.sourceId, attachment.ordinal)
  if (appearance) {
    annotation.set(PDFName.of('AP'), pdf.context.obj({ N: appearance }))
  }
  if (groupRef) annotation.set(PDFName.of('OC'), groupRef)
  page.node.addAnnot(pdf.context.register(annotation))
  return true
}

interface PdfMarkupSource {
  bounds: TextFieldBounds
  subtype: 'Highlight' | 'Underline' | 'StrikeOut' | 'Squiggly'
  color: ReturnType<typeof rgb>
  colorAlpha: number
  contents: string
  author?: string
  commentKey: string
  modificationDate?: string
  creationDate?: string
  /** Source page number (1-based), used to find the original appearance. */
  pageNumber: number
  /** Rectangle of the annotation in the user space of the source PDF. */
  pdfRect: number[] | null
  /** Stable identity of the source annotation. */
  sourceId?: string
  /** Geometry fallback ordinal of the source annotation. */
  ordinal?: number
}

const PDF_MARKUP_SUBTYPES = new Set(['Highlight', 'Underline', 'StrikeOut', 'Squiggly'])

/**
 * Recovered text markup is stored as hidden shape strips. They are written
 * back as real markup annotations with a generated appearance, so comments,
 * authors, dates and the original annotation type survive structured export.
 * Each quad becomes its own annotation; only the first visible quad carries
 * the shared comment.
 */
function pdfMarkupSource(layer: Layer): PdfMarkupSource | null {
  const source = layer.pdfSource
  if (!source || source.sourceFormat !== 'pdf' ||
      source.editableObject !== 'annotationMarkup') return null
  const subtype = source.sourceAnnotationSubtype
  if (typeof subtype !== 'string' || !PDF_MARKUP_SUBTYPES.has(subtype)) return null
  let bounds: TextFieldBounds | undefined
  if (layer.shape) {
    const shape = layer.shape
    const width = Math.abs(shape.w), height = Math.abs(shape.h)
    if (width >= 0.5 && height >= 0.5 && width <= 4096 && height <= 4096) {
      bounds = { x: Math.min(shape.x, shape.x + shape.w),
        top: Math.min(shape.y, shape.y + shape.h), width, height }
    }
  }
  const rawRect = source.sourceWidgetRect
  if (!bounds && Array.isArray(rawRect) && rawRect.length === 4 &&
      rawRect.every(value => typeof value === 'number' && Number.isFinite(value))) {
    const [x, y, width, height] = rawRect as number[]
    if (width >= 0.5 && height >= 0.5 && width <= 4096 && height <= 4096) {
      bounds = { x, top: y, width, height }
    }
  }
  if (!bounds) return null
  const contents = typeof source.sourceContents === 'string'
    ? source.sourceContents.replace(/\s+/g, ' ').trim().slice(0, 5000)
    : ''
  const title = typeof source.sourceTitle === 'string'
    ? source.sourceTitle.replace(/\s+/g, ' ').trim().slice(0, 2000)
    : ''
  const shapeColor = layer.shape?.fill
  const requestedColor = shapeColor && !isNoColor(shapeColor)
    ? shapeColor
    : typeof source.sourceColor === 'string'
      ? source.sourceColor
      : subtype === 'Highlight' ? '#ffff00' : '#000000'
  const color = parsePdfColor(requestedColor) ?? {
    color: subtype === 'Highlight' ? rgb(1, 1, 0) : rgb(0, 0, 0),
    alpha: 1,
  }
  const pageNumber = pdfSourcePageNumberForExport(source)
  if (pageNumber === null) return null
  const commentKey = typeof source.sourceObjectKey === 'string'
    ? source.sourceObjectKey.replace(/:\d+$/, '')
    : `${pageNumber}:${subtype}:${contents}:${title}`
  const modificationDate = typeof source.sourceModificationDate === 'string' &&
    /^D:[0-9+\-Z:.']{1,60}$/.test(source.sourceModificationDate)
    ? source.sourceModificationDate : undefined
  const creationDate = typeof source.sourceCreationDate === 'string' &&
    /^D:[0-9+\-Z:.']{1,60}$/.test(source.sourceCreationDate)
    ? source.sourceCreationDate : undefined
  return {
    bounds, subtype: subtype as PdfMarkupSource['subtype'],
    color: color.color, colorAlpha: color.alpha,
    contents, author: title || undefined, commentKey,
    modificationDate, creationDate,
    pageNumber,
    pdfRect: Array.isArray(source.sourcePdfRect) &&
      source.sourcePdfRect.length === 4 &&
      source.sourcePdfRect.every(value => typeof value === 'number' && Number.isFinite(value))
      ? (source.sourcePdfRect as number[]).slice()
      : null,
    ...pdfSourceAnnotationIdentity(source),
  }
}

function addMarkupAnnotation(
  pdf: PDFDocument,
  page: PDFPage,
  markup: PdfMarkupSource,
  pageHeight: number,
  pointsPerPixel: number,
  groupRef: PDFRef | undefined,
  opacity: number,
  blend: PdfBlendModeName | undefined,
  includeComment: boolean,
  sourceAnnotations: PdfSourceIndex | null,
  unchanged: boolean,
  formActions: boolean,
): boolean {
  const { bounds } = markup
  const x1 = bounds.x * pointsPerPixel
  const y1 = pageHeight - (bounds.top + bounds.height) * pointsPerPixel
  const width = bounds.width * pointsPerPixel
  const height = bounds.height * pointsPerPixel
  if (!(width > 0 && height > 0)) return false
  const blendMode = blend && blend !== PdfBlendMode.Normal ? blend : undefined
  const graphicsState = blendMode
    ? pdf.context.register(pdf.context.obj({
      Type: 'ExtGState', BM: PDFName.of(String(blendMode)),
    }))
    : undefined
  const appearance = pdf.context.formXObject([
    ...drawRectangle({
      x: 0, y: 0, width, height,
      color: markup.color, borderColor: undefined, borderWidth: 0,
      graphicsState: blendMode ? 'GS0' : undefined,
      rotate: degrees(0), xSkew: degrees(0), ySkew: degrees(0),
    }),
  ], {
    BBox: [0, 0, width, height],
    Matrix: [1, 0, 0, 1, 0, 0],
    ...(graphicsState ? { Resources: { ExtGState: { GS0: graphicsState } } } : {}),
  })
  // The original markup appearance is preferred, so the exact highlight of
  // the imported document survives the export. A markup the user changed is
  // drawn by the export instead, so the mark of the source does not show
  // through the new one.
  const original = unchanged && sourceAppearanceFitsMark(
    sourceAnnotations, markup.pageNumber, markup.subtype, markup.pdfRect,
    markup.sourceId, markup.ordinal)
    ? sourceAnnotationAppearances(
        sourceAnnotations, pdf, markup.pageNumber, markup.subtype, markup.pdfRect,
        markup.sourceId, markup.ordinal)
    : null
  const annotation = pdf.context.obj({
    Type: 'Annot',
    Subtype: markup.subtype,
    Rect: [x1, y1, x1 + width, y1 + height],
    // QuadPoints order is upper-left, upper-right, lower-left, lower-right.
    QuadPoints: [
      x1, y1 + height, x1 + width, y1 + height,
      x1, y1, x1 + width, y1,
    ],
    Border: [0, 0, 0],
    F: 4,
    C: [markup.color.red, markup.color.green, markup.color.blue],
    AP: original ?? { N: pdf.context.register(appearance) },
  })
  copySourceAnnotationDetails(annotation, sourceAnnotations, pdf,
    markup.pageNumber, markup.subtype, markup.pdfRect, unchanged, unchanged,
    formActions, markup.sourceId, markup.ordinal)
  if (includeComment && markup.contents) {
    annotation.set(PDFName.of('Contents'), PDFHexString.fromText(markup.contents))
  }
  if (includeComment && markup.author) {
    annotation.set(PDFName.of('T'), PDFHexString.fromText(markup.author))
  }
  if (includeComment && markup.modificationDate) {
    annotation.set(PDFName.of('M'), PDFString.of(markup.modificationDate))
  }
  if (includeComment && markup.creationDate) {
    annotation.set(PDFName.of('CreationDate'), PDFString.of(markup.creationDate))
  }
  if (opacity < 1) annotation.set(PDFName.of('CA'), pdf.context.obj(opacity))
  if (groupRef) annotation.set(PDFName.of('OC'), groupRef)
  page.node.addAnnot(pdf.context.register(annotation))
  return true
}

interface PdfButtonSource {
  kind: 'checkbox' | 'radio'
  fieldName?: string
  buttonValue?: string
  checked: boolean
  defaultChecked: boolean
  readOnly: boolean
  required: boolean
  exportable: boolean
  tooltip?: string
  /** Source `/TI` partial field name of a field split across pages. */
  partialName?: string
  /** Source `/TM` mapping name of the field. */
  mappingName?: string
  /** The group keeps one of its buttons selected at all times. */
  noToggleToOff: boolean
  /** The buttons of the group share one on-state. */
  radiosInUnison: boolean
  /** Recovered JavaScript additional actions, re-emitted as `/AA`. */
  actions: PdfFieldAction[]
  /** Recovered border and appearance characteristics of the widget. */
  appearance: PdfWidgetAppearance | null
  bounds: TextFieldBounds
}

/**
 * Recovered PDF button widgets keep their source field name, value and flags in
 * `layer.pdfSource`. The shape geometry is authoritative so a moved or resized
 * placeholder exports at its edited position.
 */
function pdfButtonSource(layer: Layer): PdfButtonSource | null {
  const source = layer.pdfSource
  const spec = layer.shape
  if (!source || source.sourceFormat !== 'pdf' || !spec) return null
  const kind = source.editableObject === 'formRadio'
    ? 'radio'
    : source.editableObject === 'formCheckbox' ? 'checkbox' : null
  if (!kind) return null
  const x = Math.min(spec.x, spec.x + spec.w)
  const top = Math.min(spec.y, spec.y + spec.h)
  const width = Math.abs(spec.w)
  const height = Math.abs(spec.h)
  if (![x, top, width, height].every(Number.isFinite) ||
      width < 3 || height < 3) return null
  const fieldName = typeof source.sourceFieldName === 'string' && source.sourceFieldName.trim()
    ? source.sourceFieldName.trim()
    : undefined
  const buttonValue = typeof source.buttonValue === 'string' && source.buttonValue.trim()
    ? source.buttonValue.trim()
    : undefined
  const tooltip = typeof source.sourceTooltip === 'string' && source.sourceTooltip.trim()
    ? source.sourceTooltip.slice(0, 2000)
    : undefined
  const mappingName = typeof source.sourceMappingName === 'string' && source.sourceMappingName.trim()
    ? source.sourceMappingName.slice(0, 2000)
    : undefined
  const partialName = typeof source.sourcePartialName === 'string' && source.sourcePartialName.trim()
    ? source.sourcePartialName.slice(0, 2000)
    : undefined
  const defaultValue = typeof source.sourceDefaultValue === 'string'
    ? source.sourceDefaultValue.slice(0, 2000)
    : undefined
  const defaultChecked = source.defaultChecked === true ||
    (defaultValue !== undefined && defaultValue !== 'Off' &&
      (kind === 'radio' ? defaultValue === buttonValue : true))
  const flags = Number(source.sourceFieldFlags)
  return {
    kind,
    fieldName,
    buttonValue,
    checked: source.checked === true,
    defaultChecked,
    readOnly: source.readOnlyField === true,
    required: source.sourceRequired === true,
    exportable: (flags & PDF_FIELD_FLAG_NO_EXPORT) === 0,
    tooltip,
    partialName,
    mappingName,
    noToggleToOff: kind === 'radio' &&
      (flags & PDF_FIELD_FLAG_NO_TOGGLE_TO_OFF) !== 0,
    radiosInUnison: kind === 'radio' &&
      (flags & PDF_FIELD_FLAG_RADIOS_IN_UNISON) !== 0,
    actions: pdfFieldActionsFromSource(source),
    appearance: pdfWidgetAppearance(source),
    bounds: { x, top, width, height },
  }
}

/**
 * A revealed imported checkbox/radio placeholder can be re-registered as a real
 * AcroForm button field. Fields regenerate their appearance from `/DA`, so
 * masks, effects, translucency and non-normal blends keep the placeholder
 * raster/vector instead.
 */
function canBecomeButtonField(layer: Layer): layer is Layer & { shape: ShapeSpec } {
  if (layer.kind !== 'shape' || !layer.shape) return false
  if (!pdfButtonSource(layer)) return false
  if ((layer.opacity ?? 100) < 100) return false
  if ((layer.blendMode ?? 'normal') !== 'normal') return false
  if (layer.maskEnabled && layer.mask) return false
  if (layer.vectorMask && layer.vectorMask.enabled !== false) return false
  if (layer.fx) return false
  if (layer.smartFilters?.length) return false
  if (layer.shape.shape === 'line') return false
  const spec = layer.shape
  const fillVisible = !!spec.fill && !isNoColor(spec.fill) && (spec.fillOpacity ?? 100) > 0
  const strokeVisible = !!spec.stroke && !isNoColor(spec.stroke) &&
    (spec.strokeWidth ?? 0) > 0 && (spec.strokeOpacity ?? 100) > 0
  return fillVisible || strokeVisible
}

/** A push button of an imported PDF. */
interface PdfPushButtonSource {
  bounds: TextFieldBounds
  fieldName?: string
  label: string
  readOnly: boolean
  required: boolean
  exportable: boolean
  tooltip?: string
  /** Source `/TI` partial field name of a field split across pages. */
  partialName?: string
  /** Source `/TM` mapping name of the field. */
  mappingName?: string
  /** Recovered JavaScript additional actions, re-emitted as `/AA`. */
  actions: PdfFieldAction[]
  /** Web address of the action of the button, when it is an ordinary one. */
  url?: string
  /** Rectangle of the widget in the user space of the source PDF. */
  pdfRect: number[] | null
}

/**
 * The push button of an imported PDF.
 *
 * A push button is a field of its own, so it can be clicked in the export. The
 * import keeps its name, its label and its flags, so the button of the export
 * answers like the button of the source.
 */
function pdfPushButtonSource(layer: Layer): PdfPushButtonSource | null {
  const source = layer.pdfSource
  const spec = layer.shape
  if (!source || source.sourceFormat !== 'pdf' || !spec) return null
  if (source.editableObject !== 'formPushButton') return null
  const x = Math.min(spec.x, spec.x + spec.w)
  const top = Math.min(spec.y, spec.y + spec.h)
  const width = Math.abs(spec.w)
  const height = Math.abs(spec.h)
  if (![x, top, width, height].every(Number.isFinite) ||
      width < 3 || height < 3) return null
  const fieldName = typeof source.sourceFieldName === 'string' && source.sourceFieldName.trim()
    ? source.sourceFieldName.trim()
    : undefined
  const label = typeof source.sourceButtonLabel === 'string' && source.sourceButtonLabel.trim()
    ? source.sourceButtonLabel.trim().slice(0, 200)
    : fieldName ?? 'Button'
  const tooltip = typeof source.sourceTooltip === 'string' && source.sourceTooltip.trim()
    ? source.sourceTooltip.slice(0, 2000)
    : undefined
  const mappingName = typeof source.sourceMappingName === 'string' && source.sourceMappingName.trim()
    ? source.sourceMappingName.slice(0, 2000)
    : undefined
  const partialName = typeof source.sourcePartialName === 'string' && source.sourcePartialName.trim()
    ? source.sourcePartialName.slice(0, 2000)
    : undefined
  return {
    fieldName,
    label,
    readOnly: source.readOnlyField === true,
    required: source.sourceRequired === true,
    exportable: (Number(source.sourceFieldFlags) & PDF_FIELD_FLAG_NO_EXPORT) === 0,
    tooltip,
    partialName,
    mappingName,
    actions: pdfFieldActionsFromSource(source),
    ...(safePdfLinkUrl(source.sourceUrl) ? { url: safePdfLinkUrl(source.sourceUrl)! } : {}),
    bounds: { x, top, width, height },
    pdfRect: Array.isArray(source.sourcePdfRect) &&
      source.sourcePdfRect.length === 4 &&
      source.sourcePdfRect.every(value => typeof value === 'number' && Number.isFinite(value))
      ? (source.sourcePdfRect as number[]).slice()
      : null,
  }
}

/**
 * The link of a push button that cannot become a field.
 *
 * A push button is a form control, so it is normally written as a field. When
 * the export cannot write that field, the web address of its action is written
 * as a link over the button, so the control still reaches the same place.
 */
function pdfPushButtonLinkSource(
  layer: Layer,
  push: PdfPushButtonSource | null,
): PdfLinkSource | null {
  if (!push?.url) return null
  const info = layer.pdfSource
  if (!info || info.sourceFormat !== 'pdf') return null
  const pageNumber = pdfSourcePageNumberForExport(info)
  if (pageNumber === null) return null
  const identity = pdfSourceAnnotationIdentity(info)
  return {
    url: push.url,
    bounds: push.bounds,
    pageNumber,
    pdfRect: push.pdfRect,
    ...identity,
  }
}

/**
 * A push button can be re-registered as a real AcroForm button field.
 *
 * The button keeps its own appearance, so the export draws the button of the
 * source instead of a generated one. A button that is decorated, translucent
 * or blends in another way stays a picture, because a field cannot show that.
 */
function canBecomePushButtonField(layer: Layer): layer is Layer & { shape: ShapeSpec } {
  if (layer.kind !== 'shape' || !layer.shape) return false
  if (!pdfPushButtonSource(layer)) return false
  if ((layer.opacity ?? 100) < 100) return false
  if ((layer.blendMode ?? 'normal') !== 'normal') return false
  if (layer.maskEnabled && layer.mask) return false
  if (layer.vectorMask && layer.vectorMask.enabled !== false) return false
  if (layer.fx) return false
  if (layer.smartFilters?.length) return false
  if (layer.shape.shape === 'line') return false
  return true
}

interface PdfButtonFieldPlan {
  kind: 'checkbox' | 'radio'
  fieldName?: string
  readOnly: boolean
  required: boolean
  exportable: boolean
  tooltip?: string
  /** Source `/TI` partial field name of a field split across pages. */
  partialName?: string
  /** Source `/TM` mapping name of the field. */
  mappingName?: string
  /** The group keeps one of its buttons selected at all times. */
  noToggleToOff: boolean
  /** The buttons of the group share one on-state. */
  radiosInUnison: boolean
  /** Recovered JavaScript additional actions, re-emitted as `/AA`. */
  actions: PdfFieldAction[]
  field?: PDFCheckBox | PDFRadioGroup
  optionByLayer: Map<Layer, string>
  usedOptions: Set<string>
  addedCheckedLayer?: Layer
  defaultLayer?: Layer
  defaultChecked: boolean
}

/**
 * Group widgets by source field name so a radio group remains one mutually
 * exclusive field after export. Checkboxes with the same source name are
 * grouped too, mirroring a PDF field rendered at multiple locations.
 */
function planButtonFields(layers: readonly Layer[]): {
  byLayer: Map<Layer, PdfButtonFieldPlan>
  plans: PdfButtonFieldPlan[]
} {
  const byKey = new Map<string, PdfButtonFieldPlan>()
  const byLayer = new Map<Layer, PdfButtonFieldPlan>()
  const plans: PdfButtonFieldPlan[] = []
  for (const [index, layer] of layers.entries()) {
    if (!canBecomeButtonField(layer)) continue
    const source = pdfButtonSource(layer)
    if (!source) continue
    const key = source.fieldName
      ? `${source.kind}:${source.fieldName}`
      : `${source.kind}:layer:${layer.id}:${index}`
    let plan = byKey.get(key)
    if (!plan) {
      plan = {
        kind: source.kind,
        fieldName: source.fieldName,
        readOnly: source.readOnly,
        required: source.required,
        exportable: source.exportable,
        tooltip: source.tooltip,
        partialName: source.partialName,
        mappingName: source.mappingName,
        noToggleToOff: source.noToggleToOff,
        radiosInUnison: source.radiosInUnison,
        actions: source.actions,
        optionByLayer: new Map(),
        usedOptions: new Set(),
        defaultChecked: source.defaultChecked,
        ...(source.defaultChecked ? { defaultLayer: layer } : {}),
      }
      byKey.set(key, plan)
      plans.push(plan)
    }
    plan.readOnly ||= source.readOnly
    plan.required ||= source.required
    plan.exportable &&= source.exportable
    plan.tooltip ??= source.tooltip
    plan.partialName ??= source.partialName
    plan.mappingName ??= source.mappingName
    plan.noToggleToOff ||= source.noToggleToOff
    plan.radiosInUnison ||= source.radiosInUnison
    if (!plan.actions.length) plan.actions = source.actions
    plan.defaultChecked ||= source.defaultChecked
    if (source.defaultChecked && !plan.defaultLayer) plan.defaultLayer = layer
    byLayer.set(layer, plan)
  }
  return { byLayer, plans }
}

function buttonOption(
  plan: PdfButtonFieldPlan,
  layer: Layer,
  source: PdfButtonSource,
): string {
  const existing = plan.optionByLayer.get(layer)
  if (existing) return existing
  const preferred = source.buttonValue && source.buttonValue !== 'Off'
    ? source.buttonValue
    : `Option ${plan.optionByLayer.size + 1}`
  let option = preferred
  let suffix = 2
  while (plan.usedOptions.has(option)) option = `${preferred} ${suffix++}`
  plan.usedOptions.add(option)
  plan.optionByLayer.set(layer, option)
  return option
}

function createButtonField(
  pdf: PDFDocument,
  plan: PdfButtonFieldPlan,
  layer: Layer,
): PDFCheckBox | PDFRadioGroup {
  const form = pdf.getForm()
  const name = uniqueFieldName(
    pdf, plan.fieldName ?? layer.name, plan.kind === 'radio' ? 'Radio' : 'Checkbox')
  const field = plan.kind === 'radio'
    ? form.createRadioGroup(name)
    : form.createCheckBox(name)
  // The name of the source field is kept, so a tool that fills the form finds
  // the field under the name it has in the imported document.
  writeSourceFieldName(pdf, field.acroField.dict, plan.fieldName ?? '')
  if (plan.readOnly) field.enableReadOnly()
  if (plan.required) field.enableRequired()
  if (!plan.exportable) field.disableExporting()
  if (plan.tooltip) {
    field.acroField.dict.set(PDFName.of('TU'), PDFHexString.fromText(plan.tooltip))
  }
  if (plan.mappingName) {
    // `/TM` binds the field to a named entry of the data model of the
    // document. PDF 2.0 uses it to fill the field from an external dataset.
    writeMappingName(pdf, field.acroField.dict, plan.mappingName)
  }
  if (plan.partialName) {
    // `/TI` names one part of a field that is split across several pages.
    writePartialName(field.acroField.dict, plan.partialName)
  }
  if (plan.kind === 'radio') {
    // The flags of a radio group decide whether a button of the group may be
    // switched off and whether the buttons share one on-state.
    const radio = field as PDFRadioGroup
    if (plan.noToggleToOff) radio.disableOffToggling()
    if (plan.radiosInUnison) radio.disableMutualExclusion()
  }
  return field
}

function addButtonWidget(
  page: PDFPage,
  plan: PdfButtonFieldPlan,
  layer: Layer,
  groupRef: PDFRef,
  pageHeight: number,
  pointsPerPixel: number,
  unitFactor: number,
  sourceAnnotations: PdfSourceIndex | null,
  registry: PdfFormFieldRegistry,
): void {
  const source = pdfButtonSource(layer)
  const field = plan.field
  const shape = layer.shape
  if (!source || !field || !shape) return
  const bounds = source.bounds
  const rectX = bounds.x * pointsPerPixel
  const rectY = pageHeight - (bounds.top + bounds.height) * pointsPerPixel
  const rectWidth = bounds.width * pointsPerPixel
  const rectHeight = bounds.height * pointsPerPixel
  // createWidget expands the rect by borderWidth and offsets it by half a
  // border; compensate so the widget occupies the exact canvas placeholder.
  const borderWidth = Math.min(1, Math.min(rectWidth, rectHeight) / 4)
  if (!(rectWidth > borderWidth && rectHeight > borderWidth) || borderWidth <= 0) return
  const before = page.node.Annots()?.size() ?? 0
  const paint = parsePdfColor(shape.stroke || shape.fill || '')
  const color = paint && paint.alpha > 0 ? paint.color : rgb(0, 0, 0)
  const options = {
    x: rectX + borderWidth / 2,
    y: rectY + borderWidth / 2,
    width: rectWidth - borderWidth,
    height: rectHeight - borderWidth,
    textColor: rgb(0, 0, 0),
    backgroundColor: rgb(1, 1, 1),
    borderColor: color,
    borderWidth,
    rotate: degrees(0),
  }
  if (plan.kind === 'radio') {
    (field as PDFRadioGroup).addOptionToPage(
      buttonOption(plan, layer, source), page, options)
  } else {
    (field as PDFCheckBox).addToPage(page, options)
  }
  const widget = field.acroField.getWidgets().at(-1)
  if (!widget) return
  // Annotation visibility follows the same optional-content group as the layer.
  widget.dict.set(PDFName.of('OC'), groupRef)
  {
    // The flags of the source decide whether the widget is shown or locked.
    const place = sourceWidgetPlace(layer)
    writeWidgetFlags(page.doc, widget.dict, sourceAnnotations, place.pageNumber, place.rect,
      place.sourceId, place.ordinal)
  }
  // A widget may run an action of its own, even when the field has none.
  registerWidgetAction(registry, widget.dict, layer)
  linkSourceWidget(sourceAnnotations, page.doc, page, before, layer)
  if (source.tooltip) {
    widget.dict.set(PDFName.of('TU'), PDFHexString.fromText(source.tooltip))
  }
  // The imported widget keeps its own appearance, so the exported form looks
  // like the imported one, including the mark of a checked box. The border and
  // the colors of the widget are written as well, so a reader that builds the
  // appearance of the widget again draws the same box.
  const original = sourceWidgetAppearance(sourceAnnotations, page.doc, layer)
  if (original) widget.setNormalAppearance(original)
  if (source.appearance) {
    writeWidgetAppearance(page.doc, widget, source.appearance, unitFactor)
  }
  if (source.checked && !plan.addedCheckedLayer) plan.addedCheckedLayer = layer
}

function finalizeButtonField(plan: PdfButtonFieldPlan, formActions: boolean): void {
  const field = plan.field
  if (!field) return
  if (plan.kind === 'radio') {
    const radio = field as PDFRadioGroup
    const option = plan.addedCheckedLayer
      ? plan.optionByLayer.get(plan.addedCheckedLayer)
      : undefined
    if (option) radio.select(option)
    else radio.clear()
  } else {
    const checkbox = field as PDFCheckBox
    if (plan.addedCheckedLayer) checkbox.check()
    else checkbox.uncheck()
  }
  // `/DV` is the field's reset value. It can differ from the current `/V`; keep
  // both so Reset Form restores the source default button state.
  const dict = field.acroField.dict
  if (plan.kind === 'radio') {
    const defaultOption = plan.defaultLayer
      ? plan.optionByLayer.get(plan.defaultLayer)
      : undefined
    dict.set(PDFName.of('DV'), PDFName.of(defaultOption ?? 'Off'))
  } else {
    const onValue = (field as PDFCheckBox).acroField.getOnValue() ?? PDFName.of('Yes')
    dict.set(PDFName.of('DV'), plan.defaultChecked ? onValue : PDFName.of('Off'))
  }
  if (formActions && plan.actions.length) {
    writeFieldActions(field.doc, dict, plan.actions)
  }
  // check()/select() mark the field dirty. The appearance streams generated by
  // addToPage/addOptionToPage already reflect the placeholder, and saves disable
  // pdf-lib's default-appearance regeneration.
  field.doc.getForm().markFieldAsClean(field.ref)
}

/**
 * Write a push button of an imported PDF as a real AcroForm button.
 *
 * pdf-lib cannot create a push button, so the widget is written by hand. It
 * keeps the name of the field of the source, the flags of the field and the
 * action the button runs, so the button of the export answers like the button
 * of the source.
 */
function addPushButtonWidget(
  pdf: PDFDocument,
  page: PDFPage,
  layer: Layer,
  groupRef: PDFRef,
  pageHeight: number,
  pointsPerPixel: number,
  sourceAnnotations: PdfSourceIndex | null,
  formActions: boolean,
  registry: PdfFormFieldRegistry,
): PDFRef | null {
  const source = pdfPushButtonSource(layer)
  if (!source) return null
  const bounds = source.bounds
  const rectX = bounds.x * pointsPerPixel
  const rectY = pageHeight - (bounds.top + bounds.height) * pointsPerPixel
  const rectWidth = bounds.width * pointsPerPixel
  const rectHeight = bounds.height * pointsPerPixel
  if (!(rectWidth > 0 && rectHeight > 0)) return null
  const name = uniqueFieldName(pdf, source.fieldName ?? layer.name, 'Button')
  let flags = PDF_FIELD_FLAG_PUSH_BUTTON
  if (source.readOnly) flags |= 1
  if (source.required) flags |= 2
  if (!source.exportable) flags |= PDF_FIELD_FLAG_NO_EXPORT
  // The button keeps the face of the source, so the export looks like the
  // imported document.
  const appearance = sourceWidgetAppearance(sourceAnnotations, pdf, layer)
  const widget = pdf.context.obj({
    Type: 'Annot',
    Subtype: 'Widget',
    FT: 'Btn',
    T: PDFString.of(name),
    Rect: [rectX, rectY, rectX + rectWidth, rectY + rectHeight],
    F: PDF_ANNOTATION_PRINT,
    Ff: flags,
    P: page.ref,
    DA: PDFString.of('/Helv 0 Tf 0 g'),
    ...(appearance ? { AP: { N: appearance } } : {}),
  })
  {
    // The flags of the source decide whether the widget is shown or locked.
    const place = sourceWidgetPlace(layer)
    writeWidgetFlags(pdf, widget, sourceAnnotations, place.pageNumber, place.rect,
      place.sourceId, place.ordinal)
  }
  if (source.tooltip) {
    widget.set(PDFName.of('TU'), PDFHexString.fromText(source.tooltip))
  }
  // The name of the source field is kept, so a tool that fills the form finds
  // the field under the name it has in the imported document.
  writeSourceFieldName(pdf, widget, source.fieldName ?? '')
  if (source.mappingName) {
    // `/TM` binds the field to a named entry of the data model of the
    // document. PDF 2.0 uses it to fill the field from an external dataset.
    writeMappingName(pdf, widget, source.mappingName)
  }
  if (source.partialName) {
    // `/TI` names one part of a field that is split across several pages.
    writePartialName(widget, source.partialName)
  }
  // The action of the button is copied when every page of the export exists,
  // because it may jump to another page. A script is only copied when the
  // export keeps scripts.
  registerWidgetAction(registry, widget, layer)
  // The web address of the action was recovered with the button, so the
  // button still works when the bytes of the source are gone. The action of
  // the source replaces it later, when every page of the export exists.
  if (source.url) {
    widget.set(PDFName.of('A'),
      pdf.context.obj({ S: 'URI', URI: PDFString.of(source.url) }))
  }
  if (formActions && source.actions.length) {
    writeFieldActions(pdf, widget, source.actions)
  }
  // Annotation visibility follows the same optional-content group as the layer.
  if (groupRef) widget.set(PDFName.of('OC'), groupRef)
  const ref = pdf.context.register(widget)
  page.node.addAnnot(ref)
  const form = pdf.getForm()
  form.acroForm.addField(ref)
  return ref
}

function sanitizedFieldBase(name: string, fallback: string): string {  const cleaned = (name || '')
    .replace(/[\u0000-\u001f.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)
  return cleaned || fallback
}

/** Field names must be unique; dots would create an unintended hierarchy. */
function uniqueFieldName(pdf: PDFDocument, preferred: string, fallback: string): string {
  const used = new Set(pdf.getForm().getFields().map(field => field.getName()))
  const base = sanitizedFieldBase(preferred, fallback)
  let name = base
  let suffix = 2
  while (used.has(name)) name = `${base} ${suffix++}`
  return name
}

/**
 * Keep the name of an imported field on the field of the export.
 *
 * The name of a field is built from the partial names of the field and of its
 * parents, joined with a dot, so a field of a form may be called
 * `Address.City`. A tool that fills a form uses that name, so the export
 * writes it on the field instead of a name of its own.
 *
 * A name that another field of the export already uses is left out, because two
 * fields of a form cannot have the same name.
 */
function writeSourceFieldName(pdf: PDFDocument, dict: PDFDict, sourceName: string): void {
  const name = (sourceName || '').replace(/[\u0000-\u001f\u007f]/g, '').trim()
  if (!name) return
  const current = dict.lookupMaybe(PDFName.of('T'), PDFString, PDFHexString)
  try {
    if (current?.decodeText() === name) return
  } catch {
    // A name that cannot be read is replaced by the name of the source.
  }
  const used = pdf.getForm().getFields().map(field => field.getName())
  if (used.includes(name)) return
  dict.set(PDFName.of('T'), PDFHexString.fromText(name))
}

/** Make an embedded face available to viewers that regenerate field text. */
function registerFormFont(pdf: PDFDocument, font: PDFFont): void {
  const acroForm = pdf.getForm().acroForm.dict
  let resources = acroForm.lookupMaybe(PDFName.of('DR'), PDFDict)
  if (!resources) {
    resources = pdf.context.obj({})
    acroForm.set(PDFName.of('DR'), resources)
  }
  let fonts = resources.lookupMaybe(PDFName.of('Font'), PDFDict)
  if (!fonts) {
    fonts = pdf.context.obj({})
    resources.set(PDFName.of('Font'), fonts)
  }
  if (!fonts.has(PDFName.of(font.name))) fonts.set(PDFName.of(font.name), font.ref)
}

function textFieldAppearanceOperators(
  layout: StructuredTextLayout,
  bounds: TextFieldBounds,
  pageHeight: number,
  pointsPerPixel: number,
): PDFOperator[] {
  const originX = bounds.x * pointsPerPixel
  const originY = pageHeight - (bounds.top + bounds.height) * pointsPerPixel
  const options = {
    color: layout.fill.color,
    font: layout.font.name,
    size: layout.sizePdf,
    rotate: degrees(0),
    xSkew: degrees(0),
    ySkew: degrees(0),
  }
  const operators: PDFOperator[] = []
  for (let li = 0; li < layout.lines.length; li++) {
    const line = layout.lines[li]
    if (!line) continue
    const position = textLinePosition(layout, li, pageHeight, pointsPerPixel)
    const x = position.x - originX
    const y = position.y - originY
    if (!layout.tracking && !layout.wordSpacing) {
      operators.push(...drawText(layout.font.encodeText(line), { ...options, x, y }))
      continue
    }
    const chars = Array.from(line)
    let cursor = x
    for (let ci = 0; ci < chars.length; ci++) {
      const ch = chars[ci]
      operators.push(...drawText(layout.font.encodeText(ch), { ...options, x: cursor, y }))
      cursor += layout.font.widthOfTextAtSize(ch, layout.sizePdf)
      if (ci < chars.length - 1) cursor += layout.tracking * pointsPerPixel
      if (/\s/.test(ch)) cursor += layout.wordSpacing * pointsPerPixel
    }
  }
  return operators
}

/**
 * Draw the background and border of a recovered widget inside its appearance
 * stream, so a structure export keeps the frame of the imported control.
 * PDF.js only draws a border when the widget declares a border color, so the
 * border is skipped without one.
 */
function widgetBoxOperators(
  width: number,
  height: number,
  appearance: PdfWidgetAppearance | null,
  unitFactor: number,
): PDFOperator[] {
  if (!appearance) return []
  const borderWidth = Math.max(0, Math.min(8, appearance.width)) * unitFactor
  const borderColor = appearance.borderColor
  const strokeWidth = borderWidth > 0 && borderColor ? borderWidth : 0
  if (strokeWidth <= 0 && !appearance.backgroundColor) return []
  const inset = strokeWidth / 2
  return drawRectangle({
    x: inset,
    y: inset,
    width: Math.max(0, width - strokeWidth),
    height: Math.max(0, height - strokeWidth),
    color: appearance.backgroundColor,
    borderColor: strokeWidth > 0 ? borderColor : undefined,
    borderWidth: strokeWidth > 0 ? strokeWidth : 0,
    rotate: degrees(0),
    xSkew: degrees(0),
    ySkew: degrees(0),
  })
}

/**
 * Replace one text layer with an AcroForm text field. The initial appearance
 * reuses the static writer's exact layout, while `/DA` and the form's `/DR`
 * resources let viewers regenerate edited values with the same embedded face.
 * Recovered widgets that share a source field name reuse one field and add one
 * widget each, so a viewer edit updates every occurrence.
 */
function drawTextFormField(
  page: PDFPage,
  layer: Layer & { text: TextSpec },
  layout: StructuredTextLayout,
  pageHeight: number,
  pointsPerPixel: number,
  groupRef: PDFRef,
  registry: PdfFormFieldRegistry,
  formActions: boolean,
  unitFactor: number,
  sourceAnnotations: PdfSourceIndex | null,
): 'created' | 'widget' | false {
  const pdf = page.doc
  const form = pdf.getForm()
  const source = pdfTextFieldSource(layer)
  const bounds = layout.spec.boxWidth && layout.spec.boxHeight
    ? textFieldBounds(layout)
    : source.bounds ?? textFieldBounds(layout)
  const rectX = bounds.x * pointsPerPixel
  const rectY = pageHeight - (bounds.top + bounds.height) * pointsPerPixel
  const rectWidth = bounds.width * pointsPerPixel
  const rectHeight = bounds.height * pointsPerPixel
  if (!(rectWidth > 0 && rectHeight > 0)) return false

  const recoveredKey = source.recovered && source.fieldName ? source.fieldName : null
  let field = recoveredKey ? registry.text.get(recoveredKey) : undefined
  const created = !field
  /** The rich-text value of the source, written when the field is created. */
  let richTextValue: string | undefined
  if (!field) {
    field = form.createTextField(
      uniqueFieldName(pdf, source.fieldName ?? layer.name, 'Text'))
    if (recoveredKey) {
      registry.text.set(recoveredKey, field)
      registry.calculation.set(recoveredKey, field.ref)
    }
    // The name of the source field is kept, so a tool that fills the form finds
    // the field under the name it has in the imported document.
    if (source.recovered) writeSourceFieldName(pdf, field.acroField.dict, source.fieldName ?? '')
    // The action of the source field is copied when every page of the export
    // exists, because it may jump to another page.
    registerFieldAction(registry, field.acroField.dict, source.fieldName)
    const maxLength = source.maxLength
    const appliedMaxLength = maxLength !== undefined &&
      (!layout.content || layout.content.length <= maxLength)
    if (appliedMaxLength) field.setMaxLength(maxLength)
    field.setText(layout.content)
    if (layout.lines.length > 1 || source.multiline) field.enableMultiline()
    field.setAlignment(source.alignment ??
      (source.quadding === 1 ? TextAlignment.Center
        : source.quadding === 2 ? TextAlignment.Right
          : source.quadding === 0 ? TextAlignment.Left
            : layout.spec.align === 'center'
              ? TextAlignment.Center
              : layout.spec.align === 'right' ? TextAlignment.Right : TextAlignment.Left))
    if (source.readOnly) field.enableReadOnly()
    if (source.required) field.enableRequired()
    if (!source.exportable) field.disableExporting()
    if (source.comb && appliedMaxLength) field.enableCombing()
    if (source.doNotScroll) field.disableScrolling()
    if (source.doNotSpellCheck) field.disableSpellChecking()
    if (source.fileSelect) field.enableFileSelection()
    if (source.password) {
      // A reader masks the value of a password field, so the flag of the
      // source is kept and the field keeps its place in the form.
      field.enablePassword()
    }
    if (source.defaultValue !== undefined) {
      field.acroField.dict.set(PDFName.of('DV'), PDFHexString.fromText(source.defaultValue))
    }
    // The rich-text value keeps its formatting as long as the text of the
    // field was not changed in the editor.
    if (source.richTextXml && source.richText === layout.content) {
      field.acroField.dict.set(PDFName.of('RV'), PDFHexString.fromText(source.richTextXml))
      richTextValue = source.richTextXml
    }
    if (source.defaultStyle) {
      // The default style tells a reader which style to use when it draws the
      // text of the field again.
      field.acroField.dict.set(PDFName.of('DS'), PDFHexString.fromText(source.defaultStyle))
    }
    if (formActions && source.actions.length) {
      writeFieldActions(pdf, field.acroField.dict, source.actions)
    }
    if (formActions && source.actionScripts.length) {
      writeFieldAction(pdf, field.acroField.dict, source.actionScripts)
    }
  } else if (!field.getText() && layout.content) {
    // A later widget may be the first one that carries the field's value.
    field.setText(layout.content)
  }

  const widgetCount = field.acroField.getWidgets().length
  // Keep the group value out of pdf-lib's throwaway appearance generation: it
  // may contain glyphs outside this widget's embedded face. The hand-built
  // appearance below replaces it, and the value is restored immediately.
  const savedText = field.getText()
  if (savedText !== undefined) field.setText(undefined)
  const before = page.node.Annots()?.size() ?? 0
  field.addToPage(page, {
    x: rectX,
    y: rectY,
    width: rectWidth,
    height: rectHeight,
    font: layout.font,
    textColor: layout.fill.color,
    backgroundColor: undefined,
    borderColor: undefined,
    borderWidth: 0,
  })
  if (savedText !== undefined) field.setText(savedText)
  // pdf-lib drops the rich-text flag whenever the text of a field is written,
  // so the flag of the source is set again after the value.
  if (richTextValue !== undefined) {
    field.acroField.setFlagTo(PDF_FIELD_FLAG_RICH_TEXT, true)
  }

  const widget = field.acroField.getWidgets()[widgetCount]
  if (!widget) return false
  {
    // The flags of the source decide whether the widget is shown or locked.
    const place = sourceWidgetPlace(layer)
    writeWidgetFlags(pdf, widget.dict, sourceAnnotations, place.pageNumber, place.rect,
      place.sourceId, place.ordinal)
  }
  // A widget may run an action of its own, even when the field has none.
  registerWidgetAction(registry, widget.dict, layer)
  if (source.tooltip) {
    // `/TU` is inheritable, but some readers only read the widget dictionary.
    field.acroField.dict.set(PDFName.of('TU'), PDFHexString.fromText(source.tooltip))
    widget.dict.set(PDFName.of('TU'), PDFHexString.fromText(source.tooltip))
  }
  if (source.partialName) {
    // `/TI` names one part of a field that is split across several pages.
    writePartialName(field.acroField.dict, source.partialName)
  }
  if (source.mappingName) {
    // `/TM` binds the field to a named entry of the data model of the
    // document. PDF 2.0 uses it to fill the field from an external dataset.
    writeMappingName(pdf, field.acroField.dict, source.mappingName)
  }
  if (source.appearance) {
    writeWidgetAppearance(pdf, widget, source.appearance, unitFactor)
  }
  const appearance = pdf.context.formXObject(
    [
      ...widgetBoxOperators(rectWidth, rectHeight, source.appearance, unitFactor),
      ...textFieldAppearanceOperators(layout, bounds, pageHeight, pointsPerPixel),
    ],
    {
      BBox: [0, 0, rectWidth, rectHeight],
      Matrix: [1, 0, 0, 1, 0, 0],
      Resources: { Font: { [layout.font.name]: layout.font.ref } },
    },
  )
  // An unchanged field keeps the appearance of the imported widget, so the
  // exported form looks like the imported one.
  const original = source.originalText === undefined ||
      source.originalText === layout.content
    ? sourceWidgetAppearance(sourceAnnotations, pdf, layer)
    : null
  widget.setNormalAppearance(original ?? pdf.context.register(appearance))
  widget.setDefaultAppearance(
    `${setFillingColor(layout.fill.color)} ${PDFName.of(layout.font.name).toString()} ${num(layout.sizePdf)} Tf`)
  // Annotation visibility follows the same optional-content group as the layer.
  widget.dict.set(PDFName.of('OC'), groupRef)
  registerFormFont(pdf, layout.font)
  linkSourceWidget(sourceAnnotations, pdf, page, before, layer)
  // setText marked the field dirty. Keep the exact canvas-layout appearance
  // instead of letting save regenerate a default-font appearance stream.
  form.markFieldAsClean(field.ref)
  return created ? 'created' : 'widget'
}

/** Draw the widget box and its current text inside the field appearance. */
function choiceFieldAppearanceOperators(
  layout: StructuredTextLayout,
  bounds: TextFieldBounds,
  source: PdfChoiceSource,
  pageHeight: number,
  pointsPerPixel: number,
): PDFOperator[] {
  const width = bounds.width * pointsPerPixel
  const height = bounds.height * pointsPerPixel
  const borderWidth = Math.max(0, Math.min(4, source.borderWidth ?? 1))
  const box = drawRectangle({
    x: borderWidth / 2,
    y: borderWidth / 2,
    width: Math.max(0, width - borderWidth),
    height: Math.max(0, height - borderWidth),
    color: source.backgroundColor ?? rgb(1, 1, 1),
    borderColor: borderWidth > 0
      ? source.borderColor ?? rgb(0.2, 0.2, 0.2)
      : undefined,
    borderWidth,
    rotate: degrees(0),
    xSkew: degrees(0),
    ySkew: degrees(0),
  })
  return [...box, ...textFieldAppearanceOperators(layout, bounds, pageHeight, pointsPerPixel)]
}

/** Resolve the current layer text back to export values in the option list. */
function selectedChoiceValues(
  layout: StructuredTextLayout,
  source: PdfChoiceSource,
  options: readonly PdfChoiceOption[],
): string[] {
  // Unedited layers keep the original selection exactly, including dropdowns
  // that show one value while storing several.
  if (layout.content === source.displayText) return source.selected
  const lines = layout.content.split('\n').map(line => line.trim()).filter(Boolean)
  const selected: string[] = []
  for (const line of lines) {
    const option = options.find(entry => entry.display === line || entry.value === line)
    if (option && !selected.includes(option.value)) selected.push(option.value)
  }
  // An editable combo box may contain a value outside its option list.
  if (!selected.length && source.combo && source.editable && lines.length === 1) {
    return [lines[0]]
  }
  return selected
}

/**
 * Replace one revealed imported choice widget with a real AcroForm dropdown or
 * option list. The custom appearance preserves the source box and the current
 * text, while `/Opt`, `/V` and `/I` keep the original option list and selection.
 * Widgets that share a source field name reuse one field so selections sync.
 */
function drawChoiceFormField(
  page: PDFPage,
  layer: Layer & { text: TextSpec },
  layout: StructuredTextLayout,
  source: PdfChoiceSource,
  pageHeight: number,
  pointsPerPixel: number,
  groupRef: PDFRef,
  registry: PdfFormFieldRegistry,
  formActions: boolean,
  unitFactor: number,
  sourceAnnotations: PdfSourceIndex | null,
): 'created' | 'widget' | false {
  const pdf = page.doc
  const form = pdf.getForm()
  const bounds = source.bounds ?? textFieldBounds(layout)
  const rectX = bounds.x * pointsPerPixel
  const rectY = pageHeight - (bounds.top + bounds.height) * pointsPerPixel
  const rectWidth = bounds.width * pointsPerPixel
  const rectHeight = bounds.height * pointsPerPixel
  if (!(rectWidth > 0 && rectHeight > 0)) return false

  // createWidget expands the rectangle by the border width and shifts it by
  // half a border; compensate so the widget occupies the exact placeholder.
  const borderWidth = Math.min(1, Math.min(rectWidth, rectHeight) / 4)
  if (!(rectWidth > borderWidth && rectHeight > borderWidth) || borderWidth <= 0) {
    return false
  }

  const recoveredKey = source.fieldName ?? null
  const entry = recoveredKey ? registry.choice.get(recoveredKey) : undefined
  const reusable = entry && entry.combo === source.combo ? entry : undefined
  let field = reusable?.field
  const created = !field
  if (!field) {
    field = source.combo
      ? form.createDropdown(uniqueFieldName(pdf, source.fieldName ?? layer.name, 'Dropdown'))
      : form.createOptionList(uniqueFieldName(pdf, source.fieldName ?? layer.name, 'List'))
    if (recoveredKey) {
      registry.choice.set(recoveredKey, { field, combo: source.combo })
      registry.calculation.set(recoveredKey, field.ref)
    }
    // The name of the source field is kept, so a tool that fills the form finds
    // the field under the name it has in the imported document.
    writeSourceFieldName(pdf, field.acroField.dict, source.fieldName ?? '')
    // The action of the source field is copied when every page of the export
    // exists, because it may jump to another page.
    registerFieldAction(registry, field.acroField.dict, source.fieldName)
    if (source.defaultStyle) {
      // The default style tells a reader which style to use when it draws the
      // text of the field again.
      field.acroField.dict.set(PDFName.of('DS'), PDFHexString.fromText(source.defaultStyle))
    }
    if (source.readOnly) field.enableReadOnly()
    if (source.required) field.enableRequired()
    if (!source.exportable) field.disableExporting()
    if (source.multiSelect) field.enableMultiselect()
    if (source.sort) field.enableSorting()
    if (source.commitOnSelect) field.enableSelectOnClick()
    if (source.doNotSpellCheck) {
      field.acroField.setFlagTo(PDF_FIELD_FLAG_DO_NOT_SPELL_CHECK, true)
    }
    if (source.combo && source.editable) (field as PDFDropdown).enableEditing()
    if (source.quadding !== undefined) {
      // pdf-lib cannot align a choice field, so the quadding is written raw.
      field.acroField.dict.set(PDFName.of('Q'), pdf.context.obj(source.quadding))
    }
    if (formActions && source.actions.length) {
      writeFieldActions(pdf, field.acroField.dict, source.actions)
    }
    if (formActions && source.actionScripts.length) {
      writeFieldAction(pdf, field.acroField.dict, source.actionScripts)
    }
    // addToPage generates a throwaway appearance from the current options.
    // Start with an empty list before the hand-built appearance is installed.
    field.acroField.setOptions([])
  }

  const dict = field.acroField.dict
  // Keep the group selection out of pdf-lib's throwaway appearance generation;
  // it may contain glyphs outside this widget's embedded face.
  const savedValue = dict.get(PDFName.of('V'))
  const savedIndex = dict.get(PDFName.of('I'))
  if (savedValue || savedIndex) {
    dict.delete(PDFName.of('V'))
    dict.delete(PDFName.of('I'))
  }
  const widgetCount = field.acroField.getWidgets().length
  const before = page.node.Annots()?.size() ?? 0
  field.addToPage(page, {
    x: rectX + borderWidth / 2,
    y: rectY + borderWidth / 2,
    width: rectWidth - borderWidth,
    height: rectHeight - borderWidth,
    font: layout.font,
    textColor: layout.fill.color,
    backgroundColor: source.backgroundColor ?? rgb(1, 1, 1),
    borderColor: source.borderColor ?? rgb(0.2, 0.2, 0.2),
    borderWidth,
    rotate: degrees(0),
  })
  if (savedValue) dict.set(PDFName.of('V'), savedValue)
  if (savedIndex) dict.set(PDFName.of('I'), savedIndex)

  const options = source.options.length
    ? source.options
    : source.selected.map(value => ({ value, display: value }))
  if (created) {
    if (options.length) {
      field.acroField.setOptions(options.map(option => ({
        value: PDFHexString.fromText(option.value),
        display: PDFHexString.fromText(option.display),
      })))
    }
    const selected = selectedChoiceValues(layout, source, options)
    if (selected.length === 0) {
      dict.delete(PDFName.of('V'))
      dict.delete(PDFName.of('I'))
    } else if (selected.length === 1) {
      dict.set(PDFName.of('V'), PDFHexString.fromText(selected[0]))
      const index = options.findIndex(option => option.value === selected[0])
      if (!source.combo && index >= 0) dict.set(PDFName.of('I'), pdf.context.obj([index]))
      else dict.delete(PDFName.of('I'))
    } else {
      if (!source.multiSelect) field.enableMultiselect()
      dict.set(PDFName.of('V'),
        pdf.context.obj(selected.map(value => PDFHexString.fromText(value))))
      const indices = selected
        .map(value => options.findIndex(option => option.value === value))
        .filter(index => index >= 0)
      if (indices.length) dict.set(PDFName.of('I'), pdf.context.obj(indices))
      else dict.delete(PDFName.of('I'))
    }
    // `/DV` is field-level and independent of the current `/V`; keep it so a
    // reader's Reset Form action restores the source default selection.
    const defaults = source.defaultValue
      .filter(value => options.some(option => option.value === value))
    const defaultValues = source.combo ? defaults.slice(0, 1) : defaults
    if (source.multiSelect) {
      if (defaultValues.length) {
        dict.set(PDFName.of('DV'),
          pdf.context.obj(defaultValues.map(value => PDFHexString.fromText(value))))
      }
    } else if (defaultValues.length === 1) {
      dict.set(PDFName.of('DV'), PDFHexString.fromText(defaultValues[0]))
    }
  }

  const widget = field.acroField.getWidgets()[widgetCount]
  if (!widget) return false
  {
    // The flags of the source decide whether the widget is shown or locked.
    const place = sourceWidgetPlace(layer)
    writeWidgetFlags(pdf, widget.dict, sourceAnnotations, place.pageNumber, place.rect,
      place.sourceId, place.ordinal)
  }
  // A widget may run an action of its own, even when the field has none.
  registerWidgetAction(registry, widget.dict, layer)
  if (source.tooltip) {
    // `/TU` is inheritable, but some readers only read the widget dictionary.
    field.acroField.dict.set(PDFName.of('TU'), PDFHexString.fromText(source.tooltip))
    widget.dict.set(PDFName.of('TU'), PDFHexString.fromText(source.tooltip))
  }
  if (source.mappingName) {
    // `/TM` binds the field to a named entry of the data model of the
    // document. PDF 2.0 uses it to fill the field from an external dataset.
    writeMappingName(pdf, field.acroField.dict, source.mappingName)
  }
  if (source.partialName) {
    // `/TI` names one part of a field that is split across several pages.
    writePartialName(field.acroField.dict, source.partialName)
  }
  if (source.appearance) {
    writeWidgetAppearance(pdf, widget, source.appearance, unitFactor)
  }

  const appearance = pdf.context.formXObject(
    choiceFieldAppearanceOperators(layout, bounds, source, pageHeight, pointsPerPixel),
    {
      BBox: [0, 0, rectWidth, rectHeight],
      Matrix: [1, 0, 0, 1, 0, 0],
      Resources: { Font: { [layout.font.name]: layout.font.ref } },
    },
  )
  // An unchanged field keeps the appearance of the imported widget, so the
  // exported form looks like the imported one.
  const original = layout.content === source.displayText
    ? sourceWidgetAppearance(sourceAnnotations, pdf, layer)
    : null
  widget.setNormalAppearance(original ?? pdf.context.register(appearance))
  widget.setDefaultAppearance(
    `${setFillingColor(layout.fill.color)} ${PDFName.of(layout.font.name).toString()} ${num(layout.sizePdf)} Tf`)
  // Annotation visibility follows the same optional-content group as the layer.
  widget.dict.set(PDFName.of('OC'), groupRef)
  registerFormFont(pdf, layout.font)
  linkSourceWidget(sourceAnnotations, pdf, page, before, layer)
  // The widget appearance was replaced after addToPage; prevent save from
  // regenerating it with the default font.
  form.markFieldAsClean(field.ref)
  return created ? 'created' : 'widget'
}

function drawStaticStructuredText(
  page: PDFPage,
  layout: StructuredTextLayout,
  pageHeight: number,
  pointsPerPixel: number,
  fillOpacity: number,
  blendMode: PdfBlendModeName | undefined,
): void {
  const spec = layout.spec
  const clipped = !!(spec.boxWidth && spec.boxHeight)
  if (clipped) {
    page.pushOperators(
      pushGraphicsState(),
      rectangle(
        spec.x * pointsPerPixel,
        pageHeight - (spec.y + spec.boxHeight!) * pointsPerPixel,
        spec.boxWidth! * pointsPerPixel,
        spec.boxHeight! * pointsPerPixel,
      ),
      clip(),
      endPath(),
    )
  }

  const drawTextOptions = {
    size: layout.sizePdf,
    font: layout.font,
    color: layout.fill.color,
    opacity: fillOpacity < 1 ? fillOpacity : undefined,
    blendMode: pdfLibBlendMode(blendMode),
  }
  for (let li = 0; li < layout.lines.length; li++) {
    const line = layout.lines[li]
    if (!line) continue
    const position = textLinePosition(layout, li, pageHeight, pointsPerPixel)
    if (!layout.tracking && !layout.wordSpacing) {
      page.drawText(line, { ...drawTextOptions, x: position.x, y: position.y })
      continue
    }
    // Canvas draws one glyph at a time when tracking or word spacing is set;
    // mirror that so advances, alignment and wrapping match the editor.
    const chars = Array.from(line)
    let cursor = position.x
    for (let ci = 0; ci < chars.length; ci++) {
      const ch = chars[ci]
      page.drawText(ch, { ...drawTextOptions, x: cursor, y: position.y })
      cursor += layout.font.widthOfTextAtSize(ch, layout.sizePdf)
      if (ci < chars.length - 1) cursor += layout.tracking * pointsPerPixel
      if (/\s/.test(ch)) cursor += layout.wordSpacing * pointsPerPixel
    }
  }

  if (spec.underline || spec.strikethrough) {
    const thickness = Math.max(1, layout.fontSize / 18) * pointsPerPixel
    for (let li = 0; li < layout.lines.length; li++) {
      if (!layout.lines[li]) continue
      const x = layout.alignX(layout.widths[li]) * pointsPerPixel
      const width = layout.widths[li] * pointsPerPixel
      const baseline = spec.y + layout.fontSize * 0.85 +
        li * layout.lineHeight - layout.baselineShift
      const drawDecoration = (yDoc: number) => {
        page.drawLine({
          start: { x, y: pageHeight - yDoc * pointsPerPixel },
          end: { x: x + width, y: pageHeight - yDoc * pointsPerPixel },
          thickness,
          color: layout.fill.color,
          opacity: fillOpacity < 1 ? fillOpacity : undefined,
          blendMode: pdfLibBlendMode(blendMode),
        })
      }
      if (spec.underline) {
        drawDecoration(baseline + Math.max(1, layout.fontSize * 0.08))
      }
      if (spec.strikethrough) drawDecoration(baseline - layout.fontSize * 0.30)
    }
  }

  if (clipped) page.pushOperators(popGraphicsState())
}

/**
 * Draw one text layer as real PDF text, or as a fillable field when requested.
 * Returns false when the bundled face cannot encode the content, in which case
 * the caller rasterizes the layer.
 *
 * A page that is written as a picture does not paint the text again: the
 * picture shows it already. The field of a recovered control is still written,
 * so the form of the page stays fillable.
 */
async function drawStructuredText(
  page: PDFPage,
  layer: Layer & { text: TextSpec },
  provider: PdfFontProvider,
  pageHeight: number,
  pointsPerPixel: number,
  opacity: number,
  blendMode: PdfBlendModeName | undefined,
  asField: boolean,
  groupRef: PDFRef,
  registry: PdfFormFieldRegistry,
  formActions: boolean,
  unitFactor: number,
  sourceAnnotations: PdfSourceIndex | null,
  paint = true,
): Promise<'text' | 'field' | 'fieldWidget' | 'choice' | 'choiceWidget' | false> {
  const layout = await layoutStructuredText(layer, provider, pointsPerPixel, asField)
  if (!layout) return false
  // A scanned page carries its words in a text layer that the source never
  // painted. The words stay searchable, but they must not appear over the
  // scan, so they are written as invisible text again.
  if (pdfInvisibleSourceText(layer)) {
    if (paint) drawInvisibleText(page, layout, pageHeight, pointsPerPixel)
    return 'text'
  }
  const fillOpacity = clamp01(layout.fill.alpha * opacity)
  if (fillOpacity <= 0) return 'text'
  const choice = asField ? pdfChoiceFieldSource(layer) : null
  if (choice) {
    const written = drawChoiceFormField(
      page, layer, layout, choice, pageHeight, pointsPerPixel, groupRef, registry,
      formActions, unitFactor, sourceAnnotations)
    if (written === 'created') return 'choice'
    if (written === 'widget') return 'choiceWidget'
  }
  if (!choice && asField) {
    const written = drawTextFormField(
      page, layer, layout, pageHeight, pointsPerPixel, groupRef, registry, formActions,
      unitFactor, sourceAnnotations)
    if (written === 'created') return 'field'
    if (written === 'widget') return 'fieldWidget'
  }
  if (paint) drawStaticStructuredText(page, layout, pageHeight, pointsPerPixel, fillOpacity, blendMode)
  return 'text'
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(1, value))
}

function num(value: number): string {
  if (!Number.isFinite(value)) return '0'
  const rounded = Math.round(value * 1000) / 1000
  return Object.is(rounded, -0) ? '0' : String(rounded)
}

function point(x: number, y: number): string {
  return `${num(x)} ${num(y)}`
}

function rectPath(x: number, y: number, w: number, h: number): string {
  return `M ${point(x, y)} L ${point(x + w, y)} L ${point(x + w, y + h)} L ${point(x, y + h)} Z`
}

function ellipsePath(cx: number, cy: number, rx: number, ry: number): string {
  const kx = rx * KAPPA
  const ky = ry * KAPPA
  return [
    `M ${point(cx + rx, cy)}`,
    `C ${point(cx + rx, cy + ky)} ${point(cx + kx, cy + ry)} ${point(cx, cy + ry)}`,
    `C ${point(cx - kx, cy + ry)} ${point(cx - rx, cy + ky)} ${point(cx - rx, cy)}`,
    `C ${point(cx - rx, cy - ky)} ${point(cx - kx, cy - ry)} ${point(cx, cy - ry)}`,
    `C ${point(cx + kx, cy - ry)} ${point(cx + rx, cy - ky)} ${point(cx + rx, cy)}`,
    'Z',
  ].join(' ')
}

function roundedRectPath(x: number, y: number, w: number, h: number, radius: number): string {
  const r = Math.min(Math.max(0, radius), Math.abs(w) / 2, Math.abs(h) / 2)
  if (r <= 0) return rectPath(x, y, w, h)
  const k = r * KAPPA
  return [
    `M ${point(x + r, y)}`,
    `L ${point(x + w - r, y)}`,
    `C ${point(x + w - r + k, y)} ${point(x + w, y + r - k)} ${point(x + w, y + r)}`,
    `L ${point(x + w, y + h - r)}`,
    `C ${point(x + w, y + h - r + k)} ${point(x + w - r + k, y + h)} ${point(x + w - r, y + h)}`,
    `L ${point(x + r, y + h)}`,
    `C ${point(x + r - k, y + h)} ${point(x, y + h - r + k)} ${point(x, y + h - r)}`,
    `L ${point(x, y + r)}`,
    `C ${point(x, y + r - k)} ${point(x + r - k, y)} ${point(x + r, y)}`,
    'Z',
  ].join(' ')
}

/**
 * Convert a shape spec to an SVG path in document coordinates (Y grows down).
 * The path mirrors `traceShapePath` so fills, strokes and dashes land in the
 * same place as the canvas renderer.
 */
export function shapePathData(spec: ShapeSpec): string {
  const { x, y, w, h, shape } = spec
  if (shape === 'path' && spec.pathAnchors?.length) {
    const a = spec.pathAnchors
    let d = `M ${point(a[0].x, a[0].y)}`
    for (let i = 1; i < a.length; i++) {
      const p0 = a[i - 1], p1 = a[i]
      d += ` C ${point(p0.x + p0.outX, p0.y + p0.outY)} ${point(p1.x + p1.inX, p1.y + p1.inY)} ${point(p1.x, p1.y)}`
    }
    if (spec.pathClosed && a.length >= 2) {
      const p0 = a[a.length - 1], p1 = a[0]
      d += ` C ${point(p0.x + p0.outX, p0.y + p0.outY)} ${point(p1.x + p1.inX, p1.y + p1.inY)} ${point(p1.x, p1.y)} Z`
    }
    return d
  }
  if (shape === 'ellipse') {
    return ellipsePath(x + w / 2, y + h / 2, Math.abs(w / 2), Math.abs(h / 2))
  }
  if (shape === 'line') {
    return `M ${point(x, y)} L ${point(x + w, y + h)}`
  }
  if (shape === 'curve') {
    return `M ${point(x, y + h)} C ${point(x + w * .18, y + h * .05)} ${point(x + w * .42, y + h * .05)} ${point(x + w * .5, y + h * .5)} C ${point(x + w * .58, y + h * .95)} ${point(x + w * .82, y + h * .95)} ${point(x + w, y)}`
  }
  if (shape === 'rounded-rect') {
    return roundedRectPath(x, y, w, h, spec.radius)
  }
  if (shape === 'triangle' || shape === 'polygon' || shape === 'star') {
    const cx = x + w / 2
    const cy = y + h / 2
    const rx = Math.abs(w) / 2
    const ry = Math.abs(h) / 2
    const sides = shape === 'triangle' ? 3 : Math.max(3, Math.min(32, Math.round(spec.sides || 5)))
    const star = shape === 'star'
    const points = star ? sides * 2 : sides
    const inset = Math.max(0.05, Math.min(0.95, (spec.starInset || 45) / 100))
    const commands: string[] = []
    for (let i = 0; i < points; i++) {
      const outer = !star || i % 2 === 0
      const rr = outer ? 1 : inset
      const a = -Math.PI / 2 + (i * Math.PI * 2) / points
      const px = cx + Math.cos(a) * rx * rr
      const py = cy + Math.sin(a) * ry * rr
      commands.push(`${i === 0 ? 'M' : 'L'} ${point(px, py)}`)
    }
    commands.push('Z')
    return commands.join(' ')
  }
  return rectPath(x, y, w, h)
}

function isNoColor(value: string): boolean {
  const v = value.trim().toLowerCase()
  return v === 'transparent' || v === 'none'
}

function parsePdfColor(value: string): PdfColor | null {
  const v = value.trim().toLowerCase()
  if (!v || isNoColor(v)) return null
  if (v.startsWith('#')) {
    const hex = v.slice(1)
    const expand = (text: string) => parseInt(text.length === 1 ? text + text : text, 16)
    if (hex.length === 3 || hex.length === 4) {
      const r = expand(hex[0]), g = expand(hex[1]), b = expand(hex[2])
      const a = hex.length === 4 ? expand(hex[3]) / 255 : 1
      if (![r, g, b, a].every(Number.isFinite)) return null
      return { color: rgb(r / 255, g / 255, b / 255), alpha: clamp01(a) }
    }
    if (hex.length === 6 || hex.length === 8) {
      const r = expand(hex.slice(0, 2)), g = expand(hex.slice(2, 4)), b = expand(hex.slice(4, 6))
      const a = hex.length === 8 ? expand(hex.slice(6, 8)) / 255 : 1
      if (![r, g, b, a].every(Number.isFinite)) return null
      return { color: rgb(r / 255, g / 255, b / 255), alpha: clamp01(a) }
    }
    return null
  }
  const match = /^rgba?\(([^)]+)\)$/.exec(v)
  if (!match) return null
  const parts = match[1].split(',').map(part => part.trim())
  if (parts.length < 3) return null
  const channel = (text: string) => {
    const parsed = Number.parseFloat(text)
    if (!Number.isFinite(parsed)) return NaN
    return clamp01(text.endsWith('%') ? parsed / 100 : parsed / 255)
  }
  const r = channel(parts[0]), g = channel(parts[1]), b = channel(parts[2])
  const a = parts[3] === undefined
    ? 1
    : clamp01(parts[3].endsWith('%')
      ? Number.parseFloat(parts[3]) / 100
      : Number.parseFloat(parts[3]))
  if (![r, g, b, a].every(Number.isFinite)) return null
  return { color: rgb(r, g, b), alpha: a }
}

function colorOrBlack(value: string): PdfColor {
  return parsePdfColor(value) ?? { color: rgb(0, 0, 0), alpha: 1 }
}

function shapeDashArray(spec: ShapeSpec, strokeWidth: number): number[] {
  const w = Math.max(1, strokeWidth)
  if (spec.dash === 'dashed') return [w * 3, w * 2]
  if (spec.dash === 'dotted') return [w * 0.25, w * 1.8]
  if (spec.dash === 'custom') {
    return [Math.max(1, spec.dashLength ?? 12), Math.max(1, spec.gapLength ?? 8)]
  }
  return []
}

function pdfLineCap(cap: CanvasLineCap | undefined): LineCapStyle {
  if (cap === 'round') return LineCapStyle.Round
  if (cap === 'square') return LineCapStyle.Projecting
  return LineCapStyle.Butt
}

function arrowPathData(spec: ShapeSpec): string | null {
  if (spec.shape !== 'line' || (!spec.arrowStart && !spec.arrowEnd)) return null
  const x0 = spec.x, y0 = spec.y, x1 = spec.x + spec.w, y1 = spec.y + spec.h
  const angle = Math.atan2(y1 - y0, x1 - x0)
  const len = Math.max(8, (spec.strokeWidth || 2) * 4)
  const spread = Math.PI / 7
  const commands: string[] = []
  const add = (x: number, y: number, a: number) => {
    commands.push(`M ${point(x, y)} L ${point(x - Math.cos(a - spread) * len, y - Math.sin(a - spread) * len)}`)
    commands.push(`M ${point(x, y)} L ${point(x - Math.cos(a + spread) * len, y - Math.sin(a + spread) * len)}`)
  }
  if (spec.arrowEnd) add(x1, y1, angle)
  if (spec.arrowStart) add(x0, y0, angle + Math.PI)
  return commands.join(' ')
}

function drawVectorShape(
  page: PDFPage,
  spec: ShapeSpec,
  layerOpacity: number,
  blendMode: PdfBlendModeName | undefined,
  pageHeight: number,
  pointsPerPixel: number,
): void {
  const common = {
    x: 0,
    y: pageHeight,
    scale: pointsPerPixel,
    blendMode: pdfLibBlendMode(blendMode),
  }

  if (spec.shape === 'line') {
    const stroke = colorOrBlack(spec.stroke || spec.fill || '#ffffff')
    const strokeOpacity = clamp01((spec.strokeOpacity ?? 100) / 100) * stroke.alpha * layerOpacity
    if (strokeOpacity <= 0) return
    const width = Math.max(0.01, spec.strokeWidth || 2)
    const dash = shapeDashArray(spec, width)
    const lineCap = pdfLineCap(spec.lineCap ?? 'round')
    page.drawSvgPath(shapePathData(spec), {
      ...common,
      borderColor: stroke.color,
      borderWidth: width,
      borderOpacity: strokeOpacity,
      borderDashArray: dash.length ? dash : undefined,
      borderLineCap: lineCap,
    })
    const arrows = arrowPathData(spec)
    if (arrows) {
      // The canvas renderer clears the dash pattern before drawing arrowheads.
      page.drawSvgPath(arrows, {
        ...common,
        borderColor: stroke.color,
        borderWidth: width,
        borderOpacity: strokeOpacity,
        borderLineCap: lineCap,
      })
    }
    return
  }

  const fill = spec.fill && !isNoColor(spec.fill) ? colorOrBlack(spec.fill) : null
  const stroke = spec.stroke && !isNoColor(spec.stroke) ? colorOrBlack(spec.stroke) : null
  const fillOpacity = fill
    ? clamp01((spec.fillOpacity ?? 100) / 100) * fill.alpha * layerOpacity
    : 0
  const strokeWidth = Math.max(0, spec.strokeWidth ?? 0)
  const strokeOpacity = stroke && strokeWidth > 0
    ? clamp01((spec.strokeOpacity ?? 100) / 100) * stroke.alpha * layerOpacity
    : 0
  const paintFill = !!fill && fillOpacity > 0
  const paintStroke = !!stroke && strokeOpacity > 0
  if (!paintFill && !paintStroke) return

  const dash = paintStroke ? shapeDashArray(spec, strokeWidth) : []
  page.drawSvgPath(shapePathData(spec), {
    ...common,
    color: paintFill ? fill!.color : undefined,
    opacity: paintFill && fillOpacity < 1 ? fillOpacity : undefined,
    borderColor: paintStroke ? stroke!.color : undefined,
    borderWidth: paintStroke ? strokeWidth : undefined,
    borderOpacity: paintStroke && strokeOpacity < 1 ? strokeOpacity : undefined,
    borderDashArray: paintStroke && dash.length ? dash : undefined,
  })
}

interface PdfLayerGroup {
  /** Page resource name used by the `/OC` marked-content property list. */
  key: string
  ref: PDFRef
}

function layerGroupName(layer: Layer, index: number): string {
  const fallback = `Layer ${index + 1}`
  const name = (layer.name || fallback).replace(/[\r\n\t]+/g, ' ').trim()
  return (name || fallback).slice(0, 200)
}

function createLayerGroup(pdf: PDFDocument, name: string, index: number): PdfLayerGroup {
  // ZPL avoids collisions with pdf-lib's own page resource names.
  const key = `ZPL${index}`
  const ref = pdf.context.register(pdf.context.obj({
    Type: 'OCG',
    Name: PDFHexString.fromText(name),
  }))
  return { key, ref }
}

function beginLayerGroup(page: PDFPage, group: PdfLayerGroup): void {
  page.pushOperators(PDFOperator.of(
    PDFOperatorNames.BeginMarkedContentSequence,
    [PDFName.of('OC'), PDFName.of(group.key)],
  ))
}

function endLayerGroup(page: PDFPage): void {
  page.pushOperators(PDFOperator.of(PDFOperatorNames.EndMarkedContent))
}

/**
 * Register the layer groups on the page. Viewers show the OCGs in their
 * Layers panel; content order and default visibility are unchanged.
 */
function registerLayerGroups(
  pdf: PDFDocument,
  page: PDFPage,
  groups: readonly PdfLayerGroup[],
): void {
  if (!groups.length) return
  const resources = page.node.normalizedEntries().Resources
  let properties = resources.lookupMaybe(PDFName.of('Properties'), PDFDict)
  if (!properties) {
    properties = pdf.context.obj({})
    resources.set(PDFName.of('Properties'), properties)
  }
  for (const group of groups) properties.set(PDFName.of(group.key), group.ref)
}

/**
 * Write the catalog optional-content configuration for every exported layer.
 *
 * The catalog is document-wide, so all pages contribute their groups: a
 * multi-page export lists every layer of every page in one Layers panel.
 *
 * The layers of an imported PDF are already in the catalog, so the layers of
 * the export join them instead of replacing them.
 */
function registerOptionalContent(
  pdf: PDFDocument,
  groups: readonly PdfLayerGroup[],
): void {
  if (!groups.length) return
  const refs = groups.map(group => group.ref)
  const existing = optionalContentProperties(pdf)
  if (!existing) {
    pdf.catalog.set(PDFName.of('OCProperties'), pdf.context.obj({
      OCGs: refs,
      D: pdf.context.obj({
        // The Layers panel is conventionally topmost-first; content order is
        // bottom-to-top, so reverse only the panel order.
        Order: [...refs].reverse(),
        ON: refs,
      }),
    }))
    return
  }
  const list = optionalContentArray(existing, 'OCGs') ?? pdf.context.obj([])
  for (const ref of refs) list.push(ref)
  existing.set(PDFName.of('OCGs'), list)
  const config = optionalContentDict(existing, 'D') ?? pdf.context.obj({})
  const order = optionalContentArray(config, 'Order')
  if (order) {
    for (const ref of refs) order.push(ref)
  } else {
    config.set(PDFName.of('Order'), pdf.context.obj([...refs].reverse()))
  }
  const on = optionalContentArray(config, 'ON')
  if (on) {
    for (const ref of refs) on.push(ref)
  } else {
    config.set(PDFName.of('ON'), pdf.context.obj(refs))
  }
  existing.set(PDFName.of('D'), config)
}

/** The optional-content properties of the catalog, when it has them. */
function optionalContentProperties(pdf: PDFDocument): PDFDict | null {
  try {
    return pdf.catalog.lookupMaybe(PDFName.of('OCProperties'), PDFDict) ?? null
  } catch {
    return null
  }
}

/** An entry of the optional-content properties, when it has that type. */
function optionalContentArray(dict: PDFDict, key: string): PDFArray | null {
  try {
    return dict.lookupMaybe(PDFName.of(key), PDFArray) ?? null
  } catch {
    return null
  }
}

/** An entry of the optional-content properties, when it has that type. */
function optionalContentDict(dict: PDFDict, key: string): PDFDict | null {
  try {
    return dict.lookupMaybe(PDFName.of(key), PDFDict) ?? null
  } catch {
    return null
  }
}

function surfaceFor(
  layer: Layer,
  prepareLayer: (layer: Layer) => HTMLCanvasElement | null,
): LayerSurface | null {
  if (layer.kind === 'raster' && layer.canvas) {
    const needsPrepared = (layer.maskEnabled && layer.mask) ||
      (layer.vectorMask && layer.vectorMask.enabled !== false) ||
      !!layer.fx
    if (!needsPrepared) {
      return { canvas: layer.canvas, x: layer.offsetX ?? 0, y: layer.offsetY ?? 0 }
    }
  }
  const prepared = prepareLayer(layer)
  return prepared ? { canvas: prepared, x: 0, y: 0 } : null
}

/**
 * The reason why a whole document cannot be written as PDF objects.
 *
 * A channel target, a live preview, a stroke in progress or a layer being
 * dragged change the picture of the document itself, so every page of the
 * export has to be a picture.
 */
function documentFallbackReason(doc: PsDocument): string | null {
  if (doc.channelTarget && doc.channelTarget !== 'composite') return 'a channel target is active'
  if (doc.channelView && doc.channelView !== 'rgb') return 'the channel view is not RGB'
  if (doc.previewAdjustment) return 'a live adjustment preview is active'
  if (doc.previewFilter) return 'a live filter preview is active'
  if (doc._stroke) return 'a brush stroke is in progress'
  if (doc._liveDrag) return 'a layer drag is in progress'
  return null
}

/**
 * The reason why a page cannot be written as PDF objects.
 *
 * An adjustment layer changes the layers below it, a clipped layer needs the
 * picture of the layers it is clipped to, a Blend If range depends on the
 * backdrop and a blend mode that PDF does not know cannot be written. Such a
 * page is rasterized on its own, so the other pages of the document keep their
 * text, their vectors and their images.
 */
function pageFallbackReason(layers: readonly Layer[]): string | null {
  const visible = layers.filter(layer => layer.visible && (layer.opacity ?? 100) > 0)
  if (visible.some(layer => layer.clipped)) return 'clipped layers require group compositing'
  if (visible.some(layer => layer.kind === 'adjustment')) return 'adjustment layers affect the composite below them'
  if (visible.some(layer => layer.blendIf)) return 'Blend If ranges depend on the backdrop'
  for (const layer of visible) {
    if (pdfBlendModeFor(layer.blendMode) === null) {
      return `the "${layer.blendMode}" blend mode is not available in PDF`
    }
  }
  return null
}

function assertPageSize(width: number, height: number): void {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error('Invalid PDF page dimensions')
  }
  if (width > MAX_PDF_PAGE_POINTS || height > MAX_PDF_PAGE_POINTS) {
    throw new Error('PDF page dimensions exceed supported limits')
  }
}

/**
 * Create one AcroForm signature widget at an exact page rectangle. The widget
 * has a dashed appearance stream so readers show a signable area; signing
 * replaces that appearance with the signer's signature without touching the
 * page content.
 */
function addSignatureWidget(
  pdf: PDFDocument,
  page: PDFPage,
  fieldName: string,
  x: number,
  y: number,
  width: number,
  height: number,
  source?: PdfSignatureSource,
  groupRef?: PDFRef,
  appearance?: PDFRef | null,
  sourceAnnotations?: PdfSourceIndex | null,
  registry?: PdfFormFieldRegistry,
): PDFRef {
  // The appearance of the source is kept when there is one, so an imported
  // signature field still shows the mark it carried. A field without one gets
  // the empty box that shows where the signature belongs.
  const appearanceRef = appearance ?? pdf.context.register(pdf.context.formXObject([
    pushGraphicsState(),
    setStrokingRgbColor(0.55, 0.55, 0.55),
    setLineWidth(0.75),
    setDashPattern([4, 3], 0),
    rectangle(0.5, 0.5, Math.max(0.1, width - 1), Math.max(0.1, height - 1)),
    stroke(),
    popGraphicsState(),
  ], { BBox: [0, 0, width, height] }))

  const widget = pdf.context.obj({
    Type: 'Annot',
    Subtype: 'Widget',
    FT: 'Sig',
    Rect: [x, y, x + width, y + height],
    T: PDFString.of(fieldName),
    F: PDF_ANNOTATION_PRINT,
    P: page.ref,
    AP: { N: appearanceRef },
  })
  if (source) {
    // The flags of the source decide whether the widget is shown or locked.
    writeWidgetFlags(pdf, widget, sourceAnnotations ?? null, source.pageNumber, source.pdfRect,
      source.sourceId, source.ordinal)
  }
  let fieldFlags = 0
  if (source?.readOnly) fieldFlags |= 1
  if (source?.required) fieldFlags |= 2
  if (source && !source.exportable) fieldFlags |= PDF_FIELD_FLAG_NO_EXPORT
  if (fieldFlags) widget.set(PDFName.of('Ff'), pdf.context.obj(fieldFlags))
  if (source?.tooltip) {
    widget.set(PDFName.of('TU'), PDFHexString.fromText(source.tooltip))
  }
  // The name of the source field is kept, so a tool that fills the form finds
  // the field under the name it has in the imported document.
  if (source) writeSourceFieldName(pdf, widget, source.fieldName ?? '')
  if (source?.mappingName) {
    // `/TM` binds the field to a named entry of the data model of the
    // document. PDF 2.0 uses it to fill the field from an external dataset.
    writeMappingName(pdf, widget, source.mappingName)
  }
  if (source?.partialName) {
    // `/TI` names one part of a field that is split across several pages.
    writePartialName(widget, source.partialName)
  }
  // Annotation visibility follows the same optional-content group as the layer.
  if (groupRef) widget.set(PDFName.of('OC'), groupRef)
  const widgetRef = pdf.context.register(widget)
  page.node.addAnnot(widgetRef)
  const form = pdf.getForm()
  form.acroForm.addField(widgetRef)
  // A widget may run an action of its own, even when the field has none.
  if (registry && source) {
    registry.pendingActions.push({
      dict: widget,
      fieldName: '',
      widget: { pageNumber: source.pageNumber, rect: source.pdfRect },
    })
  }
  // SignaturesExist; signing tools may add their own append-only flag later.
  form.acroForm.dict.set(PDFName.of('SigFlags'), pdf.context.obj(1))
  return widgetRef
}

/** Add the optional empty signature widget in the page's bottom-right corner. */
function addSignatureField(
  pdf: PDFDocument,
  page: PDFPage,
  pageWidth: number,
  pageHeight: number,
  options: PdfSignatureFieldOptions,
): void {
  const width = Math.max(12, Math.min(options.width ?? 180, pageWidth * 0.8))
  const height = Math.max(12, Math.min(options.height ?? 54, pageHeight * 0.5))
  const margin = Math.max(0, Math.min(options.margin ?? 18, Math.min(pageWidth, pageHeight) / 4))
  const x = pageWidth - width - margin
  const y = margin
  const fieldName = uniqueFieldName(pdf, options.name?.trim() || 'Signature', 'Signature')
  addSignatureWidget(pdf, page, fieldName, x, y, width, height)
}

async function encodePng(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(value => value ? resolve(value) : reject(new Error('PNG encoding failed')), 'image/png')
  })
  if (blob.type !== 'image/png') throw new Error('PDF layer export requires PNG data')
  const bytes = new Uint8Array(await blob.arrayBuffer())
  if (bytes.length < 8 || bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47) {
    throw new Error('Invalid PNG for PDF layer')
  }
  return bytes
}

async function drawLayerSurface(
  pdf: PDFDocument,
  page: PDFPage,
  surface: LayerSurface,
  pageHeight: number,
  pointsPerPixel: number,
  opacity: number,
  blendMode: PdfBlendModeName | undefined,
): Promise<void> {
  const canvas = surface.canvas
  if (!canvas.width || !canvas.height || canvas.width * canvas.height > MAX_LAYER_PIXELS) {
    throw new Error('A layer is too large for PDF export')
  }
  const png = await encodePng(canvas)
  const image = await pdf.embedPng(png)
  page.drawImage(image, {
    x: surface.x * pointsPerPixel,
    y: pageHeight - (surface.y + canvas.height) * pointsPerPixel,
    width: canvas.width * pointsPerPixel,
    height: canvas.height * pointsPerPixel,
    opacity: opacity < 1 ? opacity : undefined,
    blendMode: pdfLibBlendMode(blendMode),
  })
}

/**
 * The original appearances of an annotation in the imported PDF.
 *
 * A stamp, a note or a markup often carries a custom appearance. The original
 * streams are copied from the retained source bytes, so the exported annotation
 * looks exactly like the imported one instead of a generated placeholder. The
 * face the reader shows while the annotation is pressed or hovered is copied
 * as well.
 */
function sourceAnnotationAppearances(
  source: PdfSourceIndex | null,
  pdf: PDFDocument,
  pageNumber: number,
  subtype: string,
  rect: number[] | null,
  sourceId?: string,
  ordinal?: number,
): PDFDict | null {
  if (!source || !rect) return null
  const appearances = source.appearances(pdf, pageNumber, subtype, rect, sourceId, ordinal)
  if (!appearances) return null
  const dict = pdf.context.obj({})
  if (appearances.normal) dict.set(PDFName.of('N'), appearances.normal)
  if (appearances.down) dict.set(PDFName.of('D'), appearances.down)
  if (appearances.rollover) dict.set(PDFName.of('R'), appearances.rollover)
  if (dict.keys().length === 0) return null
  return dict
}

/**
 * True when the appearance of the source annotation belongs to one mark only.
 *
 * An ink annotation holds a stroke for every line the pen drew, and a text
 * markup holds a quad for every line of text it covers. The import turns every
 * stroke and every quad into a layer of its own, so the appearance of the
 * source covers all of them at once. Copying it onto one of the marks would
 * paint every mark again, so only an annotation with a single mark keeps it.
 */
function sourceAppearanceFitsMark(
  source: PdfSourceIndex | null,
  pageNumber: number,
  subtype: string,
  rect: readonly number[] | null,
  sourceId?: string,
  ordinal?: number,
): boolean {
  if (!source) return false
  return source.appearanceParts(pageNumber, subtype, rect, sourceId, ordinal) <= 1
}

/**
 * True when the annotation of the export still shows what the source showed.
 *
 * The appearance of an imported annotation is copied into the export, so the
 * exact look of the source survives. The copy belongs to the mark of the
 * source: when the user changes the color, the size or the points of the
 * annotation in the editor, the copy would show the old mark, so the export
 * draws the annotation itself instead.
 *
 * A layer without a key comes from a document that was imported before the key
 * existed, so its appearance is kept as it was.
 */
function annotationMatchesSource(layer: Layer): boolean {
  const key = layer.pdfSource?.sourceShapeKey
  if (typeof key !== 'string' || !key) return true
  return pdfLayerKey(layer) === key
}

/**
 * The key of the source annotation a layer stands for.
 *
 * One annotation of the source may become many layers: a highlight has a layer
 * for every quad and an ink annotation has a layer for every stroke. The layers
 * of one annotation share its page, its subtype and its rectangle.
 */
function sourceAnnotationKey(layer: Layer): string | null {
  const source = layer.pdfSource
  if (!source || source.sourceFormat !== 'pdf') return null
  const subtype = typeof source.sourceAnnotationSubtype === 'string'
    ? source.sourceAnnotationSubtype : ''
  const rect = source.sourcePdfRect
  const pageNumber = pdfSourcePageNumberForExport(source)
  if (!subtype || pageNumber === null || !Array.isArray(rect) || rect.length !== 4) return null
  const sourceId = normalizePdfAnnotationId(source.sourceAnnotationId)
  if (sourceId) return `id:${sourceId}`
  const values = rect.slice(0, 4).map(value => Math.round(Number(value) * 1000) / 1000)
  if (values.some(value => !Number.isFinite(value))) return null
  const [x0, y0, x1, y1] = values
  const rectKey = [
    Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1),
  ].join(',')
  const ordinal = source.sourceAnnotationOrdinal
  if (Number.isSafeInteger(ordinal) && (ordinal as number) >= 0) {
    // The fallback ordinal is local to one subtype/rectangle tuple. The
    // rectangle therefore remains part of its key; otherwise the first mark
    // of two different tuples would be grouped as one source annotation.
    return `ordinal:${pageNumber}|${subtype}|${rectKey}|${ordinal as number}`
  }
  return `geometry:${pageNumber}|${subtype}|${rectKey}`
}

/**
 * The source annotations whose mark the user changed.
 *
 * The appearance of the source covers the whole annotation, so when one layer
 * of an annotation changes, every layer of that annotation is drawn again by
 * the export. Otherwise the mark of the source would show through the changed
 * one.
 */
function changedSourceAnnotations(layers: readonly Layer[]): Set<string> {
  const unchanged = new Map<string, boolean>()
  for (const layer of layers) {
    const key = sourceAnnotationKey(layer)
    if (!key) continue
    unchanged.set(key, (unchanged.get(key) ?? true) && annotationMatchesSource(layer))
  }
  const changed = new Set<string>()
  for (const [key, same] of unchanged) if (!same) changed.add(key)
  return changed
}

/**
 * True when the annotation of the export may keep the appearance of the source.
 *
 * The appearance belongs to the whole annotation of the source, so it is only
 * kept when no layer of that annotation changed.
 *
 * A layer whose mark the import described with a key is compared with that key.
 * A layer without a key comes from a document that was imported before the key
 * existed, so its appearance is kept as it was. The text of a free-text
 * annotation is an exception: the key of its text tells whether the user wrote
 * something else, so the appearance of the source is only kept when the key is
 * known.
 */
function keepsSourceAppearance(
  layer: Layer,
  changed: ReadonlySet<string>,
  needsKey = false,
): boolean {
  if (needsKey && typeof layer.pdfSource?.sourceShapeKey !== 'string') return false
  if (!annotationMatchesSource(layer)) return false
  const key = sourceAnnotationKey(layer)
  return key ? !changed.has(key) : true
}

/**
 * Copy the details of the source annotation into the annotation of the export.
 *
 * The editor models the mark of an annotation, not every entry of it. The
 * subject, the state, the reply information and the rich content of the source
 * are copied, so an imported comment keeps its details. The entries the export
 * writes itself are not touched.
 *
 * The border, the opacity and the interior colour of the source belong to its
 * mark, so they are only copied while the mark is unchanged. A mark the user
 * changed is drawn by the export, and the look of the source would not fit it
 * anymore.
 *
 * The action of the source is copied as well: a comment can open a page or a
 * file when it is clicked, and that belongs to the comment and not to its mark.
 */
function copySourceAnnotationDetails(
  annotation: PDFDict,
  source: PdfSourceIndex | null,
  pdf: PDFDocument,
  pageNumber: number,
  subtype: string,
  rect: readonly number[] | null,
  unchanged: boolean,
  look: boolean,
  keepScripts: boolean,
  sourceId?: string,
  ordinal?: number,
): void {
  if (!source) return
  const details = source.annotationDetails(pdf, pageNumber, subtype, rect, sourceId, ordinal)
  if (!details) return
  for (const [key, value] of details.entries) annotation.set(key, value)
  if (look) {
    for (const [key, value] of details.look) annotation.set(key, value)
  }
  // The action of the source is copied once every page of the export exists,
  // because a jump points at a page of the source.
  source.keepAnnotationActions(
    pdf, annotation, pageNumber, subtype, rect, keepScripts, sourceId, ordinal)
  if (details.flags !== null) {
    annotation.set(PDFName.of('F'), PDFNumber.of(details.flags))
  }
  // The appearance state only exists when the appearance of the source is used.
  // A state belongs to a dictionary of states, so it is only written when the
  // export kept that dictionary.
  if (unchanged && details.appearanceState) {
    const appearance = annotation.lookupMaybe(PDFName.of('AP'), PDFDict)
    const normal = appearance?.lookup(PDFName.of('N'))
    if (normal instanceof PDFDict) {
      annotation.set(PDFName.of('AS'), PDFName.of(details.appearanceState))
    }
  }
  // A reply points at the annotation it answers. The pointer of the source
  // names an annotation of the source, so the export points at the annotation
  // it really wrote. A parent that is written later is completed at the end
  // of the export.
  if (details.reply) {
    const parent = source.writtenRef(pdf, details.reply)
    if (parent) annotation.set(PDFName.of('IRT'), parent)
    else source.deferReply(pdf, annotation, details.reply)
  }
}

/**
 * The original appearance of an imported form control.
 *
 * A recovered field keeps the look of the imported control: the original
 * appearance stream is copied from the retained source bytes, so the border,
 * the background and the text of the widget stay exactly as they were. The
 * copy is only used while the value of the field is the imported one; an
 * edited field gets a generated appearance that shows its new value.
 */
function sourceWidgetAppearance(
  source: PdfSourceIndex | null,
  pdf: PDFDocument,
  layer: Layer,
): PDFRef | null {
  if (!source) return null
  const info = layer.pdfSource
  if (!info || info.sourceFormat !== 'pdf') return null
  const pageNumber = pdfSourcePageNumberForExport(info)
  if (pageNumber === null) return null
  const rect = info.sourcePdfRect
  if (!Array.isArray(rect) || rect.length !== 4 ||
      !rect.every(value => typeof value === 'number' && Number.isFinite(value))) return null
  const identity = pdfSourceAnnotationIdentity(info)
  return source.appearance(
    pdf, pageNumber, 'Widget', rect as number[], identity.sourceId, identity.ordinal)
}

/**
 * True when the source keeps the control of the layer out of sight.
 *
 * A hidden, invisible or out-of-view widget is not displayed by a reader, so
 * the export paints nothing for it. Its field is still written, so the form of
 * the page keeps the control and its value.
 */
function isHiddenPdfControl(source: PdfSourceIndex | null, layer: Layer): boolean {
  const info = layer.pdfSource
  if (!info || info.sourceFormat !== 'pdf') return false
  if (info.sourceHidden === true) return true
  // PDF.js drops the invisible flag of a widget, so the flags of the source
  // are read from the retained bytes.
  const place = sourceWidgetPlace(layer)
  const flags = source?.annotationFlags(
    place.pageNumber, 'Widget', place.rect, place.sourceId, place.ordinal)
  if (flags === null || flags === undefined) return false
  return (flags & (PDF_ANNOTATION_INVISIBLE | PDF_ANNOTATION_HIDDEN |
    PDF_ANNOTATION_NO_VIEW)) !== 0
}

/**
 * The place of a recovered widget in the source document.
 *
 * The rectangle is the one of the source PDF, so the widget can be found in
 * the retained source bytes.
 */
function sourceWidgetPlace(layer: Layer): {
  pageNumber: number
  rect: number[] | null
  sourceId?: string
  ordinal?: number
} {
  const info = layer.pdfSource
  if (!info || info.sourceFormat !== 'pdf') {
    return { pageNumber: 0, rect: null }
  }
  const pageNumber = pdfSourcePageNumberForExport(info) ?? 0
  const raw = info?.sourcePdfRect
  const rect = Array.isArray(raw) && raw.length === 4 &&
    raw.every(value => typeof value === 'number' && Number.isFinite(value))
    ? (raw as number[]).slice()
    : null
  const identity = pdfSourceAnnotationIdentity(info ?? {})
  return { pageNumber, rect, ...identity }
}

/**
 * Keep the annotation flags (`/F`) and the highlighting mode (`/H`) of a widget
 * of the source.
 *
 * The flags decide whether a widget is shown, printed or locked. An invisible
 * widget of the source stays invisible in the export and a locked widget stays
 * locked. The print flag is always set, so a control stays on the paper. The
 * highlighting mode is the effect a reader shows while the control is pressed.
 */
function writeWidgetFlags(
  pdf: PDFDocument,
  widget: PDFDict,
  source: PdfSourceIndex | null,
  pageNumber: number,
  rect: readonly number[] | null,
  sourceId?: string,
  ordinal?: number,
): void {
  const flags = source?.annotationFlags(
    pageNumber, 'Widget', rect, sourceId, ordinal)
  if (flags !== null && flags !== undefined) {
    widget.set(PDFName.of('F'), pdf.context.obj(flags | PDF_ANNOTATION_PRINT))
  }
  const highlighting = source?.widgetHighlightingMode(
    pageNumber, rect, sourceId, ordinal)
  if (highlighting) widget.set(PDFName.of('H'), PDFName.of(highlighting))
}

/** The rectangle of a recovered widget, in the pixels of the rendered page. */
function pdfWidgetBounds(layer: Layer): TextFieldBounds | null {
  const raw = layer.pdfSource?.sourceWidgetRect
  if (!Array.isArray(raw) || raw.length !== 4 ||
      !raw.every(value => typeof value === 'number' && Number.isFinite(value))) return null
  const [x, top, width, height] = raw as number[]
  if (!(width > 0 && height > 0)) return null
  return { x, top, width, height }
}

/**
 * Draw the appearance of an imported widget as a static picture.
 *
 * A recovered control whose text cannot be laid out with the bundled fonts
 * would disappear from a page that is written from the original content. The
 * original appearance of the widget is drawn instead, so the page keeps the
 * control, even though it can no longer be filled.
 */
function drawSourceWidgetAppearance(
  pdf: PDFDocument,
  page: PDFPage,
  layer: Layer,
  pageHeight: number,
  pointsPerPixel: number,
  sourceAnnotations: PdfSourceIndex | null,
): boolean {
  const appearance = sourceWidgetAppearance(sourceAnnotations, pdf, layer)
  if (!appearance) return false
  const bounds = pdfWidgetBounds(layer)
  if (!bounds) return false
  const stream = pdf.context.lookup(appearance)
  if (!(stream instanceof PDFStream)) return false
  // An appearance with its own transform is painted in a space this writer
  // cannot place, so the control keeps the recovered shape instead. The
  // identity matrix is the common case and changes nothing.
  const matrix = stream.dict.lookupMaybe(PDFName.of('Matrix'), PDFArray)
  if (matrix) {
    const values = [0, 1, 2, 3, 4, 5].map(index =>
      matrix.lookupMaybe(index, PDFNumber)?.asNumber())
    const identity = values[0] === 1 && values[1] === 0 && values[2] === 0 &&
      values[3] === 1 && values[4] === 0 && values[5] === 0
    if (!identity) return false
  }
  const box = stream.dict.lookupMaybe(PDFName.of('BBox'), PDFArray)
  if (!box || box.size() < 4) return false
  const left = box.lookupMaybe(0, PDFNumber)?.asNumber()
  const bottom = box.lookupMaybe(1, PDFNumber)?.asNumber()
  const right = box.lookupMaybe(2, PDFNumber)?.asNumber()
  const top = box.lookupMaybe(3, PDFNumber)?.asNumber()
  if (left === undefined || bottom === undefined || right === undefined || top === undefined) {
    return false
  }
  const width = Math.abs(right - left)
  const height = Math.abs(top - bottom)
  if (!(width > 0 && height > 0)) return false
  const x = bounds.x * pointsPerPixel
  const y = pageHeight - (bounds.top + bounds.height) * pointsPerPixel
  const scaleX = bounds.width * pointsPerPixel / width
  const scaleY = bounds.height * pointsPerPixel / height
  const key = page.node.newXObject(`SourceWidget${pdfSourceWidgetCounter++}`, appearance)
  page.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(scaleX, 0, 0, scaleY, x, y),
    drawObject(key),
    popGraphicsState(),
  )
  return true
}

/**
 * Draw the appearances of the annotations that the import did not recover.
 *
 * The content of a page does not hold its annotations, so an annotation that
 * the editor cannot write back would vanish from a page that is written from
 * the original content. The appearance of the source annotation is drawn
 * instead, so the mark stays where the source showed it. The annotation
 * itself is not written back, so the mark is a picture and not a comment.
 */
function drawSourceAnnotationAppearances(
  page: PDFPage,
  appearances: readonly StaticPdfAppearance[],
): void {
  appearances.forEach((entry, index) => {
    const key = page.node.newXObject(`SourceAnnotation${index}`, entry.appearance)
    page.pushOperators(
      pushGraphicsState(),
      concatTransformationMatrix(
        entry.matrix[0], entry.matrix[1], entry.matrix[2],
        entry.matrix[3], entry.matrix[4], entry.matrix[5]),
      drawObject(key),
      popGraphicsState(),
    )
  })
}

/**
 * Empty the appearance of an annotation.
 *
 * A page that is written as a picture already shows the mark of the
 * annotations and the controls it carries, so the object must not paint it a
 * second time. An empty appearance keeps the object real: its comment, its
 * author and its dates stay in the file, and a reader that opens the
 * annotation still shows it.
 *
 * An annotation without an appearance paints nothing, so it is left alone. A
 * state dictionary keeps every state of a control, so each of them is emptied
 * instead of the dictionary itself.
 */
function blankPdfAppearance(pdf: PDFDocument, annotation: PDFDict): void {
  const appearance = annotation.lookupMaybe(PDFName.of('AP'), PDFDict)
  if (!appearance) return
  const rect = annotation.lookupMaybe(PDFName.of('Rect'), PDFArray)
  if (!rect) return
  const left = rect.lookupMaybe(0, PDFNumber)?.asNumber()
  const bottom = rect.lookupMaybe(1, PDFNumber)?.asNumber()
  const right = rect.lookupMaybe(2, PDFNumber)?.asNumber()
  const top = rect.lookupMaybe(3, PDFNumber)?.asNumber()
  if (left === undefined || bottom === undefined || right === undefined || top === undefined) {
    return
  }
  const width = Math.abs(right - left)
  const height = Math.abs(top - bottom)
  if (!(width > 0 && height > 0)) return
  const empty = pdf.context.formXObject([], {
    BBox: [0, 0, width, height],
    Matrix: [1, 0, 0, 1, 0, 0],
    Resources: {},
  })
  const emptyRef = pdf.context.register(empty)
  for (const key of ['N', 'D', 'R']) {
    const raw = appearance.get(PDFName.of(key))
    if (!raw) continue
    const value = pdf.context.lookup(raw)
    if (value instanceof PDFDict) {
      // A state dictionary holds the appearance of every state of a control.
      for (const state of value.keys()) value.set(state, emptyRef)
      continue
    }
    appearance.set(PDFName.of(key), emptyRef)
  }
}

/**
 * Empty the appearance of every annotation a page gained since a mark.
 *
 * The mark of an object is often already part of the picture of the page, so
 * the object must not paint it a second time. The objects stay real: their
 * comment, their author and their dates remain in the file.
 */
function blankPdfAppearancesSince(pdf: PDFDocument, page: PDFPage, mark: number): void {
  const annotations = page.node.Annots()
  if (!annotations) return
  for (let index = mark; index < annotations.size(); index++) {
    const raw = annotations.get(index)
    const annotation = raw instanceof PDFDict ? raw : pdf.context.lookup(raw)
    if (!(annotation instanceof PDFDict)) continue
    // The window of a note opens beside the page, so it is not part of the
    // picture of the page and keeps its own appearance.
    if (annotation.lookupMaybe(PDFName.of('Subtype'), PDFName)?.decodeText() === 'Popup') {
      continue
    }
    blankPdfAppearance(pdf, annotation)
  }
}

/**
 * True when a layer becomes an object of the export: a link, an annotation or
 * a form control.
 *
 * A hidden layer of an imported PDF still stands for an object of the source,
 * so it is written even though the page shows it already.
 */
function pdfLayerHasObject(layer: Layer): boolean {
  const hidden = !layer.visible &&
    (isRecoveredPdfAnnotation(layer) || isRecoveredPdfForm(layer))
  if (!layer.visible && !hidden) return false
  return !!pdfLinkSource(layer) || !!pdfMarkupSource(layer) || !!pdfNoteSource(layer) ||
    !!pdfStampSource(layer) || !!pdfAttachmentSource(layer) || !!pdfFreeTextSource(layer) ||
    !!pdfDrawingSource(layer) || !!pdfSignatureFieldSource(layer) ||
    isRecoveredPdfForm(layer)
}

/**
 * The exported PDF points per source PDF point of a page.
 *
 * The source page may scale its user space units, so a length kept in source
 * points (a widget border width) has to be scaled by this factor.
 */
function pdfPageUnitFactor(layers: readonly Layer[], scale: number | undefined): number {
  const image = layers.find(layer => layer.pdfSource?.visualReference === true)
  const userUnit = Number(image?.pdfSource?.sourceUserUnit)
  return (Number.isFinite(userUnit) && userUnit > 0 ? userUnit : 1) * (scale ?? 1)
}

/**
 * The layers that make up the picture of a rasterized page.
 *
 * A page that is written as a picture cannot paint an annotation twice. When
 * the picture is built from the recovered layers of an imported page, the
 * recovered annotations and controls are left out of it: they are written as
 * real objects and paint their own mark.
 */
function rasterizedPictureLayers(layers: readonly Layer[]): Layer[] {
  // The page image of the import shows the marks of the source, because PDF.js
  // painted the annotations and the controls of the source into it.
  if (layers.some(layer => layer.pdfSource?.visualReference === true)) return [...layers]
  return layers.filter(layer => {
    if (!isRecoveredPdfAnnotation(layer) && !isRecoveredPdfForm(layer)) return true
    // A layer the import hid is written as a real object, so it is left out of
    // the picture of the page.
    return layer.pdfSource?.defaultHidden !== true
  })
}

/**
 * True when the picture of a rasterized page already shows the mark of a
 * layer, so the object of the layer must not paint it a second time.
 *
 * The page image of the import shows every mark of the source. A layer the
 * user showed is painted into the picture of the page as well.
 */
function rasterizedShowsMark(layers: readonly Layer[], layer: Layer): boolean {
  if (layers.some(entry => entry.pdfSource?.visualReference === true)) return true
  return layer.visible && layer.pdfSource?.defaultHidden !== true
}

/**
 * True when the picture of a rasterized page already shows the mark of the
 * source.
 *
 * The page image of the import shows every mark of the source, so an
 * annotation that is written onto such a page must not paint its mark a
 * second time.
 */
function rasterizedShowsSourceMarks(layers: readonly Layer[]): boolean {
  return layers.some(layer => layer.pdfSource?.visualReference === true && layer.visible)
}

/** One flattened PDF page: the layers it renders and its size in document pixels. */interface FlattenedPage {
  layers: Layer[]
  /** Page width in document pixels. */
  width: number
  /** Page height in document pixels. */
  height: number
  /** Source page number (1-based), or 0 for a document without PDF pages. */
  pageNumber: number
}

/**
 * The metadata of an export.
 *
 * The document information of an imported PDF is the base of the metadata, so
 * the title, the author and the keywords of the source survive the export.
 * The values the export carries win. A caller that does not ask for metadata
 * does not get the metadata of the source either.
 */
function exportMetadata(
  source: PdfMetadata | undefined,
  exportInfo: PdfMetadata | undefined,
): PdfMetadata | undefined {
  if (!exportInfo) return undefined
  return mergePdfMetadata(source, exportInfo)
}

async function flattenedPdf(
  doc: PsDocument,
  referenceLayers: readonly Layer[],
  reason: string,
  width: number,
  height: number,
  ppi: number,
  quality: number,
  options: VectorPdfOptions,
  exportPages: readonly PdfPageExport[] = [],
): Promise<VectorPdfResult> {
  // An imported PDF keeps one page per source page. A fallback must not drop
  // them, so every page is flattened on its own when the caller can render a
  // single page.
  const sources: PdfPageSource[] = []
  const pages: FlattenedPage[] = []
  if (exportPages.length && options.flattenPage) {
    for (const [index, page] of exportPages.entries()) {
      const canvas = options.flattenPage(page.layers, page.group.width, page.group.height)
      if (!canvas || !canvas.width || !canvas.height) {
        // The document composite cannot replace a failed page renderer. It
        // would collapse a multi-page import to one page and could bypass the
        // page-local redaction of hidden or excluded recovered objects.
        throw new Error(`PDF page ${index + 1} flatten failed`)
      }
      sources.push({
        canvas,
        width: page.group.width * page.group.pointsPerPixel,
        height: page.group.height * page.group.pointsPerPixel,
      })
      pages.push({
        layers: page.layers,
        width: page.group.width,
        height: page.group.height,
        pageNumber: page.group.pageNumber,
      })
    }
  }
  if (!sources.length) {
    if (exportPages.length) {
      // Every imported page must use its own page-local layers. The document
      // composite can restore a hidden or excluded recovered object because it
      // renders the live stack instead of the redacted page clone.
      throw new Error('PDF per-page flattening is unavailable')
    }
    const canvas = options.flatten()
    if (!canvas || !canvas.width || !canvas.height) throw new Error('PDF flatten failed')
    sources.push({ canvas, width, height })
    // The per-page renderer was unavailable. The document composite is the
    // fallback, while its bookmark still points at the exported page.
    pages.push({
      layers: [...referenceLayers],
      width: doc.width,
      height: doc.height,
      pageNumber: exportPages.length === 1 ? exportPages[0].group.pageNumber : 0,
    })
  }
  const outline = doc.pdfSource?.outline
  // The files and the viewer settings of the source document are copied into
  // the flattened export as well.
  const sourceIndex = await PdfSourceIndex.load(doc.pdfSource?.bytes)
  // The document information of the source document is kept as well, so the
  // title, the author and the keywords of an imported PDF survive the
  // fallback. The values the export carries win.
  const metadata = exportMetadata(sourceIndex?.documentInfo(), options.metadata)
  const documentInfo = !!metadata && !!sourceIndex?.documentInfo() &&
    Object.keys(sourceIndex.documentInfo()).length > 0
  const blob = await canvasPageSourcesToPdf(sources, ppi, quality, {
    metadata,
    xmp: metadata ? pdfXmpPacket(doc.metadata, metadata) : undefined,
  })
  let signedBlob = blob
  let signatureFields = 0
  let bookmarks = 0
  let attachments = 0
  let namedDestinations = 0
  let openAction = false
  let pageTransitions = 0
  let pageThumbnails = 0
  let threads = 0
  let beads = 0
  let carriedAnnotations = 0
  let outputIntents = 0
  let documentDetails = 0
  let associatedFiles = 0
  let calculationOrder = 0
  const counters: PdfExportCounters = {
    vectorLayers: 0, textLayers: 0, textFields: 0, buttonFields: 0, choiceFields: 0,
    signatureFields: 0, linkAnnotations: 0, stampAnnotations: 0, noteAnnotations: 0,
    markupAnnotations: 0, freeTextAnnotations: 0, drawingAnnotations: 0,
    attachmentAnnotations: 0, rasterLayers: 0,
  }
  const allGroups: PdfLayerGroup[] = []
  const pageWork = pages.map(page => {
    // A flat page paints the words into the page image, so the recovered text
    // is added back as an invisible text layer. The page stays selectable,
    // searchable and copyable even though the fallback writes no real text.
    const invisibleText = pdfInvisibleTextLayers(page.layers, true)
    // The objects of the page are written even though the page is a picture:
    // a link stays clickable, a comment keeps its text and a form control
    // stays fillable.
    const objects = page.layers.some(layer => pdfLayerHasObject(layer))
    // The words of the editor are pixels in the picture, so they are written
    // again as invisible text.
    const editorText = pdfEditorTextLayers(page.layers)
    return { invisibleText, objects, editorText }
  })
  const hasWork = pageWork.some(work =>
    work.invisibleText.length || work.objects || work.editorText.length)
  if (options.signatureField || hasWork || outline?.length || sourceIndex) {
    const pdf = await PDFDocument.load(
      new Uint8Array(await blob.arrayBuffer()), { updateMetadata: false })
    const pdfPages = pdf.getPages()
    // Every page of the export is known, so a link may point at another one.
    const linkTargets = new Map<number, { page: PDFPage; pointsPerPixel: number }>()
    const pageScales = pdfPages.map((page, index) => {
      const descriptor = pages[index]
      const pointsPerPixel = descriptor && descriptor.width > 0
        ? page.getWidth() / descriptor.width
        : 1
      if (descriptor?.pageNumber) {
        linkTargets.set(descriptor.pageNumber, { page, pointsPerPixel })
      }
      return pointsPerPixel
    })
    const pendingLinks: PendingPdfLink[] = []
    const targetPages = new Set(linkTargets.keys())
    // The pages of the export, so a jump of an annotation can point at one.
    const pageMap = new Map<number, PDFPage>()
    for (const [index, page] of pdfPages.entries()) {
      const descriptor = pages[index]
      if (descriptor?.pageNumber) pageMap.set(descriptor.pageNumber, page)
    }
    const fonts = new PdfFontProvider(pdf, options.fontLoader)
    const formFieldRegistry: PdfFormFieldRegistry = {
      text: new Map(), choice: new Map(), calculation: new Map(), pendingActions: [],
      pendingSignatures: [],
    }
    const markupComments = new Set<string>()
    for (const [index, page] of pdfPages.entries()) {
      const work = pageWork[index]
      const descriptor = pages[index]
      if (!work || !descriptor) continue
      // The document pixels of the page map to its PDF points.
      const pointsPerPixel = pageScales[index]
      if (options.signatureField && index === 0) {
        addSignatureField(pdf, page, page.getWidth(), page.getHeight(),
          typeof options.signatureField === 'object' ? options.signatureField : {})
        signatureFields++
      }
      // The objects of the page are written even though the page is a picture.
      // Their mark is already part of the picture, so their appearance is
      // emptied: the object stays real without painting the mark twice.
      const groups: PdfLayerGroup[] = []
      const controlText: Array<Layer & { text: TextSpec }> = []
      await writePageLayers({
        pdf, page, layers: descriptor.layers, pageHeight: page.getHeight(),
        pointsPerPixel, unitFactor: pdfPageUnitFactor(descriptor.layers, options.scale),
        fonts, formFieldRegistry, markupComments, counters, options, pendingLinks,
        targetPages, sourceAnnotations: sourceIndex, sourceContent: null, groups,
        paint: false, controlText,
      })
      registerLayerGroups(pdf, page, groups)
      allGroups.push(...groups)
      if (work.invisibleText.length) {
        await drawInvisibleTextLayers(pdf, page, descriptor.layers, fonts,
          page.getHeight(), pointsPerPixel, true)
      }
      // The words of a control the picture does not show are added as well.
      await drawInvisibleTextList(pdf, page, controlText, fonts,
        page.getHeight(), pointsPerPixel)
      // The words of the editor are pixels in the picture, so they are added too.
      await drawInvisibleTextList(pdf, page, work.editorText, fonts,
        page.getHeight(), pointsPerPixel)
      // An annotation that the editor cannot edit is written back as an
      // annotation of the export, so a multimedia annotation or a redaction
      // survives the fallback. The picture of the page already shows its mark,
      // so its appearance is emptied.
      const handledSourceAnnotations = [
        ...recoveredSourceAnnotations(descriptor.layers),
        ...(exportPages.find(entry => entry.group.pageNumber === descriptor.pageNumber)
          ?.group.omittedRecovered ?? []),
        ...pdfHandledSourceAnnotations(doc, descriptor.pageNumber),
      ]
      const carried = sourceIndex?.carriedAnnotations(pdf, descriptor.pageNumber,
        handledSourceAnnotations, page.getWidth(), page.getHeight(),
        pageMap, !!options.formActions) ?? []
      for (const annotation of carried) {
        annotation.dict.set(PDFName.of('P'), page.ref)
        if (rasterizedShowsSourceMarks(descriptor.layers)) blankPdfAppearance(pdf, annotation.dict)
        page.node.addAnnot(annotation.ref)
        carriedAnnotations++
      }
    }
    resolvePendingLinks(pdf, pendingLinks, linkTargets)
    // The action of a field of the source may jump to another page. Every page
    // exists now, so the jump points at a page of the export.
    resolveFieldActions(pdf, sourceIndex, pageMap, formFieldRegistry.pendingActions,
      !!options.formActions)
    // Every field exists now, so the lock of a signature field can name the
    // fields it locks.
    resolveSignatureDetails(pdf, sourceIndex, formFieldRegistry.pendingSignatures)
    // A reply points at the annotation it answers. Every page exists now, so
    // the replies that waited find their parent.
    sourceIndex?.resolveReplies(pdf)
    // The action of a comment can open a page or a file. Every page exists now,
    // so a jump of an action points at a page of the export.
    sourceIndex?.resolveActions(pdf, pageMap)
    // The calculation order of the source names its fields, so it is carried
    // over to the fields the export registers again.
    calculationOrder = writePdfCalculationOrder(pdf, pdfCalculationRefs(
      sourceIndex?.calculationOrder() ?? [], formFieldRegistry.calculation))
    // The layers of the export are listed in the catalog, so a reader shows
    // them in its Layers panel.
    registerOptionalContent(pdf, allGroups)
    // The bookmarks of an imported PDF survive the flattened fallback as well.
    const outlineCount = writePdfOutline(pdf, outline, linkTargets)
    const namedDestinationCount = writePdfNamedDestinations(
      pdf, doc.pdfSource?.namedDestinations, linkTargets)
    const attachmentCount = sourceIndex?.embeddedFiles(pdf) ?? 0
    // The color profile of the source is copied as well, so the fallback shows
    // the colors of the source the way the author intended.
    outputIntents = sourceIndex?.outputIntents(pdf) ?? 0
    // The legal notice and the private data of the source are copied as well.
    documentDetails = sourceIndex?.documentDetails(pdf) ?? 0
    // The web-capture information of the source is copied as well.
    sourceIndex?.webCapture(pdf)
    // The portfolio of the source is copied as well.
    sourceIndex?.portfolio(pdf)
    // The extensions an imported PDF names are copied as well.
    sourceIndex?.extensions(pdf)
    // The files that belong to the source are copied as well.
    associatedFiles = sourceIndex?.associatedFiles(pdf) ?? 0
    // The packet of the source is kept when the export has no properties of
    // its own to write.
    if (!metadata) sourceIndex?.xmp(pdf)
    // The version of the source is kept, so the export says which version of
    // PDF it was written for.
    sourceIndex?.version(pdf)
    // The default resources of the form of the source hold the faces its
    // widgets use, so they travel with the export as well.
    sourceIndex?.formResources(pdf)
    // The document-wide appearance and quadding of the source form are kept as
    // well, so a reader uses them for a field that has no default of its own.
    sourceIndex?.formDefaults(pdf)
    // The flags of the form of the source are copied as well, so a reader knows
    // that the document holds signatures and builds the appearance of the
    // fields again when the source asked for it.
    sourceIndex?.formFlags(pdf)
    sourceIndex?.viewerSettings(
      pdf,
      new Map(pages.map((descriptor, index) => [descriptor.pageNumber, index])),
      { outline: outlineCount > 0, attachments: attachmentCount > 0, layers: false })
    // The open action and the page extras of the source document are copied as
    // well, so the flattened export reads like the source.
    // The pages of the export, so a jump of an action points at one of them.
    const flatPageMap = new Map(pages.map((descriptor, index) =>
      [descriptor.pageNumber, pdfPages[index]]))
    openAction = sourceIndex?.openAction(pdf, flatPageMap) ?? false
    for (const [index, page] of pdfPages.entries()) {
      const descriptor = pages[index]
      if (!descriptor) continue
      const extras = sourceIndex?.pageExtras(pdf, descriptor.pageNumber, page)
      pageTransitions += extras?.transitions ?? 0
      pageThumbnails += extras?.thumbnails ?? 0
      // The settings of the page are copied as well, so the page of the export
      // is described the same way as the page of the source.
      sourceIndex?.pageSettings(pdf, descriptor.pageNumber, page)
      // The scripts of a page run inside the reader, so they are only kept
      // when the user asks for them.
      if (options.formActions) {
        sourceIndex?.pageActions(pdf, descriptor.pageNumber, page, flatPageMap)
      }
    }
    // The article threads of the source document are copied as well, so the
    // reading order of the document survives the flattened export.
    const flatThreadCopy = sourceIndex?.threads(
      pdf,
      flatPageMap,
    ) ?? { threads: 0, bySource: new Map<PDFDict, PDFRef>() }
    threads = flatThreadCopy.threads
    // The beads of the pages of the source document are copied as well: a
    // document of PDF 1.6 and older keeps its articles in its pages.
    beads = sourceIndex?.beads(
      pdf,
      flatPageMap,
      flatThreadCopy.bySource,
    ) ?? 0
    const bytes = await pdf.save({
      useObjectStreams: true,
      addDefaultPage: false,
      updateFieldAppearances: false,
    })
    const buffer = bytes.buffer.slice(
      bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
    signedBlob = new Blob([buffer], { type: 'application/pdf' })
    bookmarks = outlineCount
    attachments = attachmentCount
    namedDestinations = namedDestinationCount
  }
  return {
    blob: signedBlob, pages: sources.length, vectorLayers: 0, textLayers: 0,
    textFields: counters.textFields,
    buttonFields: counters.buttonFields, choiceFields: counters.choiceFields,
    linkAnnotations: counters.linkAnnotations,
    stampAnnotations: counters.stampAnnotations,
    noteAnnotations: counters.noteAnnotations,
    markupAnnotations: counters.markupAnnotations,
    freeTextAnnotations: counters.freeTextAnnotations,
    drawingAnnotations: counters.drawingAnnotations,
    attachmentAnnotations: counters.attachmentAnnotations,
    rasterLayers: 0, layerGroups: allGroups.length,
    sourcePages: 0,
    carriedAnnotations,
    bookmarks, attachments, namedDestinations, openAction, pageTransitions, pageThumbnails,
    documentActions: false,
    documentScripts: 0,
    documentInfo,
    structureElements: 0,
    structurePages: 0,
    structureAnnotations: 0,
    threads,
    beads,
    outputIntents,
    documentDetails,
    associatedFiles,
    calculationOrder,
    signatureFields: signatureFields + counters.signatureFields,
    flattened: true, reason,
  }
}

/** Counters shared by every page of a structured PDF export. */
interface PdfExportCounters {
  vectorLayers: number
  textLayers: number
  textFields: number
  buttonFields: number
  choiceFields: number
  signatureFields: number
  linkAnnotations: number
  stampAnnotations: number
  noteAnnotations: number
  markupAnnotations: number
  freeTextAnnotations: number
  drawingAnnotations: number
  attachmentAnnotations: number
  rasterLayers: number
}

/** Everything one page of a PDF export needs to write its layers. */
interface PdfPageLayerContext {
  pdf: PDFDocument
  page: PDFPage
  layers: readonly Layer[]
  /** Height of the page in PDF points. */
  pageHeight: number
  /** PDF points per document pixel. */
  pointsPerPixel: number
  /** Exported PDF points per source PDF point. */
  unitFactor: number
  fonts: PdfFontProvider
  formFieldRegistry: PdfFormFieldRegistry
  markupComments: Set<string>
  counters: PdfExportCounters
  options: VectorPdfOptions
  pendingLinks: PendingPdfLink[]
  targetPages: ReadonlySet<number>
  sourceAnnotations: PdfSourceIndex | null
  /** The original content of the page, when the page is written from it. */
  sourceContent: PDFRef | null
  /** The layer groups of the page. */
  groups: PdfLayerGroup[]
  /** False when the page is a picture: its layers are not painted again. */
  paint: boolean
  /**
   * The controls whose words the page has to carry as invisible text.
   *
   * A page that is written as a picture paints no text of its own, so the
   * words of a control are written again as invisible text when the control
   * does not show them itself.
   */
  controlText: Array<Layer & { text: TextSpec }>
}

/**
 * Write the layers of one page.
 *
 * A layer becomes a real object when it can: a link stays clickable, a
 * comment keeps its text and a form control stays fillable. A page that is
 * written as a picture does not paint its layers again, because the picture
 * shows them already.
 *
 * Returns false when the page cannot be written as PDF objects.
 */
async function writePageLayers(context: PdfPageLayerContext): Promise<boolean> {
  const {
    pdf, page, layers: pageLayers, pageHeight: height, pointsPerPixel, unitFactor,
    fonts, formFieldRegistry, markupComments, counters, options, pendingLinks,
    targetPages, sourceAnnotations, sourceContent, groups: layerGroups, paint,
    controlText,
  } = context
  const buttonPlans = options.textFields ? planButtonFields(pageLayers) : null
  let vectorLayers = 0
  let textLayers = 0
  let textFields = 0
  let buttonFields = 0
  let choiceFields = 0
  let signatureFields = 0
  let linkAnnotations = 0
  let stampAnnotations = 0
  let noteAnnotations = 0
  let markupAnnotations = 0
  let freeTextAnnotations = 0
  let drawingAnnotations = 0
  let attachmentAnnotations = 0
  let rasterLayers = 0
  // The appearance of the source covers a whole annotation, so a mark the user
  // changed takes the appearance of every layer of that annotation with it.
  const changedAnnotations = changedSourceAnnotations(pageLayers)
  for (const [layerIndex, layer] of pageLayers.entries()) {
    // A page written from the original content has no page image, and the
    // annotations and form controls the import hid behind it are written as
    // real annotations and fields again. A page that is written as a picture
    // keeps them as well: a comment and a field are worth more than the
    // pixels they cover. A layer the user hid is left out either way.
    const hiddenObject = !layer.visible &&
      (isRecoveredPdfAnnotation(layer) || isRecoveredPdfForm(layer)) &&
      layer.pdfSource?.defaultHidden === true
    if (!layer.visible && !hiddenObject) continue
    // A control that the source keeps out of sight is not painted: the source
    // does not show it either. Its field is still written, so the form of the
    // page keeps the control and its value.
    const hiddenControl = !layer.visible && isRecoveredPdfForm(layer) &&
      isHiddenPdfControl(sourceAnnotations, layer)
    if (sourceContent && layer.pdfSource?.visualReference === true) continue
    // The picture of a page that is written as a picture already shows the
    // page image of the import, so it is not embedded a second time.
    if (!paint && layer.pdfSource?.visualReference === true) continue
    // The number of annotations of the page before the object of this layer is
    // written, so only the appearance of that object can be emptied.
    const annotationMark = page.node.Annots()?.size() ?? 0
    let ownAppearance = false
    // True when the layer wrote a control that shows its own text.
    let ownText = false
    try {
      const opacity = clamp01((layer.opacity ?? 100) / 100)
      if (opacity <= 0) continue
      const blend = pdfBlendModeFor(layer.blendMode)
      if (blend === null) {
        // Defensive: fallbackReason() already rejects unsupported modes.
        return false
      }
      const drawBlend = blend === PdfBlendMode.Normal ? undefined : blend

      const link = pdfLinkSource(layer)
      if (link) {
        const before = page.node.Annots()?.size() ?? 0
        if (addLinkAnnotation(
          page, link, height, pointsPerPixel, pendingLinks, targetPages, sourceAnnotations)) {
          linkAnnotations++
          linkSourceAnnotation(sourceAnnotations, pdf, page, before,
            link.pageNumber, 'Link', link.pdfRect, link.sourceId, link.ordinal)
        }
        continue
      }

      const markup = pdfMarkupSource(layer)
      if (markup) {
        const group = createLayerGroup(pdf, layerGroupName(layer, layerIndex), layerGroups.length)
        layerGroups.push(group)
        beginLayerGroup(page, group)
        const includeComment = !markupComments.has(markup.commentKey)
        const fillOpacity = clamp01((layer.shape?.fillOpacity ?? 100) / 100)
        const before = page.node.Annots()?.size() ?? 0
        const added = addMarkupAnnotation(
          pdf, page, markup, height, pointsPerPixel, group.ref,
          opacity * fillOpacity * markup.colorAlpha, drawBlend, includeComment,
          sourceAnnotations, keepsSourceAppearance(layer, changedAnnotations),
          !!options.formActions)
        if (added) {
          linkSourceAnnotation(sourceAnnotations, pdf, page, before,
            markup.pageNumber, markup.subtype, markup.pdfRect,
            markup.sourceId, markup.ordinal)
        }
        if (!added && layer.shape && paint) {
          drawVectorShape(page, layer.shape, opacity, drawBlend, height, pointsPerPixel)
          vectorLayers++
        } else if (added) {
          markupAnnotations++
          if (includeComment) markupComments.add(markup.commentKey)
        }
        endLayerGroup(page)
        continue
      }

      const note = pdfNoteSource(layer)
      if (note && drawBlend === undefined) {
        const group = createLayerGroup(pdf, layerGroupName(layer, layerIndex), layerGroups.length)
        layerGroups.push(group)
        beginLayerGroup(page, group)
        const before = page.node.Annots()?.size() ?? 0
        const added = addNoteAnnotation(
          pdf, page, note, height, pointsPerPixel, group.ref, opacity * note.colorAlpha,
          sourceAnnotations, keepsSourceAppearance(layer, changedAnnotations),
          !!options.formActions)
        if (added) {
          linkSourceAnnotation(sourceAnnotations, pdf, page, before,
            note.pageNumber, 'Text', note.pdfRect, note.sourceId, note.ordinal)
        }
        if (!added && layer.shape && paint) {
          drawVectorShape(page, layer.shape, opacity, drawBlend, height, pointsPerPixel)
          vectorLayers++
        } else if (added) {
          noteAnnotations++
        }
        endLayerGroup(page)
        continue
      }

      const stamp = pdfStampSource(layer)
      if (stamp && drawBlend === undefined) {
        const group = createLayerGroup(pdf, layerGroupName(layer, layerIndex), layerGroups.length)
        layerGroups.push(group)
        beginLayerGroup(page, group)
        const before = page.node.Annots()?.size() ?? 0
        const added = await addStampAnnotation(
          pdf, page, { ...stamp, opacity: opacity * stamp.colorAlpha },
          height, pointsPerPixel, group.ref, fonts, sourceAnnotations,
          keepsSourceAppearance(layer, changedAnnotations), !!options.formActions)
        if (added) {
          linkSourceAnnotation(sourceAnnotations, pdf, page, before,
            stamp.pageNumber, 'Stamp', stamp.pdfRect, stamp.sourceId, stamp.ordinal)
        }
        if (!added && layer.shape && paint) {
          drawVectorShape(page, layer.shape, opacity, drawBlend, height, pointsPerPixel)
          vectorLayers++
        } else if (added) {
          stampAnnotations++
        }
        endLayerGroup(page)
        continue
      }

      const attachment = pdfAttachmentSource(layer)
      if (attachment && drawBlend === undefined) {
        const group = createLayerGroup(pdf, layerGroupName(layer, layerIndex), layerGroups.length)
        layerGroups.push(group)
        beginLayerGroup(page, group)
        const before = page.node.Annots()?.size() ?? 0
        const added = addFileAttachmentAnnotation(
          pdf, page, attachment, height, pointsPerPixel, group.ref, sourceAnnotations,
          !!options.formActions)
        if (added) {
          linkSourceAnnotation(sourceAnnotations, pdf, page, before,
            attachment.pageNumber, 'FileAttachment', attachment.pdfRect,
            attachment.sourceId, attachment.ordinal)
        }
        if (!added && layer.shape && paint) {
          drawVectorShape(page, layer.shape, opacity, drawBlend, height, pointsPerPixel)
          vectorLayers++
        } else if (added) {
          attachmentAnnotations++
        }
        endLayerGroup(page)
        continue
      }

      const buttonPlan = buttonPlans?.byLayer.get(layer)
      if (buttonPlan) {
        const group = createLayerGroup(pdf, layerGroupName(layer, layerIndex), layerGroups.length)
        layerGroups.push(group)
        beginLayerGroup(page, group)
        if (!buttonPlan.field) {
          buttonPlan.field = createButtonField(pdf, buttonPlan, layer)
          buttonFields++
          if (buttonPlan.fieldName) {
            formFieldRegistry.calculation.set(buttonPlan.fieldName, buttonPlan.field.ref)
          }
          // The action of the source field is copied when every page of the
          // export exists, because it may jump to another page.
          registerFieldAction(formFieldRegistry, buttonPlan.field.acroField.dict,
            buttonPlan.fieldName)
        }
        addButtonWidget(page, buttonPlan, layer, group.ref, height, pointsPerPixel,
          unitFactor, sourceAnnotations, formFieldRegistry)
        endLayerGroup(page)
        // A button keeps its own appearance: it holds the state of the control
        // and a reader needs it to show the box and the mark of the button.
        ownAppearance = true
        continue
      }

      // A push button of an imported PDF becomes a real button field, so the
      // reader can click it and the action of the source runs.
      const pushSource = pdfPushButtonSource(layer)
      if (options.textFields && opacity >= 1 && drawBlend === undefined &&
          canBecomePushButtonField(layer)) {
        const group = createLayerGroup(pdf, layerGroupName(layer, layerIndex), layerGroups.length)
        layerGroups.push(group)
        beginLayerGroup(page, group)
        const added = addPushButtonWidget(pdf, page, layer, group.ref, height,
          pointsPerPixel, sourceAnnotations, !!options.formActions, formFieldRegistry)
        endLayerGroup(page)
        if (added) {
          buttonFields++
          if (pushSource?.fieldName) {
            formFieldRegistry.calculation.set(pushSource.fieldName, added)
          }
          // The action of the source field is copied when every page of the
          // export exists, because it may jump to another page.
          const pushDict = pdf.context.lookupMaybe(added, PDFDict)
          if (pushDict) registerFieldAction(formFieldRegistry, pushDict, pushSource?.fieldName)
          // A button keeps its own appearance: a reader needs it to show the
          // face of the button.
          ownAppearance = true
          continue
        }
      }

      // A push button that cannot become a field keeps its place and its
      // action: the export writes the web address of the button as a link, so
      // a reader still reaches the same place. The button of the source is
      // written exactly once, either as a field or as this link.
      const pushLink = pdfPushButtonLinkSource(layer, pushSource)
      if (pushLink) {
        const before = page.node.Annots()?.size() ?? 0
        if (addLinkAnnotation(
          page, pushLink, height, pointsPerPixel, pendingLinks, targetPages, sourceAnnotations)) {
          linkAnnotations++
          linkSourceAnnotation(sourceAnnotations, pdf, page, before,
            pushLink.pageNumber, 'Widget', pushLink.pdfRect,
            pushLink.sourceId, pushLink.ordinal)
        }
      }

      const signature = pdfSignatureFieldSource(layer)
      if (signature && options.textFields && opacity >= 1 && drawBlend === undefined) {
        const bounds = signature.bounds
        const rectX = bounds.x * pointsPerPixel
        const rectY = height - (bounds.top + bounds.height) * pointsPerPixel
        const rectWidth = bounds.width * pointsPerPixel
        const rectHeight = bounds.height * pointsPerPixel
        const group = createLayerGroup(pdf, layerGroupName(layer, layerIndex), layerGroups.length)
        layerGroups.push(group)
        beginLayerGroup(page, group)
        // The mark of an imported signature belongs to the widget of the
        // source, so it is copied into the field of the export.
        const appearance = sourceAnnotations?.appearance(
          pdf, signature.pageNumber, 'Widget', signature.pdfRect,
          signature.sourceId, signature.ordinal) ?? null
        const widgetRef = addSignatureWidget(pdf, page,
          uniqueFieldName(pdf, signature.fieldName ?? layer.name, 'Signature'),
          rectX, rectY, rectWidth, rectHeight, signature, group.ref, appearance,
          sourceAnnotations, formFieldRegistry)
        if (signature.fieldName) {
          formFieldRegistry.calculation.set(signature.fieldName, widgetRef)
        }
        // The action of the source field is copied when every page of the
        // export exists, because it may jump to another page.
        const signatureDict = pdf.context.lookupMaybe(widgetRef, PDFDict)
        if (signatureDict) {
          registerFieldAction(formFieldRegistry, signatureDict, signature.fieldName)
          // The lock and the seed value are copied when every field exists,
          // because the lock names the fields it locks.
          registerSignatureDetails(formFieldRegistry, signatureDict, signature.fieldName)
        }
        endLayerGroup(page)
        signatureFields++
        // A signature field keeps its own appearance, so a reader shows the
        // area that can be signed.
        ownAppearance = true
        continue
      }

      const freeText = pdfFreeTextSource(layer)
      if (freeText && layer.kind === 'text' && layer.text) {
        const textLayer = layer as Layer & { text: TextSpec }
        const layout = await layoutStructuredText(textLayer, fonts, pointsPerPixel, false)
        if (layout) {
          const group = createLayerGroup(pdf, layerGroupName(layer, layerIndex), layerGroups.length)
          layerGroups.push(group)
          beginLayerGroup(page, group)
          const before = page.node.Annots()?.size() ?? 0
          const added = addFreeTextAnnotation(
            pdf, page, freeText, layout, height, pointsPerPixel, group.ref,
            opacity * freeText.colorAlpha, sourceAnnotations, !!options.formActions,
            keepsSourceAppearance(layer, changedAnnotations, true))
          if (added) {
            freeTextAnnotations++
            linkSourceAnnotation(sourceAnnotations, pdf, page, before,
              freeText.pageNumber, 'FreeText', freeText.pdfRect,
              freeText.sourceId, freeText.ordinal)
          }
          endLayerGroup(page)
          if (added) continue
        }
      }

      const drawing = pdfDrawingSource(layer)
      if (drawing && drawBlend === undefined) {
        const group = createLayerGroup(pdf, layerGroupName(layer, layerIndex), layerGroups.length)
        layerGroups.push(group)
        beginLayerGroup(page, group)
        const before = page.node.Annots()?.size() ?? 0
        const added = addDrawingAnnotation(
          pdf, page, drawing, height, pointsPerPixel, group.ref, opacity, sourceAnnotations,
          keepsSourceAppearance(layer, changedAnnotations), !!options.formActions)
        if (added) {
          drawingAnnotations++
          linkSourceAnnotation(sourceAnnotations, pdf, page, before,
            drawing.pageNumber, drawing.subtype, drawing.pdfRect,
            drawing.sourceId, drawing.ordinal)
        }
        endLayerGroup(page)
        if (added) continue
      }

      if (isVectorShapeLayer(layer)) {
        // The picture of a page that is written as a picture shows the shape
        // already.
        if (!paint) continue
        const group = createLayerGroup(pdf, layerGroupName(layer, layerIndex), layerGroups.length)
        layerGroups.push(group)
        beginLayerGroup(page, group)
        // A control that the source keeps out of sight is not painted.
        if (hiddenControl) {
          endLayerGroup(page)
          continue
        }
        // A recovered control that did not become a field keeps the appearance
        // of the imported widget, so the page does not lose the control.
        if (sourceContent && isRecoveredPdfForm(layer) &&
            drawSourceWidgetAppearance(pdf, page, layer, height, pointsPerPixel,
              sourceAnnotations)) {
          endLayerGroup(page)
          continue
        }
        // A signed signature of the source that cannot be copied showed nothing
        // on the page of the source, so the placeholder of the editor stays out
        // of the page as well.
        if (isRecoveredPdfSignature(layer) &&
            layer.pdfSource?.sourceSignedSignature === true) {
          endLayerGroup(page)
          continue
        }
        drawVectorShape(page, layer.shape, opacity, drawBlend, height, pointsPerPixel)
        endLayerGroup(page)
        vectorLayers++
        continue
      }

      if (isStructuredTextLayer(layer)) {
        const group = createLayerGroup(pdf, layerGroupName(layer, layerIndex), layerGroups.length)
        layerGroups.push(group)
        beginLayerGroup(page, group)
        const asField = !!options.textFields && canBecomeFormField(layer)
        // A recovered control that is not written as a field keeps the
        // appearance of the imported widget, so the page does not lose it. A
        // control that the source keeps out of sight keeps nothing: the source
        // does not show it either.
        if (!asField && sourceContent && isRecoveredPdfForm(layer) && !hiddenControl &&
            drawSourceWidgetAppearance(pdf, page, layer, height, pointsPerPixel,
              sourceAnnotations)) {
          endLayerGroup(page)
          continue
        }
        const written = await drawStructuredText(
          page, layer, fonts, height, pointsPerPixel, opacity, drawBlend, asField,
          group.ref, formFieldRegistry, !!options.formActions, unitFactor,
          sourceAnnotations, paint && !hiddenControl)
        if (written) {
          endLayerGroup(page)
          // A page that is written as a picture paints no text of its own:
          // the picture shows it.
          if (paint) textLayers++
          // Recovered widgets of one source field share one field; only count
          // the first widget so the result reports fields rather than rectangles.
          if (written === 'field') textFields++
          else if (written === 'choice') choiceFields++
          // A control keeps its own appearance, so it shows its text itself.
          ownText = written === 'field' || written === 'fieldWidget' ||
            written === 'choice' || written === 'choiceWidget'
          continue
        }
        // A control that the source keeps out of sight is not painted, even
        // when its field could not be written.
        if (hiddenControl) {
          endLayerGroup(page)
          continue
        }
        // A recovered control whose text cannot be laid out with the bundled
        // fonts keeps the appearance of the imported widget, so the page does
        // not lose the control.
        if (sourceContent && isRecoveredPdfForm(layer) &&
            drawSourceWidgetAppearance(pdf, page, layer, height, pointsPerPixel,
              sourceAnnotations)) {
          endLayerGroup(page)
          continue
        }
        // A font without the needed glyphs rasterizes inside the same group.
        // A page that is written as a picture already shows the layer.
        if (paint) {
          const surface = surfaceFor(layer, options.prepareLayer)
          if (surface) {
            await drawLayerSurface(
              pdf, page, surface, height, pointsPerPixel, opacity, drawBlend)
            rasterLayers++
          }
        }
        endLayerGroup(page)
        continue
      }

      // The picture of a page that is written as a picture shows the layer
      // already.
      if (!paint) continue
      const surface = surfaceFor(layer, options.prepareLayer)
      if (!surface) continue
      const group = createLayerGroup(pdf, layerGroupName(layer, layerIndex), layerGroups.length)
      layerGroups.push(group)
      beginLayerGroup(page, group)
      await drawLayerSurface(pdf, page, surface, height, pointsPerPixel, opacity, drawBlend)
      endLayerGroup(page)
      rasterLayers++
      } finally {
        // The mark of an object is already part of the picture of the page, so
        // its appearance is emptied: the object stays real, but the mark is not
        // painted a second time.
        //
        // A rasterized page shows every layer of the page, so the picture holds
        // the mark of the object. A page that is written from its layers shows
        // the page image of the import, so the picture holds the mark of the
        // source for every object the import hid. A layer the user showed is
        // drawn by the export, so it keeps its own appearance. A control the
        // source keeps out of sight is not in the picture at all, so it keeps
        // its own appearance as well.
        const pictureShowsMark = sourceContent === null && !hiddenControl && (
          !paint
            ? rasterizedShowsMark(pageLayers, layer)
            : !layer.visible && rasterizedShowsSourceMarks(pageLayers))
        const emptied = pictureShowsMark && !ownAppearance
        if (emptied) blankPdfAppearancesSince(pdf, page, annotationMark)
        // A page that is written as a picture paints no text of its own, so the
        // words of a control are written again as invisible text when the
        // control does not show them itself. The words of a password field stay
        // out of the page text, because a reader masks them, and the words of a
        // control the source keeps hidden stay out as well.
        if (!paint && (!ownText || emptied) && isRecoveredPdfForm(layer) &&
            !isPdfPasswordField(layer) && !hiddenControl &&
            isStructuredTextLayer(layer)) {
          controlText.push(layer as Layer & { text: TextSpec })
        }
      }
  }

  if (buttonPlans) {
    for (const plan of buttonPlans.plans) finalizeButtonField(plan, !!options.formActions)
  }

  counters.vectorLayers += vectorLayers
  counters.textLayers += textLayers
  counters.textFields += textFields
  counters.buttonFields += buttonFields
  counters.choiceFields += choiceFields
  counters.signatureFields += signatureFields
  counters.linkAnnotations += linkAnnotations
  counters.stampAnnotations += stampAnnotations
  counters.noteAnnotations += noteAnnotations
  counters.markupAnnotations += markupAnnotations
  counters.freeTextAnnotations += freeTextAnnotations
  counters.drawingAnnotations += drawingAnnotations
  counters.attachmentAnnotations += attachmentAnnotations
  counters.rasterLayers += rasterLayers
  return true
}

/**
 * Remember the annotation of the export that stands for an annotation of the
 * source.
 *
 * The structure tree of the source names its annotations by their reference,
 * so the export points at the annotation it really wrote. The annotation is
 * found by its kind and by the rectangle it had in the source.
 *
 * The first annotation written after the mark is the one that stands for the
 * annotation of the source. A note writes its pop-up window as well, and the
 * window belongs to the note, not to the source.
 */
function linkSourceAnnotation(
  source: PdfSourceIndex | null,
  pdf: PDFDocument,
  page: PDFPage,
  before: number,
  pageNumber: number,
  subtype: string,
  rect: number[] | null,
  sourceId?: string,
  ordinal?: number,
): void {
  if (!source) return
  const annots = page.node.Annots()
  if (!annots || annots.size() <= before) return
  const raw = annots.get(before)
  if (!(raw instanceof PDFRef)) return
  source.writtenAnnotation(pdf, pageNumber, subtype, rect, raw, sourceId, ordinal)
}

/**
 * Remember the widget of the export that stands for a widget of the source.
 *
 * The structure tree of the source names its controls by their reference, so
 * the export points at the widget it really wrote.
 */
function linkSourceWidget(
  source: PdfSourceIndex | null,
  pdf: PDFDocument,
  page: PDFPage,
  before: number,
  layer: Layer,
): void {
  if (!source) return
  const info = layer.pdfSource
  if (!info || info.sourceFormat !== 'pdf') return
  const pageNumber = pdfSourcePageNumberForExport(info)
  if (pageNumber === null) return
  const identity = pdfSourceAnnotationIdentity(info)
  linkSourceAnnotation(source, pdf, page, before, pageNumber, 'Widget',
    pdfSourceRect(info), identity.sourceId, identity.ordinal)
}

/**
 * Write one PDF page. Shape layers stay vectors when possible; every other
 * layer is rasterized on its own transparent surface so it keeps its layer
 * order, opacity and PDF-supported blend mode.
 */
async function writeStructuredPage(
  pdf: PDFDocument,
  pageLayers: readonly Layer[],
  pageWidth: number,
  height: number,
  pointsPerPixel: number,
  unitFactor: number,
  fonts: PdfFontProvider,
  formFieldRegistry: PdfFormFieldRegistry,
  markupComments: Set<string>,
  counters: PdfExportCounters,
  options: VectorPdfOptions,
  pendingLinks: PendingPdfLink[],
  targetPages: ReadonlySet<number>,
  sourceAnnotations: PdfSourceIndex | null,
  sourceContent: PDFRef | null = null,
  staticAppearances: readonly StaticPdfAppearance[] = [],
  rasterize = false,
): Promise<{ page: PDFPage; groups: PdfLayerGroup[]; failed: boolean }> {
  const page = pdf.addPage([pageWidth, height])
  // Closed shapes are stroked with round joins in the canvas renderer.
  page.pushOperators(setLineJoin(LineJoinStyle.Round))
  page.drawRectangle({ x: 0, y: 0, width: pageWidth, height, color: rgb(1, 1, 1) })
  const layerGroups: PdfLayerGroup[] = []
  let rasterLayers = 0
  if (rasterize) {
    // The page carries something PDF cannot write, so its picture is embedded.
    // The words of the page are added back as invisible text, so it stays
    // selectable, searchable and copyable, and its links stay clickable.
    // The objects of the page are written below: a comment keeps its text and
    // a form control stays fillable, even though the page itself is a picture.
    const canvas = options.flattenPage
      ? options.flattenPage(rasterizedPictureLayers(pageLayers),
          pageWidth / pointsPerPixel, height / pointsPerPixel)
      : null
    if (!canvas || !canvas.width || !canvas.height) {
      // A page that needs a picture must not continue as a blank PDF page. The
      // caller falls back to the page-local renderer or reports the failure.
      return { page, groups: layerGroups, failed: true }
    }
    await drawLayerSurface(pdf, page, { canvas, x: 0, y: 0 }, height, pointsPerPixel, 1, undefined)
    rasterLayers++
  } else if (sourceContent) {
    // The original content of the imported page is drawn instead of its
    // image, so the text, the vectors and the images of the page stay real
    // PDF objects.
    const key = page.node.newXObject('SourcePage', sourceContent)
    page.pushOperators(pushGraphicsState(), drawObject(key), popGraphicsState())
    // An annotation that the import did not recover keeps its look through
    // its own appearance, which is drawn on the page.
    drawSourceAnnotationAppearances(page, staticAppearances)
  }
  const controlText: Array<Layer & { text: TextSpec }> = []
  const failed = !(await writePageLayers({
    pdf, page, layers: pageLayers, pageHeight: height, pointsPerPixel, unitFactor,
    fonts, formFieldRegistry, markupComments, counters, options, pendingLinks,
    targetPages, sourceAnnotations, sourceContent, groups: layerGroups,
    paint: !rasterize, controlText,
  }))
  if (failed) return { page, groups: layerGroups, failed: true }
  // Text that only exists in the imported page image is added as an invisible
  // text layer, so the page stays selectable and searchable. A page written
  // from the original content already carries its text.
  if (rasterize) {
    // Every word of the picture is added back as invisible text, so a page
    // that is written as a picture stays selectable, searchable and copyable.
    await drawInvisibleTextLayers(pdf, page, pageLayers, fonts, height, pointsPerPixel, true)
    // The words of a control the picture does not show are added as well.
    await drawInvisibleTextList(pdf, page, controlText, fonts, height, pointsPerPixel)
    // The words of the editor are pixels in the picture, so they are added too.
    await drawInvisibleTextList(pdf, page, pdfEditorTextLayers(pageLayers),
      fonts, height, pointsPerPixel)
  } else if (!sourceContent && pdfKeepsPageImage(pageLayers)) {
    await drawInvisibleTextLayers(pdf, page, pageLayers, fonts, height, pointsPerPixel)
  }
  counters.rasterLayers += rasterLayers
  return { page, groups: layerGroups, failed: false }
}

/**
 * Write a PDF from the active document.
 *
 * Shape layers stay vectors when possible; every other layer is rasterized on
 * its own transparent surface so it keeps its layer order, opacity and
 * PDF-supported blend mode. An imported PDF keeps one page per source page:
 * each page is written with its own size, its own recovered structure and the
 * layers the user revealed on it.
 */
export async function documentToVectorPdf(
  doc: PsDocument,
  options: VectorPdfOptions,
): Promise<VectorPdfResult> {
  const ppi = Number.isFinite(options.ppi) && (options.ppi ?? 0) > 0
    ? options.ppi!
    : (doc.resolutionPpi ?? 72)
  const scale = options.scale ?? 1
  if (!Number.isFinite(scale) || scale <= 0) throw new Error('Invalid PDF scale')
  const quality = options.quality ?? 0.92
  if (!Number.isFinite(quality) || quality <= 0 || quality > 1) throw new Error('Invalid PDF quality')
  if (!Number.isFinite(doc.width) || !Number.isFinite(doc.height) ||
      doc.width <= 0 || doc.height <= 0 || doc.width * doc.height > 100_000_000) {
    throw new Error('Invalid PDF page dimensions')
  }

  const pointsPerPixel = 72 / ppi * scale
  const width = doc.width * pointsPerPixel
  const height = doc.height * pointsPerPixel
  assertPageSize(width, height)
  // Reconcile durable and retained ownership, and reject every deletion record
  // whose source object cannot be identified before any page is written.
  validatePdfHandledAnnotations(doc)

  // Form entries that PDF.js does not expose are read back from the retained
  // source PDF when the export writes fillable fields.
  const sourceFields = options.textFields
    ? await pdfSourceFieldInfo(doc.pdfSource?.bytes)
    : new Map<string, PdfSourceFieldInfo>()
  const sourceLayers = applySourceFieldInfo(
    doc.layers.map(layer => detachForeignPdfProvenance(layer, doc)),
    sourceFields,
  )
  const scopedSourceLayers = layersForActiveArtboard(
    doc.layers, doc.artboards ?? [], doc.activeArtboardId,
  )
  // The original appearance of an annotation is copied from the retained
  // source bytes, so a custom stamp, note or markup survives the export.
  const sourceAnnotations = await PdfSourceIndex.load(doc.pdfSource?.bytes)
  if (!sourceAnnotations) {
    const hasUnverifiableExactIdentity = sourceLayers.some(layer => {
      if (!layer.pdfSource || layer.pdfSource.sourceFormat !== 'pdf') return false
      if (!isRecoveredPdfAnnotation(layer) && !isRecoveredPdfForm(layer)) return false
      return isCanonicalPdfAnnotationId(layer.pdfSource.sourceAnnotationId)
    })
    if (hasUnverifiableExactIdentity) {
      throw new Error(
        'PDF export cannot verify an exact recovered annotation identity without the retained source bytes',
      )
    }
  }
  // Every imported PDF page becomes a PDF page. A structure export writes the
  // content recovered from the source instead of the imported page image.
  // Group the complete source first so page geometry/provenance survives even
  // when the active artboard excludes a page's visual-reference layer.
  const groups = await scopePdfPageGroups(
    groupPdfPages(sourceLayers, doc, scale, pointsPerPixel, !!options.preferPdfStructure),
    doc,
    !!options.preferPdfStructure,
  )
  const ownership = pdfExportOwnership(doc)
  const annotationOverflowPages = ownership.annotationOverflowPages
  for (const pageNumber of annotationOverflowPages) {
    throw new Error(
      `PDF export cannot safely write source page ${pageNumber}: annotation recovery was incomplete`,
    )
  }
  if (ownership.navigationIncomplete) {
    throw new Error(
      'PDF export cannot safely write this document: navigation recovery was incomplete',
    )
  }
  // Every page the document owns must become a page of the export. A page
  // without a group would disappear from the result without a trace.
  if (ownership.known) {
    const grouped = new Set(groups.map(group => group.pageNumber))
    for (const page of ownership.importedPages) {
      if (!grouped.has(page + 1)) {
        throw new Error(
          `PDF export cannot safely write source page ${page + 1}: the page has no group`,
        )
      }
    }
  }
  const pages: PdfPageExport[] = groups.map(group => ({
    group,
    layers: pageExportLayers(group, !!options.preferPdfStructure),
  }))
  const layers = pages.flatMap(page => page.layers)
  // A flattened fallback writes a single page from the document composite, so
  // its invisible text overlay comes from the first page.
  const referenceLayers = pages[0]?.group.layers ?? scopedSourceLayers
  // A channel target or a live preview changes the picture of the whole
  // document, so every page becomes a picture. A page that only carries an
  // adjustment, a clipping or a blend mode PDF does not know is rasterized on
  // its own, so the other pages keep their structure.
  const documentReason = documentFallbackReason(doc)
  const pageReasons = documentReason ? [] : pages.map(page => pageFallbackReason(page.layers))
  const rasterizedPages = pageReasons.filter(Boolean).length
  if (documentReason || (pages.length > 0 && rasterizedPages === pages.length)) {
    const reason = documentReason ?? pageReasons.find(Boolean) ??
      'the page cannot be written as PDF objects'
    return flattenedPdf(doc, referenceLayers, reason, width, height, ppi, quality, options,
      pages)
  }
  // A page that is rasterized on its own needs the picture of its layers.
  if (rasterizedPages && !options.flattenPage) {
    return flattenedPdf(doc, referenceLayers,
      pageReasons.find(Boolean) ?? 'the page cannot be written as PDF objects',
      width, height, ppi, quality, options, pages)
  }
  const structural = layers.some(layer => layer.visible && (layer.opacity ?? 100) > 0 &&
    (isVectorShapeLayer(layer) || isStructuredTextLayer(layer) || !!pdfLinkSource(layer) ||
      !!pdfStampSource(layer) || !!pdfNoteSource(layer) || !!pdfMarkupSource(layer) ||
      !!pdfFreeTextSource(layer) || !!pdfDrawingSource(layer)))
  // Every source object of a page that the editor has handled: recovered
  // layers, objects omitted by the active artboard and durable deletion
  // tombstones. The source index must not carry any of them back.
  const handledByPage = pages.map(page => [
    ...recoveredSourceAnnotations(page.group.layers),
    ...page.group.omittedRecovered,
    ...pdfHandledSourceAnnotations(doc, page.group.pageNumber),
  ])
  // An untouched imported page is written from the original content of the
  // source, so its text, vectors and images stay real PDF objects.
  const sourceContentPages = pages.map((page, index) => !options.preferPdfStructure &&
    !pageReasons[index] &&
    canWriteSourcePage(page.group, sourceAnnotations, handledByPage[index]))
  // A multi-page import writes every page as its own PDF page. Its page images
  // are embedded as images, so the pages are kept even when no page has
  // native vector or text geometry to write.
  const keepsImportedPages = pages.length > 1 && layers.some(layer =>
    layer.visible && (layer.opacity ?? 100) > 0 &&
    layer.pdfSource?.sourceFormat === 'pdf' && layer.pdfSource.visualReference === true)
  if (!structural && !keepsImportedPages && !sourceContentPages.some(Boolean)) {
    return flattenedPdf(doc, referenceLayers,
      'no visible layer has native vector or text geometry',
      width, height, ppi, quality, options, pages)
  }

  const pdf = await PDFDocument.create()
  const fonts = new PdfFontProvider(pdf, options.fontLoader)
  const formFieldRegistry: PdfFormFieldRegistry = {
    text: new Map(), choice: new Map(), calculation: new Map(), pendingActions: [],
    pendingSignatures: [],
  }
  const markupComments = new Set<string>()
  const counters: PdfExportCounters = {
    vectorLayers: 0, textLayers: 0, textFields: 0, buttonFields: 0, choiceFields: 0,
    signatureFields: 0, linkAnnotations: 0, stampAnnotations: 0, noteAnnotations: 0,
    markupAnnotations: 0, freeTextAnnotations: 0, drawingAnnotations: 0,
    attachmentAnnotations: 0, rasterLayers: 0,
  }
  const allGroups: PdfLayerGroup[] = []
  const pendingLinks: PendingPdfLink[] = []
  const targetPages = new Set(pages.map(page => page.group.pageNumber))
  const writtenPages: Array<{
    page: PDFPage
    group: PdfPageGroup
    sourceContent: boolean
    rasterized: boolean
  }> = []
  /** The copied content of the pages, by the number of the page of the source. */
  const sourceContentRefs = new Map<number, PDFRef>()
  let sourcePages = 0
  let carriedAnnotations = 0
  let pageTransitions = 0
  let pageThumbnails = 0
  let firstPage: PDFPage | null = null
  for (const [pageIndex, page] of pages.entries()) {
    const pageWidth = page.group.width * page.group.pointsPerPixel
    const pageHeight = page.group.height * page.group.pointsPerPixel
    assertPageSize(pageWidth, pageHeight)
    // An untouched imported page is written from the original content of the
    // source, so its text, vectors and images stay real PDF objects.
    const sourceContent = sourceContentPages[pageIndex]
      ? sourceAnnotations?.pageContent(pdf, page.group.pageNumber, pageWidth, pageHeight) ?? null
      : null
    if (sourceContent) {
      sourcePages++
      sourceContentRefs.set(page.group.pageNumber, sourceContent)
    }
    // An annotation that the import did not recover keeps its look through
    // its own appearance, which is copied from the source and drawn on the
    // page that is written from the original content.
    const staticAppearances = sourceContent
      ? sourceAnnotations?.staticAppearances(pdf, page.group.pageNumber,
          handledByPage[pageIndex], pageWidth, pageHeight) ?? []
      : []
    const written = await writeStructuredPage(
      pdf, page.layers, pageWidth, pageHeight, page.group.pointsPerPixel,
      page.group.unitFactor, fonts, formFieldRegistry, markupComments, counters, options,
      pendingLinks, targetPages, sourceAnnotations, sourceContent, staticAppearances,
      !!pageReasons[pageIndex])
    if (written.failed) {
      return flattenedPdf(doc, referenceLayers,
        `the "${page.group.pageNumber}" page could not be written as PDF`,
        width, height, ppi, quality, options, pages)
    }
    registerLayerGroups(pdf, written.page, written.groups)
    allGroups.push(...written.groups)
    // An annotation that the editor cannot edit is written back as an
    // annotation of the export, so a multimedia annotation or a redaction
    // keeps its action, its dates and the media it points at. The pages are
    // written below, when every page of the export is known, so a jump of an
    // annotation can point at a page of the export.
    writtenPages.push({
      page: written.page,
      group: page.group,
      sourceContent: !!sourceContent,
      rasterized: !!pageReasons[pageIndex],
    })
    // The transition, the display duration and the thumbnail of the source
    // page are copied into the page of the export.
    const extras = sourceAnnotations?.pageExtras(pdf, page.group.pageNumber, written.page)
    pageTransitions += extras?.transitions ?? 0
    pageThumbnails += extras?.thumbnails ?? 0
    // The settings of the source page are copied as well, so the page of the
    // export is described the same way as the page of the source.
    sourceAnnotations?.pageSettings(pdf, page.group.pageNumber, written.page)
    if (!firstPage) firstPage = written.page
  }
  // Every page of the export is known, so a link or a bookmark may point at
  // another one.
  const pageTargets = new Map(writtenPages.map(entry => [
    entry.group.pageNumber,
    { page: entry.page, pointsPerPixel: entry.group.pointsPerPixel },
  ]))
  // The annotations that the editor cannot edit are written back as
  // annotations of the export, so a multimedia annotation or a redaction
  // keeps its action, its dates and the media it points at. Every page of the
  // export exists now, so a jump of an annotation points at a page of the
  // export and the pages of the source never travel into it.
  const pageMap = new Map(writtenPages.map(entry => [entry.group.pageNumber, entry.page]))
  // The scripts of a page run inside the reader, so they are only kept when
  // the user asks for them. They are copied now, because every page of the
  // export exists and a jump of a script points at one of them.
  if (options.formActions) {
    for (const entry of writtenPages) {
      sourceAnnotations?.pageActions(pdf, entry.group.pageNumber, entry.page, pageMap)
    }
  }
  /** The annotations that were carried over, so they can join the structure. */
  const carriedAnnotationsInStructure: PdfCarriedAnnotation[] = []
  for (const [index, entry] of writtenPages.entries()) {
    // Included recovered objects are written by the page writer. Omitted
    // recovered objects are represented by neither set, so list both as
    // handled to keep the source index from carrying an excluded annotation
    // into the export as an unplaced object.
    const handledForPage = handledByPage[index]
    const carried = sourceAnnotations?.carriedAnnotations(pdf, entry.group.pageNumber,
      handledForPage, entry.page.getWidth(), entry.page.getHeight(),
      pageMap, !!options.formActions) ?? []
    for (const annotation of carried) {
      annotation.dict.set(PDFName.of('P'), entry.page.ref)
      // A page that is written as a picture already shows the mark of the
      // source, so the annotation must not paint it a second time.
      if (entry.rasterized && rasterizedShowsSourceMarks(entry.group.layers)) {
        blankPdfAppearance(pdf, annotation.dict)
      }
      entry.page.node.addAnnot(annotation.ref)
      carriedAnnotationsInStructure.push(annotation)
      carriedAnnotations++
    }
  }
  // A link that points at another page is completed once every page exists.
  resolvePendingLinks(pdf, pendingLinks, pageTargets)
  // The action of a field of the source may jump to another page. Every page
  // exists now, so the jump points at a page of the export.
  resolveFieldActions(pdf, sourceAnnotations, pageMap, formFieldRegistry.pendingActions,
    !!options.formActions)
  // Every field exists now, so the lock of a signature field can name the
  // fields it locks.
  resolveSignatureDetails(pdf, sourceAnnotations, formFieldRegistry.pendingSignatures)
  // A reply points at the annotation it answers. Every page exists now, so
  // the replies that waited find their parent.
  sourceAnnotations?.resolveReplies(pdf)
  // The action of a comment can open a page or a file. Every page exists now,
  // so a jump of an action points at a page of the export.
  sourceAnnotations?.resolveActions(pdf, pageMap)
  // The calculation order of the source names its fields, so it is carried
  // over to the fields the export registers again.
  const calculationCount = writePdfCalculationOrder(pdf, pdfCalculationRefs(
    sourceAnnotations?.calculationOrder() ?? [], formFieldRegistry.calculation))
  // The bookmarks of an imported PDF are written back with their destinations
  // pointing at the pages of this export.
  const outlineCount = writePdfOutline(pdf, doc.pdfSource?.outline, pageTargets)
  // The named destinations of an imported PDF are written back as well.
  const namedDestinationCount = writePdfNamedDestinations(
    pdf, doc.pdfSource?.namedDestinations, pageTargets)
  // The logical structure of an imported PDF is copied, so a reader that shows
  // the structure of a document still finds its headings and its paragraphs.
  // The annotations that were carried over join the structure as well.
  const structure = sourceAnnotations?.structureTree(
    pdf,
    new Map(writtenPages.map(entry => [entry.group.pageNumber, entry.page])),
    sourceContentRefs,
    carriedAnnotationsInStructure,
  ) ?? { elements: 0, pages: 0, annotations: 0 }
  // The article threads of the imported PDF are copied, so a reader that shows
  // the reading order of a document finds the same articles.
  const threadCopy = sourceAnnotations?.threads(
    pdf,
    new Map(writtenPages.map(entry => [entry.group.pageNumber, entry.page])),
  ) ?? { threads: 0, bySource: new Map<PDFDict, PDFRef>() }
  const threadCount = threadCopy.threads
  // The beads of the pages of the imported PDF are copied as well: a document
  // of PDF 1.6 and older keeps its articles in its pages.
  const beadCount = sourceAnnotations?.beads(
    pdf,
    new Map(writtenPages.map(entry => [entry.group.pageNumber, entry.page])),
    threadCopy.bySource,
  ) ?? 0
  // The embedded files of an imported PDF are copied into the export, so the
  // attachments of the document survive.
  const attachmentCount = sourceAnnotations?.embeddedFiles(pdf) ?? 0
  // The color profile of an imported PDF is copied as well, so the export shows
  // the colors of the source the way the author intended.
  const outputIntentCount = sourceAnnotations?.outputIntents(pdf) ?? 0
  // The legal notice and the private data of an imported PDF are copied as
  // well, so the export says the same about itself as the source.
  const detailCount = sourceAnnotations?.documentDetails(pdf) ?? 0
  // The extensions an imported PDF names are copied as well.
  sourceAnnotations?.extensions(pdf)
  // The web-capture information of an imported PDF is copied as well.
  sourceAnnotations?.webCapture(pdf)
  // The portfolio of an imported PDF is copied as well.
  sourceAnnotations?.portfolio(pdf)
  // The files that belong to an imported PDF are copied as well, so the model
  // behind a three-dimensional annotation travels with the export.
  const associatedCount = sourceAnnotations?.associatedFiles(pdf) ?? 0
  // The layers of an imported PDF keep their visibility: the groups of the
  // source and the state that says which of them are shown are copied, so a
  // page that is written from the original content shows the same layers.
  if (sourcePages) sourceAnnotations?.optionalContent(pdf)
  // The viewer settings of the source document are copied as well, so the
  // exported document is read the same way.
  sourceAnnotations?.viewerSettings(
    pdf,
    new Map(writtenPages.map((entry, index) => [entry.group.pageNumber, index])),
    {
      outline: outlineCount > 0,
      attachments: attachmentCount > 0,
      layers: allGroups.length > 0,
    })
  // The open action of the source document is copied, so the export opens
  // where the source opened.
  const openAction = sourceAnnotations?.openAction(
    pdf,
    new Map(writtenPages.map(entry => [entry.group.pageNumber, entry.page])),
  ) ?? false
  // The scripts of the document run inside the reader, so they are only kept
  // when the user asks for them.
  const documentActions = options.formActions
    ? sourceAnnotations?.documentActions(pdf, pageMap) ?? false
    : false
  const documentScripts = options.formActions
    ? sourceAnnotations?.documentScripts(pdf, pageMap) ?? 0
    : 0
  const layerGroups = allGroups.length
  registerOptionalContent(pdf, allGroups)

  if (counters.vectorLayers === 0 && counters.textLayers === 0 && counters.buttonFields === 0 &&
      counters.signatureFields === 0 && counters.linkAnnotations === 0 &&
      counters.stampAnnotations === 0 && counters.noteAnnotations === 0 &&
      counters.markupAnnotations === 0 && counters.freeTextAnnotations === 0 &&
      counters.drawingAnnotations === 0 && counters.attachmentAnnotations === 0 &&
      counters.rasterLayers === 0 && sourcePages === 0) {
    return flattenedPdf(doc, referenceLayers,
      'no visible layer could be written as vector, text or form field',
      width, height, ppi, quality, options, pages)
  }

  if (options.signatureField && firstPage) {
    addSignatureField(pdf, firstPage, width, height,
      typeof options.signatureField === 'object' ? options.signatureField : {})
    counters.signatureFields++
  }

  // The default resources of an imported form hold the faces and the images its
  // widgets use. A viewer that regenerates the appearance of a field reads them
  // from the form, so they have to travel with the export. They are added after
  // the fields of the export, because the fields of the export own their names.
  sourceAnnotations?.formResources(pdf)
  // The document-wide appearance and quadding of the source form are kept as
  // well, so a reader uses them for a field that has no default of its own.
  sourceAnnotations?.formDefaults(pdf)
  // The flags of the form of the source are copied as well, so a reader knows
  // that the document holds signatures and builds the appearance of the fields
  // again when the source asked for it.
  sourceAnnotations?.formFlags(pdf)

  // The document information of the source document is merged into the metadata
  // of the export, so an imported PDF keeps its title, its author and its
  // keywords. The values the export carries win.
  const metadata = exportMetadata(sourceAnnotations?.documentInfo(), options.metadata)
  applyPdfMetadata(pdf, defaultPdfMetadata(metadata))
  // Modern tools read the XMP packet of the catalog, so the properties of the
  // document are written there as well. The packet of the source is kept when
  // the export has no properties of its own to write.
  const xmp = metadata ? pdfXmpPacket(doc.metadata, metadata) : undefined
  if (xmp) writePdfXmpMetadata(pdf, xmp)
  else sourceAnnotations?.xmp(pdf)
  // The version of the source is kept, so the export says which version of PDF
  // it was written for.
  sourceAnnotations?.version(pdf)
  // Text fields carry hand-built appearance streams that mirror the canvas.
  // Saving with pdf-lib's default appearance update would replace them with a
  // WinAnsi standard-font rendering and lose the embedded face.
  const bytes = await pdf.save({
    useObjectStreams: true,
    addDefaultPage: false,
    updateFieldAppearances: false,
  })
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
  return {
    blob: new Blob([buffer], { type: 'application/pdf' }),
    pages: pages.length,
    vectorLayers: counters.vectorLayers,
    textLayers: counters.textLayers,
    textFields: counters.textFields,
    buttonFields: counters.buttonFields,
    choiceFields: counters.choiceFields,
    linkAnnotations: counters.linkAnnotations,
    stampAnnotations: counters.stampAnnotations,
    noteAnnotations: counters.noteAnnotations,
    markupAnnotations: counters.markupAnnotations,
    freeTextAnnotations: counters.freeTextAnnotations,
    drawingAnnotations: counters.drawingAnnotations,
    attachmentAnnotations: counters.attachmentAnnotations,
    rasterLayers: counters.rasterLayers,
    layerGroups,
    sourcePages,
    carriedAnnotations,
    bookmarks: outlineCount,
    attachments: attachmentCount,
    namedDestinations: namedDestinationCount,
    openAction,
    documentActions,
    documentScripts,
    pageTransitions,
    pageThumbnails,
    documentInfo: !!metadata && !!sourceAnnotations?.documentInfo() &&
      Object.keys(sourceAnnotations.documentInfo()).length > 0,
    structureElements: structure.elements,
    structurePages: structure.pages,
    structureAnnotations: structure.annotations,
    threads: threadCount,
    beads: beadCount,
    outputIntents: outputIntentCount,
    documentDetails: detailCount,
    associatedFiles: associatedCount,
    calculationOrder: calculationCount,
    signatureFields: counters.signatureFields,
    flattened: false,
  }
}
