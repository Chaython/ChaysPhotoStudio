/**
 * Fonts for structured PDF export.
 *
 * PDF text must reference an embedded font to be selectable, copyable and
 * searchable across viewers. The editor's text layers use system font families
 * that cannot be read from the browser, so PDF export maps families to a small
 * set of bundled, metric-compatible open fonts:
 *
 *   sans  -> Liberation Sans (Arial/Helvetica metrics)
 *   serif -> Tinos (Times New Roman metrics)
 *   mono  -> Cousine (Courier New metrics)
 *
 * The bundled faces are metric-compatible with the three families the editor
 * offers by default, so line wrapping and alignment stay close to the canvas
 * renderer while the glyphs remain real, selectable PDF text.
 *
 * Font bytes are fetched lazily from /fonts on first use and cached. If the
 * fetch fails (for example, an offline first run) the writer falls back to one
 * of the PDF standard fonts. Standard fonts are not embedded, but they keep the
 * text selectable and avoid failing the export.
 */
import { StandardFonts, type PDFDocument, type PDFFont } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'

export type PdfFontRole = 'sans' | 'serif' | 'mono'
export type PdfFontStyle = 'regular' | 'bold' | 'italic' | 'boldItalic'

export type PdfFontLoader = (
  role: PdfFontRole,
  style: PdfFontStyle,
  fileName: string,
) => Promise<Uint8Array | null>

interface FontFileSet {
  regular: string
  bold: string
  italic: string
  boldItalic: string
}

const FONT_FILES: Record<PdfFontRole, FontFileSet> = {
  sans: {
    regular: 'LiberationSans-Regular.ttf',
    bold: 'LiberationSans-Bold.ttf',
    italic: 'LiberationSans-Italic.ttf',
    boldItalic: 'LiberationSans-BoldItalic.ttf',
  },
  serif: {
    regular: 'Tinos-Regular.ttf',
    bold: 'Tinos-Bold.ttf',
    italic: 'Tinos-Italic.ttf',
    boldItalic: 'Tinos-BoldItalic.ttf',
  },
  mono: {
    regular: 'Cousine-Regular.ttf',
    bold: 'Cousine-Bold.ttf',
    italic: 'Cousine-Italic.ttf',
    boldItalic: 'Cousine-BoldItalic.ttf',
  },
}

const STANDARD_FONTS: Record<PdfFontRole, Record<PdfFontStyle, StandardFonts>> = {
  sans: {
    regular: StandardFonts.Helvetica,
    bold: StandardFonts.HelveticaBold,
    italic: StandardFonts.HelveticaOblique,
    boldItalic: StandardFonts.HelveticaBoldOblique,
  },
  serif: {
    regular: StandardFonts.TimesRoman,
    bold: StandardFonts.TimesRomanBold,
    italic: StandardFonts.TimesRomanItalic,
    boldItalic: StandardFonts.TimesRomanBoldItalic,
  },
  mono: {
    regular: StandardFonts.Courier,
    bold: StandardFonts.CourierBold,
    italic: StandardFonts.CourierOblique,
    boldItalic: StandardFonts.CourierBoldOblique,
  },
}

