import type { ParsedDocument, ParsedDocumentLayer } from './document-parser-types'
import { createCanvas, ctx2d, uid } from '../utils/canvas'
import { choosePdfPages } from './pdf-page-picker'
import { MAX_PDF_BYTES, MAX_PDF_TOTAL_PIXELS, pdfRenderSize, selectedPdfPages, checkPdfPixelBudget, pdfIsEncrypted, type PdfRenderSize } from './pdf-import-plan'
import {
  pdfEditableText, pdfEditableVectors, pdfEditableTextWidgets,
  pdfEditableButtonWidgets, pdfEditableChoiceWidgets, pdfEditableLinkAnnotations,
  pdfEditableMarkupAnnotations, pdfEditableNoteAnnotations,
  pdfEditableFreeTextAnnotations, pdfEditableDrawingAnnotations,
  pdfEditablePushButtonWidgets, pdfEditableSignatureWidgets,
  pdfEditableStampAnnotations, pdfEditableImages, pdfEditableOutline,
  pdfEditableFileAttachmentAnnotations, pdfEditableNamedDestinations,
  pdfInvisibleTextIndexes,
  pdfRecoveryStatus,
  pdfUnsupportedAnnotationTypes, pdfUnsupportedAnnotationWarning,
  type PdfLinkPage,
} from './pdf-native'
import { pdfImageCanvas, pdfImageCropCanvas, pdfImagePixelSize } from './pdf-image-data'
import { pdfDocumentInfo } from './pdf-metadata'
import { pdfLayerKey } from './pdf-layer-key'
import {
  pdfRasterFingerprint,
  pdfSourcePageFingerprint,
} from './pdf-raster-fingerprint'

const MAX_RECOVERED_IMAGES = 48
const MAX_RECOVERED_IMAGE_PIXELS = 32_000_000

/**
 * Remember which recovered layers the import hid behind the page image.
 *
 * A structure export replaces the page image with the recovered text, vectors,
 * images and annotations, so it needs to know which layers were hidden by the
 * import and which ones the user chose to hide later. The engine clears the
 * marker as soon as the user toggles a layer's visibility.
 */
function markRecoveredStructure(layers: ParsedDocumentLayer[]): ParsedDocumentLayer[] {
  return layers.map(layer => {
    const metadata = { ...(layer.metadata ?? {}) }
    if (layer.visible === false) metadata.defaultHidden = true
    // The key tells the export whether the layer still looks the way the
    // import found it, so a layer the user changed is drawn by the export
    // itself instead of keeping the appearance of the source.
    const key = pdfLayerKey(layer)
    if (key) metadata.sourceShapeKey = key
    return { ...layer, metadata }
  })
}

type PdfImageObjects = {
  get(id: string, callback?: (data: unknown) => void): unknown
}

/** Resolve a PDF.js image object, which may arrive asynchronously from the worker. */
function readPdfJsImageObject(objs: PdfImageObjects, id: string): Promise<unknown> {
  return new Promise(resolve => {
    let settled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    const finish = (data: unknown) => {
      if (settled) return
      settled = true
      if (timer !== null) clearTimeout(timer)
      resolve(data ?? null)
    }
    try {
      objs.get(id, finish)
      // page.render() normally resolves every painted image first. This guard
      // only keeps a malformed page from stalling the whole import.
      timer = setTimeout(() => finish(null), 3000)
    } catch {
      finish(null)
    }
  })
}

/**
 * Rasterize the actual visual PDF pages via bundled PDF.js. This replaces the
 * old stream-regex extractor, which misplaced XObjects, dropped vectors and
 * sometimes returned blank pages. An untouched reference raster preserves
 * visual fidelity, while supported text runs and vectors are ALSO recovered
 * into hidden native text/shape layers for independent editing.
 *
 * The runtime and worker are lazy-loaded together by pdfjs-dist/webpack.mjs,
 * so no CDN, native Ghostscript, browser PDF plug-in or network is necessary.
 */