/** First family in a CSS font stack, lower-cased and unquoted. */
export function primaryFontFamily(fontFamily: string): string {
  const first = (fontFamily || '').split(',')[0]?.trim() ?? ''
  return first.replace(/^['"]|['"]$/g, '').toLowerCase()
}

/**
 * Map a CSS/editor font family to a bundled PDF font role. The mapping is
 * intentionally broad: a close embedded face is better than rasterizing every
 * text layer, and the caller still verifies glyph coverage before writing.
 */
export function pdfFontRoleFor(fontFamily: string): PdfFontRole {
  const family = primaryFontFamily(fontFamily)
  if (!family) return 'sans'
  if (/(mono|code|courier|consolas|menlo|monaco|terminal|fixed)/.test(family)) return 'mono'
  if (family === 'serif' || family === 'ui-serif') return 'serif'
  if (/(serif|georgia|times|garamond|palatino|baskerville|didot|cambria|book antiqua|bookman|constantia)/.test(family) &&
      !/sans[- ]?serif/.test(family)) return 'serif'
  return 'sans'
}

export function pdfFontStyleFor(bold: boolean, italic: boolean): PdfFontStyle {
  if (bold && italic) return 'boldItalic'
  if (bold) return 'bold'
  if (italic) return 'italic'
  return 'regular'
}

export function pdfFontFileName(role: PdfFontRole, style: PdfFontStyle): string {
  return FONT_FILES[role][style]
}

/** Resolve a public font file against the current deployment base path. */
export function pdfFontUrl(fileName: string): string | null {
  if (typeof document === 'undefined' || !document.baseURI) return null
  const base = document.baseURI.endsWith('/') ? document.baseURI : `${document.baseURI}/`
  try {
    return new URL(`fonts/${fileName}`, base).href
  } catch {
    return null
  }
}

function looksLikeFont(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 12) return false
  const tag = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3])
  if (tag === 'OTTO' || tag === 'true' || tag === 'ttcf') return true
  return bytes[0] === 0 && bytes[1] === 1 && bytes[2] === 0 && bytes[3] === 0
}

const fontBytesCache = new Map<string, Promise<Uint8Array | null>>()

/** Default loader: fetch a bundled font from the app's public directory. */
export const fetchPdfFontBytes: PdfFontLoader = async (_role, _style, fileName) => {
  const url = pdfFontUrl(fileName)
  if (!url) return null
  const cached = fontBytesCache.get(url)
  if (cached) return cached
  const request = (async () => {
    try {
      const response = await fetch(url, { cache: 'force-cache' })
      if (!response.ok) return null
      const bytes = new Uint8Array(await response.arrayBuffer())
      return looksLikeFont(bytes) ? bytes : null
    } catch {
      return null
    }
  })()
  fontBytesCache.set(url, request)
  return request
}

export class PdfFontProvider {
  private readonly cache = new Map<string, Promise<PDFFont>>()
  private readonly pdf: PDFDocument
  private readonly loader: PdfFontLoader

  constructor(pdf: PDFDocument, loader: PdfFontLoader = fetchPdfFontBytes) {
    this.pdf = pdf
    this.loader = loader
  }

  get(role: PdfFontRole, style: PdfFontStyle, subset = true): Promise<PDFFont> {
    const key = `${role}:${style}:${subset ? 'subset' : 'full'}`
    const cached = this.cache.get(key)
    if (cached) return cached
    const request = this.load(role, style, subset)
    this.cache.set(key, request)
    return request
  }

  private async load(role: PdfFontRole, style: PdfFontStyle, subset: boolean): Promise<PDFFont> {
    const fileName = FONT_FILES[role][style]
    try {
      const bytes = await this.loader(role, style, fileName)
      if (bytes && looksLikeFont(bytes)) {
        // Registration is per document. Calling it again is harmless and
        // avoids a stale global flag when several exports share a session.
        // pdf-lib's Fontkit type describes the same API exposed by
        // @pdf-lib/fontkit; the bundled declaration file needs a structural
        // cast because it does not type the default export.
        this.pdf.registerFontkit(fontkit as unknown as Parameters<PDFDocument['registerFontkit']>[0])
        return await this.pdf.embedFont(bytes, { subset })
      }
    } catch {
      // A missing or malformed font must not abort the export. Fall through to
      // a standard font so the text remains selectable.
    }
    return this.pdf.embedStandardFont(STANDARD_FONTS[role][style])
  }
}

const characterSets = new WeakMap<PDFFont, Set<number>>()

/** True when every non-control code point in `text` has a glyph in `font`. */
export function pdfFontCanEncode(font: PDFFont, text: string): boolean {
  let supported = characterSets.get(font)
  if (!supported) {
    try {
      supported = new Set(font.getCharacterSet())
    } catch {
      supported = new Set()
    }
    characterSets.set(font, supported)
  }
  for (const char of text) {
    const code = char.codePointAt(0)
    if (code === undefined) return false
    if (code === 0x0a || code === 0x0d) continue
    if (!supported.has(code)) return false
  }
  return true
}