export async function renderPdfPages(bytes: Uint8Array, fileName: string): Promise<ParsedDocument> {
  if (typeof document === 'undefined') throw new Error('PDF rendering requires a browser canvas')
  if (bytes.byteLength < 8 || bytes.byteLength > MAX_PDF_BYTES) {
    throw new Error('PDF is empty or exceeds the 100 MiB import limit')
  }
  // Every layer recovered from this container carries the same identity. A
  // cross-document copy keeps that identity, so the destination exporter can
  // tell it apart from provenance that belongs to the destination PDF.
  const sourcePdfId = uid()

  const pdfjs = await import('pdfjs-dist/webpack.mjs')
  const task = pdfjs.getDocument({
    data: bytes.slice(), // give the worker ownership of a copy
    isEvalSupported: false,
    enableXfa: false,
    stopAtErrors: true,
  })
  let pdf: Awaited<typeof task.promise> | null = null
  try {
    pdf = await task.promise // rejects for invalid, corrupt and encrypted PDFs
    const choice = await choosePdfPages(fileName, pdf.numPages)
    const indices = selectedPdfPages(pdf.numPages, choice)
    // Named destinations are document-scoped; resolve them once so a link can
    // point at a named destination of any imported page. A failure loses a
    // target that no editor layer represents, so the document is marked.
    const navigation = pdfRecoveryStatus()
    let namedDestinations: Awaited<ReturnType<typeof pdf.getDestinations>> | undefined
    try {
      namedDestinations = await pdf.getDestinations()
    } catch {
      namedDestinations = undefined
      navigation.incomplete = true
    }
    // Bookmarks are document-scoped as well. They are recovered here so a
    // structured export can write them back with their destinations.
    let outline: Awaited<ReturnType<typeof pdf.getOutline>> | null = null
    try {
      outline = await pdf.getOutline()
    } catch {
      outline = null
      navigation.incomplete = true
    }
    // Signed signature fields cannot be re-registered in a newly written PDF:
    // their byte range covers the original file. Ask PDF.js which field names
    // carry a valid signature, so those widgets are recovered as empty
    // signature fields that keep the mark of the source. If signature metadata
    // cannot be read, no signature widget is recovered at all.
    let signedSignatureFields: Set<string> | null = new Set()
    try {
      const signatures = await pdf.getSignatures()
      for (const signature of signatures ?? []) {
        const fieldName = (signature as { fieldName?: unknown }).fieldName
        if (typeof fieldName === 'string' && fieldName) {
          signedSignatureFields.add(fieldName)
        }
      }
    } catch {
      signedSignatureFields = null
    }
    const layers: ParsedDocumentLayer[] = []
    let width = 1, height = 1, pixels = 0
    let firstScale = 2
    let recoveredText = 0, recoveredVectors = 0, recoveredImages = 0
    let recoveredImagePixels = 0
    let truncatedObjects = false
    // An encrypted document cannot be read back: the content of its pages is
    // locked, so the export keeps the page images instead of the original
    // content.
    const encrypted = pdfIsEncrypted(bytes)
    const unsupportedAnnotations = new Map<string, number>()
    // Annotation recovery has hard safety bounds. A page that exceeded one is
    // marked durably so PDF export fails closed instead of silently dropping
    // link targets or form semantics.
    const annotationOverflowPages = new Set<number>()
    // The pages of the import are known before the annotations of the first
    // page are recovered, so a link may point at another imported page. The
    // destination coordinates live in the default user space of the target
    // page, so its scale and view-box origin are kept as well.
    const linkPages: (PdfLinkPage | undefined)[] = new Array(pdf.numPages)
    const pageSizes = new Map<number, PdfRenderSize>()
    for (const index of indices) {
      const page = await pdf.getPage(index + 1)
      const natural = page.getViewport({ scale: 1 })
      const size = pdfRenderSize(natural.width, natural.height)
      pixels = checkPdfPixelBudget(pixels, size.pixels)
      if (pixels > MAX_PDF_TOTAL_PIXELS) throw new Error('PDF raster budget exceeded')
      pageSizes.set(index, size)
      linkPages[index] = {
        refKey: `${page.ref.num}:${page.ref.gen}`,
        pageNumber: index + 1,
        // The viewport transform multiplies the requested scale by /UserUnit,
        // and destination coordinates are relative to the view box origin.
        scale: size.scale * page.userUnit,
        originX: page.view[0], originY: page.view[1],
        rotation: page.rotate,
      }
    }
    // The bookmarks are recovered once every imported page is known, because a
    // bookmark may point at any of them.
    const recoveredOutline = pdfEditableOutline(outline, { pages: linkPages, namedDestinations },
      navigation)
    // The named destinations are recovered as well, so other documents and
    // tools can still reach the places of the document by their name.
    const recoveredDestinations = pdfEditableNamedDestinations(
      namedDestinations, { pages: linkPages }, navigation)
    // The information dictionary of the document is read as well, so the File
    // Info panel shows the title, the author and the keywords of the source.
    const sourceInfo = await pdf.getMetadata()
      .then(result => pdfDocumentInfo(result.info))
      .catch(() => undefined)
    for (const index of indices) {
      const page = await pdf.getPage(index + 1)
      try {
        const size = pageSizes.get(index)!
        const viewport = page.getViewport({ scale: size.scale })
        const canvas = createCanvas(size.width, size.height)
        const context = ctx2d(canvas)
        await page.render({
          canvas,
          canvasContext: context,
          viewport,
          background: 'rgb(255,255,255)',
        }).promise
        if (layers.length === 0) firstScale = size.scale
        width = Math.max(width, canvas.width)
        height = Math.max(height, canvas.height)
        const firstPage = layers.length === 0
        const sourceRasterFingerprint = await pdfRasterFingerprint(canvas)
        const sourcePageFingerprint = sourceRasterFingerprint
          ? await pdfSourcePageFingerprint(sourcePdfId, index + 1, sourceRasterFingerprint)
          : undefined
        layers.push({
          kind: 'raster', name: `PDF Page ${index + 1} · Visual reference`,
          canvas, left: 0, top: 0, visible: firstPage,
          metadata: { sourceFormat: 'pdf', pageNumber: index + 1, rasterScale: size.scale,
            visualReference: true,
            // The exporter compares the live raster with this fingerprint before
            // it reuses the original PDF page content. A pixel edit therefore
            // cannot be discarded in favor of the untouched source page.
            sourceRasterFingerprint,
            // The page fingerprint binds those pixels to this one-based page
            // and this PDF container, so copied or swapped page metadata cannot
            // make the wrong source page eligible for reuse.
            sourcePageFingerprint,
            // The source page may scale its user space units; the export needs
            // the factor to keep source lengths (a widget border width) in
            // the same proportion as the page.
            sourceUserUnit: page.userUnit || 1,
            // Only the first page image starts visible. A PDF export still
            // writes every imported page, so the later pages keep a marker
            // that tells the export the image was hidden by the import and
            // not by the user.
            ...(firstPage ? {} : { defaultHidden: true }) },
        })
        // Each PDF page retains its pixel-perfect reference. Native text/shape
        // layers are hidden initially so fonts, masks, images, transparency and
        // unsupported effects never unexpectedly change the imported image.
        // Reveal desired edit layers and hide the reference to replace content.
        // The operator list is read first: it says which text runs the source
        // painted invisibly, the way a scanned page carries its words.
        let operatorList: Awaited<ReturnType<typeof page.getOperatorList>> | null = null
        if (recoveredText + recoveredVectors + recoveredImages < 512) try {
          operatorList = await page.getOperatorList()
        } catch {
          // Do not fail an otherwise correctly rendered PDF due to missing
          // operator list support or an unrepresentable PDF object.
        }
        if (recoveredText + recoveredVectors + recoveredImages < 512) try {
          const { items, styles } = await page.getTextContent({ disableNormalization: false })
          const invisible = operatorList
            ? pdfInvisibleTextIndexes(operatorList, pdfjs.OPS, items)
            : null
          const recovered = pdfEditableText({ items, styles }, viewport.transform as
            [number, number, number, number, number, number], canvas.width, canvas.height,
            index + 1, invisible ?? undefined)
          const budget = Math.max(0, 512 - (recoveredText + recoveredVectors + recoveredImages))
          const included = markRecoveredStructure(recovered).slice(0, budget)
          recoveredText += included.length
          if (included.length < recovered.length) truncatedObjects = true
          layers.push(...included)
        } catch {
          // A page's raster is still valid when semantic extraction fails.
        }
        try {
          const widgets = await page.getAnnotations({ intent: 'display' })
          if (widgets.length > 2000) annotationOverflowPages.add(index + 1)
          const matrix = viewport.transform as [number, number, number, number, number, number]
          // The status records every annotation that was skipped or only partly
          // recovered. The page is marked, so the export fails closed for it
          // instead of losing a link target or a form semantic.
          const status = pdfRecoveryStatus()
          const recovered = [
            ...pdfEditableTextWidgets(widgets, matrix, canvas.width, canvas.height, index + 1),
            ...(signedSignatureFields
              ? pdfEditableSignatureWidgets(widgets, matrix, canvas.width,
                  canvas.height, index + 1, signedSignatureFields)
              : []),
            ...pdfEditableChoiceWidgets(widgets, matrix, canvas.width, canvas.height, index + 1),
            ...pdfEditableButtonWidgets(widgets, matrix, canvas.width, canvas.height, index + 1),
            ...pdfEditablePushButtonWidgets(widgets, matrix, canvas.width, canvas.height, index + 1),
            ...pdfEditableLinkAnnotations(widgets, matrix, canvas.width, canvas.height, index + 1,
              {
                pageRef: page.ref, pageIndex: index,
                // The viewport transform multiplies the requested scale by
                // /UserUnit, and destination coordinates are relative to the
                // view box origin, so carry both into recovery.
                pageScale: size.scale * page.userUnit,
                pageOriginX: page.view[0], pageOriginY: page.view[1],
                pageRotation: page.rotate, namedDestinations,
                // Every imported page can be the target of a destination.
                pages: linkPages,
              }, status),
            ...pdfEditableMarkupAnnotations(widgets, matrix, canvas.width, canvas.height,
              index + 1, status),
            ...pdfEditableNoteAnnotations(widgets, matrix, canvas.width, canvas.height, index + 1),
            ...pdfEditableFreeTextAnnotations(widgets, matrix, canvas.width, canvas.height, index + 1),
            ...pdfEditableDrawingAnnotations(widgets, matrix, canvas.width, canvas.height,
              index + 1, status),
            ...pdfEditableStampAnnotations(widgets, matrix, canvas.width, canvas.height, index + 1),
            ...pdfEditableFileAttachmentAnnotations(
              widgets, matrix, canvas.width, canvas.height, index + 1),
          ]
          // Every widget of the source must be represented by a layer. A widget
          // that no layer stands for keeps its form semantics only inside the
          // retained bytes, so the page is marked when they are gone.
          const recoveredWidgetIndexes = new Set(recovered.flatMap(layer => {
            const widgetIndex = layer.metadata?.sourceWidgetIndex
            return typeof widgetIndex === 'number' ? [widgetIndex] : []
          }))
          for (const [widgetIndex, widget] of widgets.entries()) {
            if (widget?.subtype !== 'Widget') continue
            if (!recoveredWidgetIndexes.has(widgetIndex)) {
              status.incomplete = true
              break
            }
          }
          if (status.incomplete) annotationOverflowPages.add(index + 1)
          const budget = Math.max(0, 512 - (recoveredText + recoveredVectors + recoveredImages))
          const included = markRecoveredStructure(recovered).slice(0, budget)
          recoveredText += included.length
          if (included.length < recovered.length) {
            truncatedObjects = true
            annotationOverflowPages.add(index + 1)
          }
          layers.push(...included)
        } catch {
          // The annotation set could not be enumerated. The page image still
          // imports, but PDF export must not assume that every link and form
          // semantic was represented by an editor layer.
          annotationOverflowPages.add(index + 1)
        }
        // Report the annotation types the editor cannot recover, so the user
        // knows they stay inside the imported page image. Print-only
        // annotations (printer marks, trap nets) are included as well.
        try {
          const allAnnotations = await page.getAnnotations({ intent: 'any' })
          for (const annotation of allAnnotations) {
            const subtype = typeof annotation?.subtype === 'string' ? annotation.subtype : ''
            if (!subtype || !pdfUnsupportedAnnotationTypes.has(subtype)) continue
            unsupportedAnnotations.set(subtype, (unsupportedAnnotations.get(subtype) ?? 0) + 1)
          }
        } catch {
          // Annotation diagnostics are optional; the page image is unaffected.
        }
        const contentStart = layers.length
        if (operatorList && recoveredText + recoveredVectors + recoveredImages < 512) try {
          const recovered = pdfEditableVectors(operatorList, pdfjs.OPS,
            viewport.transform as [number, number, number, number, number, number],
            canvas.width, canvas.height, index + 1)
          const budget = Math.max(0, 512 - (recoveredText + recoveredVectors + recoveredImages))
          const included = markRecoveredStructure(recovered).slice(0, budget)
          recoveredVectors += included.length
          if (included.length < recovered.length) truncatedObjects = true
          layers.push(...included)
        } catch {
          // Unrepresentable PDF shapes remain in the visual reference.
        }
        if (operatorList && recoveredText + recoveredVectors + recoveredImages < 512) try {
          const placements = pdfEditableImages(operatorList, pdfjs.OPS,
            viewport.transform as [number, number, number, number, number, number],
            canvas.width, canvas.height)
          const sources = new Map<string, HTMLCanvasElement | null>()
          const inlineSources = new WeakMap<object, HTMLCanvasElement | null>()
          for (const placement of placements) {
            if (recoveredText + recoveredVectors + recoveredImages >= 512 ||
                recoveredImages >= MAX_RECOVERED_IMAGES) {
              truncatedObjects = true
              break
            }
            if (!(placement.fillAlpha > 0)) continue
            const imageData = placement.inlineImage ??
              (placement.objId ? await readPdfJsImageObject(page.objs, placement.objId) : null)
            if (!imageData) continue
            const pixelSize = pdfImagePixelSize(imageData)
            if (!pixelSize) continue
            let source: HTMLCanvasElement | null | undefined
            if (placement.objId) {
              if (sources.has(placement.objId)) source = sources.get(placement.objId)
              else {
                if (recoveredImagePixels + pixelSize.pixels > MAX_RECOVERED_IMAGE_PIXELS) {
                  truncatedObjects = true
                  break
                }
                source = pdfImageCanvas(imageData)
                sources.set(placement.objId, source)
                if (source) recoveredImagePixels += pixelSize.pixels
              }
            } else if (placement.inlineImage && typeof placement.inlineImage === 'object') {
              const key = placement.inlineImage
              if (inlineSources.has(key)) source = inlineSources.get(key)
              else {
                if (recoveredImagePixels + pixelSize.pixels > MAX_RECOVERED_IMAGE_PIXELS) {
                  truncatedObjects = true
                  break
                }
                source = pdfImageCanvas(imageData)
                inlineSources.set(key, source)
                if (source) recoveredImagePixels += pixelSize.pixels
              }
            }
            if (!source) continue
            if (placement.sourceRect) {
              const rect = placement.sourceRect
              const cropPixels = rect.width * rect.height
              if (recoveredImagePixels + cropPixels > MAX_RECOVERED_IMAGE_PIXELS) {
                truncatedObjects = true
                break
              }
              const cropped = pdfImageCropCanvas(source, rect)
              if (!cropped) continue
              recoveredImagePixels += cropPixels
              source = cropped
            }
            const quad = placement.quad
            const minX = Math.min(...quad.map(point => point.x))
            const minY = Math.min(...quad.map(point => point.y))
            const maxX = Math.max(...quad.map(point => point.x))
            const maxY = Math.max(...quad.map(point => point.y))
            layers.push({
              kind: 'smart',
              name: `PDF P${index + 1} · Image ${recoveredImages + 1}`,
              visible: false,
              source,
              opacity: Math.round(placement.fillAlpha * 100),
              transform: {
                x: (quad[0].x + quad[1].x + quad[2].x + quad[3].x) / 4,
                y: (quad[0].y + quad[1].y + quad[2].y + quad[3].y) / 4,
                scale: 1, rotation: 0,
                quad: [
                  { x: quad[0].x, y: quad[0].y },
                  { x: quad[1].x, y: quad[1].y },
                  { x: quad[2].x, y: quad[2].y },
                  { x: quad[3].x, y: quad[3].y },
                ],
              },
              metadata: {
                sourceFormat: 'pdf', pageNumber: index + 1, editableObject: 'image',
                sourceObjectClass: 'content', sourceObjectKind: 'image',
                sourceObjectKey: `pdf:p${index + 1}:image:${placement.sourceOperatorIndex}:${placement.repeatIndex ?? 0}`,
                sourceOperatorIndex: placement.sourceOperatorIndex,
                sourceObjectId: placement.objId ?? '',
                sourceTransform: [...placement.matrix],
                sourceCanvasRect: [minX, minY, Math.max(1, maxX - minX), Math.max(1, maxY - minY)],
                approximateAppearance: placement.approximate,
                defaultHidden: true,
              },
            })
            recoveredImages++
          }
        } catch {
          // Image extraction is best-effort; the page raster already contains it.
        }
        // PDF painting order is bottom-to-top. Interleave recovered vector and
        // image layers by operator position so revealing native layers does not
        // put a background image above text/vectors painted later.
        const content = layers.splice(contentStart)
        content.sort((a, b) => {
          const ai = typeof a.metadata?.sourceOperatorIndex === 'number'
            ? a.metadata.sourceOperatorIndex : Number.MAX_SAFE_INTEGER
          const bi = typeof b.metadata?.sourceOperatorIndex === 'number'
            ? b.metadata.sourceOperatorIndex : Number.MAX_SAFE_INTEGER
          return ai - bi
        })
        layers.push(...content)
      } finally {
        page.cleanup()
      }
    }
    if (!layers.length || !layers[0].canvas) throw new Error('PDF yielded no rendered pages')
    for (const layer of layers) {
      layer.metadata = { ...(layer.metadata ?? {}), sourcePdfId }
    }
    const unsupportedWarning = pdfUnsupportedAnnotationWarning(unsupportedAnnotations)
    const composite = createCanvas(width, height)
    const compositeCtx = ctx2d(composite)
    compositeCtx.fillStyle = '#ffffff'
    compositeCtx.fillRect(0, 0, width, height)
    compositeCtx.drawImage(layers[0].canvas, 0, 0)
    return {
      name: fileName, width, height, composite, layers,
      sourceBitDepth: 8, resolutionPpi: Math.round(firstScale * 72),
      documentInfo: sourceInfo,
      pdfSource: {
        // PDF.js received a copy above, so this original buffer stays intact
        // for page operations without retaining a third full-size copy.
        bytes,
        fileName,
        sourcePdfId,
        pageCount: pdf.numPages,
        importedPages: indices,
        ...(annotationOverflowPages.size
          ? { annotationOverflowPages: [...annotationOverflowPages].sort((a, b) => a - b) }
          : {}),
        ...(navigation.incomplete ? { navigationIncomplete: true as const } : {}),
        ...(recoveredOutline.length ? { outline: recoveredOutline } : {}),
        ...(recoveredDestinations.length
          ? { namedDestinations: recoveredDestinations }
          : {}),
      },
      warnings: [
        `Recovered ${recoveredText} editable text runs/fields/links/annotations, ${recoveredVectors} editable vector paths and ${recoveredImages} embedded images. Hidden native layers can be revealed in Layers; hide the PDF visual reference to replace its contents, or export with "Rebuild imported pages from recovered structure" to write the recovered structure instead of the page image.`,
        'Original PDF page renderings remain the authoritative visible reference. Native text uses substitute fonts where necessary; complex PDF effects, clipping, stencil-masked images and unsupported shapes may remain raster-only. Exported page images keep their recovered text as an invisible text layer, so they stay selectable, searchable and copyable. A PDF export writes one page per imported PDF page, each with its own size, page image and recovered structure.',
        'An untouched imported page is written from the original PDF content during a PDF export, so its text, vectors and images stay real PDF objects that can be selected, searched, copied and edited. The controls of an imported form are written back as real fields, so the export stays a fillable form; without fillable fields they keep the appearance of the imported widget. The layers of the source keep their visibility in the export. A page whose recovered content you showed keeps its page image, so the original content stays visible under your change. A page that carries an adjustment layer, a clipping or a blend mode PDF does not know becomes a picture on its own, while the other pages keep their structure.',
        'The original PDF bytes are retained in memory for PDF Page Manager; page reorder, rotation, deletion, extraction and merging preserve untouched PDF text, vectors, images and annotation appearances, and re-register copied AcroForm fields. External links and same-page internal links are recovered as transparent Link layers and written back as clickable annotations on structured export; cross-page destinations remain in the original PDF for Page Manager. Highlights, underlines, strikeouts, notes, free text, ink, geometric annotations, stamps, push-button placeholders, paperclips and signature widgets are recovered as native layers. A signed signature field keeps the mark of the signature and is written as an empty field that can be signed again, because the signature itself covers the bytes of the source document. A multimedia annotation, a redaction or a printer mark is written back as an annotation of the export.',
        ...(recoveredOutline.length
          ? [`Recovered ${recoveredOutline.length} PDF bookmarks with their titles, nesting and destinations; a PDF export writes them back into the exported document.`]
          : []),
        'Field JavaScript actions are recovered from imported form widgets and can be written back with "Keep imported form scripts" during PDF export. The rich-text value and the partial field name of a field are read back from the retained original document when fillable fields are exported; rich-text formatting and XFA form data are not preserved.',
        ...(unsupportedWarning ? [unsupportedWarning] : []),
        ...(encrypted
          ? ['This PDF is encrypted, so its original content cannot be read back: a PDF export keeps the page images. Export with "Rebuild imported pages from recovered structure" to write the recovered text and vectors instead.']
          : []),
        ...(truncatedObjects ? ['Editable PDF extraction reached the 512-object or image-memory limit. Remaining content stays in the original page reference.'] : []),
        ...(annotationOverflowPages.size
          ? [`PDF annotation recovery was incomplete on ${[...annotationOverflowPages].sort((a, b) => a - b).join(', ')}. PDF export fails closed for those pages so no link target or form semantic is silently lost.`]
          : []),
        ...(navigation.incomplete
          ? ['PDF bookmarks or named destinations could not be recovered completely. PDF export fails closed for the whole document so no navigation target is silently lost.']
          : []),
        ...(pdf.numPages > 1 ? [`Imported ${indices.length} of ${pdf.numPages} PDF pages. Only the first visual reference is initially visible; a PDF export still writes every imported page.`] : []),
        ...(firstScale < 2 ? ['Page raster size was reduced to fit the safe import memory limit.'] : []),
      ],
    }
  } finally {
    try { await task.destroy() } catch { /* worker may have failed during loading */ }
  }
}
