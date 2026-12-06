// File IO: open images, place layers, project save/load, export
import { engine } from './engine'
import { normalizeCountMarkers } from '../count-markers'
import { useEditorStore } from '../store'
import { fileToCanvas, createCanvas, ctx2d, downloadBlob, uid, canvasProfile, canvasPixelCapabilities, getFloat16ImageData, putFloat16Pixels, setCanvasWorkingProfile, hdrFloat32ToPreviewCanvas } from '../utils/canvas'
import { newLayer } from './document'
import { DEFAULT_SHAPE, DEFAULT_TEXT } from './defaults'
import type { HistoryState, ImageMetadata, Layer, PsDocument, ShapeSpec, TextSpec } from '../types'
import type { FrameRef } from '../tools/frame-tool'
import { decodeFile, detectFormat, psdNativeObjectKind, psdPixelFingerprint } from '../formats'
import type { DecodedImage, ImportFormatId, ParsedDocumentLayer } from '../formats'
import { hasDedicatedDocumentParser, isPhotopeaPublishedExtension, isVideoImport, publishedFormatKind } from '../formats'
import { metadataResolutionPpi, readImageMetadata } from '../formats/metadata'
import { mergePdfDocumentInfo } from '../formats/pdf-metadata'
import { chooseImagePages } from '../formats/page-select'
import { chooseRawDevelopSettings, makeBatchSafeRawSettings, type RawDevelopSettings } from '../formats/raw-develop'
import { cloneVectorMask, normalizeVectorMask } from './vector-mask'
import { normalizeWebRegions } from '../web-assets'
import { normalizeArtboards } from '../artboards'
import { normalizeLayerStyleReferences, normalizeLinkedDesignStyles } from '../linked-design-styles'

// Source-embedded RAW Smart Objects deliberately cap project size. Large camera
// files still open as ordinary rasters, with an explicit user-facing warning.
const MAX_EMBEDDED_RAW_BYTES = 64 * 1024 * 1024
async function embeddedRawSource(file: File, settings: RawDevelopSettings): Promise<NonNullable<Layer['rawSmart']> | null> {
  if (file.size > MAX_EMBEDDED_RAW_BYTES) return null
  return {
    fileName: file.name,
    mimeType: file.type || 'application/octet-stream',
    dataBase64: bytesToBase64(new Uint8Array(await file.arrayBuffer())),
    settings: structuredClone(settings),
  }
}

/** formats our own codecs handle — everything else prefers the browser
 *  decoder and only falls back to decodeFile when that fails */
const CODEC_FORMATS: readonly ImportFormatId[] = ['tiff', 'psd', 'tga', 'ppm', 'pfm', 'hdr', 'qoi', 'pcx', 'ico', 'icns', 'dds', 'iff', 'anim', 'sgi', 'sunras', 'exr', 'fits', 'dicom']

/** sniff the first 64 bytes — enough for every magic-byte signature we know */
async function sniffFormat(file: File): Promise<ImportFormatId | null> {
  try {
    const head = new Uint8Array(await file.slice(0, 256).arrayBuffer())
    return detectFormat(head)
  } catch {
    return null
  }
}

interface DecodedCanvas {
  canvas: HTMLCanvasElement
  sourceBitDepth: number
  workingBitDepth: 8 | 16 | 32
  resolutionPpi?: number
  hdrPixels?: Float32Array
  warnings?: string[]
}

/** Decode while retaining source precision. Custom high-depth codecs create
 * rgba-float16 canvases when the runtime supports them; otherwise they expose
 * the same file through an 8-bit compatibility preview. */
async function decodeToCanvas(file: File, rawSettings?: RawDevelopSettings): Promise<DecodedCanvas> {
  // Videos are NOT images: use the interactive picker before fileToCanvas()
  // tries the raster path and before any fallback captures a default frame.
  // This also covers Place as Smart Object and drag-and-drop import.
  if (isVideoImport(file)) {
    const decoded = await decodeFile(file)
    return {
      canvas: decoded.canvas, sourceBitDepth: 8,
      workingBitDepth: canvasProfile(decoded.canvas).bitDepth,
    }
  }
  const format = await sniffFormat(file)
  // RAW extensions may have a TIFF header but require a RAW decoder, not the TIFF codec.
  // Do not silently hide that the embedded camera preview is only 8-bit.
  if (publishedFormatKind(file.name) === 'raw') {
    const decoded = await decodeFile(file, {rawSettings})
    return {
      canvas: decoded.canvas,
      sourceBitDepth: decoded.sourceBitDepth ?? 8,
      workingBitDepth: canvasProfile(decoded.canvas).bitDepth,
      warnings: decoded.warnings,
    }
  }
  if (format && CODEC_FORMATS.includes(format)) {
    const decoded = await decodeFile(file)
    return {
      canvas: decoded.canvas,
      sourceBitDepth: decoded.sourceBitDepth ?? 8,
      workingBitDepth: decoded.sourceFloatPixels && decoded.sourceColorSpace === 'linear-srgb' ? 32 : canvasProfile(decoded.canvas).bitDepth,
      resolutionPpi: decoded.resolutionPpi,
      hdrPixels: decoded.sourceFloatPixels && decoded.sourceColorSpace === 'linear-srgb'
        ? new Float32Array(decoded.sourceFloatPixels)
        : undefined,
    }
  }
  try {
    const canvas = await fileToCanvas(file)
    return { canvas, sourceBitDepth: 8, workingBitDepth: canvasProfile(canvas).bitDepth }
  } catch {
    const decoded = await decodeFile(file, { firstFrameOnly: true })
    return {
      canvas: decoded.canvas,
      sourceBitDepth: decoded.sourceBitDepth ?? 8,
      workingBitDepth: decoded.sourceFloatPixels && decoded.sourceColorSpace === 'linear-srgb' ? 32 : canvasProfile(decoded.canvas).bitDepth,
      resolutionPpi: decoded.resolutionPpi,
      hdrPixels: decoded.sourceFloatPixels && decoded.sourceColorSpace === 'linear-srgb'
        ? new Float32Array(decoded.sourceFloatPixels)
        : undefined,
    }
  }
}

export async function openFiles(files: File[], asLayer = false) {
  const store = useEditorStore.getState()
  // One opt-in recipe per multi-file Open/Place command, not application-wide.
  // Sequential processing keeps source files and Smart Objects independent.
  let batchTemplate:RawDevelopSettings|null=null
  let batchApplied=0
  for (const [fileIndex,file] of files.entries()) {
    if (file.name.endsWith('.zproj.json')) { await openProjectFile(file); continue }
    const format = await sniffFormat(file)
    if (!format && !file.type.startsWith('image/') && !isVideoImport(file) && !isPhotopeaPublishedExtension(file.name)) {
      store.pushToast(`Skipped ${file.name} — unsupported file type`, 'error')
      continue
    }
    try {
      const isRaw=publishedFormatKind(file.name)==='raw'
      // Image metadata readers may buffer the entire input; never do this
      // for video files just to select one frame.
      const metadata = (!isVideoImport(file) && (!asLayer||isRaw)) ? await readImageMetadata(file).catch(() => undefined) : undefined
      let selectedBatch:RawDevelopSettings|null=null
      const usingBatch=isRaw && batchTemplate!==null
      const remainingRaw=isRaw&&!batchTemplate
        ? files.slice(fileIndex+1).filter(candidate=>publishedFormatKind(candidate.name)==='raw').length : 0
      const rawSettings=isRaw
        ? batchTemplate
          ? makeBatchSafeRawSettings(batchTemplate)
          : await chooseRawDevelopSettings(file.name,undefined,metadata,file,
            remainingRaw>0?{
              remaining:remainingRaw,
              onApplyToRemaining:settings=>{selectedBatch=makeBatchSafeRawSettings(settings)},
            }:undefined)
        : undefined
      if (rawSettings === null) continue
      // RAW originals are stored losslessly inside Smart Objects; imported
      // previews are independently editable, and settings can be changed later.
      if (publishedFormatKind(file.name)==='raw' && rawSettings?.smartObject) {
        const decoded=await decodeToCanvas(file,rawSettings)
        const embedded=await embeddedRawSource(file,rawSettings)
        if (!embedded) store.pushToast('RAW exceeds 64 MiB: importing raster without embedded source', 'info')
        if (asLayer && engine.activeDoc) {
          if (embedded) {
            const layer=engine.placeSmartLayer(decoded.canvas,file.name.replace(/\.[^.]+$/,''))
            if (layer)engine.setLayerProps(layer.id,{rawSmart:embedded},{label:'Embed original camera RAW'})
          } else engine.addLayerFromCanvas(decoded.canvas,file.name.replace(/\.[^.]+$/,''))
        } else {
          const doc=engine.addCanvasDocument(decoded.canvas,file.name,{
            sourceBitDepth:decoded.sourceBitDepth,workingBitDepth:decoded.workingBitDepth,
            resolutionPpi:decoded.resolutionPpi??metadataResolutionPpi(metadata),metadata,
          })
          if(embedded){
            const layer=doc.layers[0]
            engine.setLayerProps(layer.id,{
              kind:'smart',canvas:null,source:decoded.canvas,
              transform:{x:doc.width/2,y:doc.height/2,scale:1,rotation:0},
              rawSmart:embedded,
            },{label:'Open RAW Smart Object'})
          }
        }
        for(const warning of decoded.warnings??[])store.pushToast(`${file.name}: ${warning}`,'info')
        if(selectedBatch){
          batchTemplate=selectedBatch
          store.pushToast('Batch RAW development enabled for remaining selected RAW photos','info')
        }
        if(usingBatch)batchApplied++
        continue
      }

      if (!asLayer && format === 'psd') {
        const decoded = await decodeFile(file)
        if (decoded.psdLayers?.length) {
          addPsdDocument(file.name, decoded, metadata)
          for (const warning of (decoded.warnings ?? []).slice(0, 3)) store.pushToast(`${file.name}: ${warning}`, 'info')
          if ((decoded.warnings?.length ?? 0) > 3) store.pushToast(`${decoded.warnings!.length - 3} additional PSD compatibility warnings`, 'info')
          continue
        }
        const flattenedPsd = engine.addCanvasDocument(decoded.canvas, file.name, {
          sourceBitDepth: decoded.sourceBitDepth ?? 8,
          workingBitDepth: decoded.sourceFloatPixels ? 32 : canvasProfile(decoded.canvas).bitDepth,
          hdrPixels: decoded.sourceFloatPixels,
          resolutionPpi: decoded.resolutionPpi ?? metadataResolutionPpi(metadata), metadata,
          psdImageResources: decoded.psdImageResources?.map(bytesToBase64),          psdGlobalLayerMaskData: decoded.psdGlobalLayerMaskData?.length ? bytesToBase64(decoded.psdGlobalLayerMaskData) : undefined,          psdGlobalAdditionalInfo: decoded.psdGlobalAdditionalInfo?.map(bytesToBase64),
          psdGlobalOpaqueTail: decoded.psdGlobalOpaqueTail?.length ? bytesToBase64(decoded.psdGlobalOpaqueTail) : undefined,
          psdSourceColorMode: decoded.psdSourceColorMode,
          psdColorModeData: decoded.psdColorModeData?.length ? bytesToBase64(decoded.psdColorModeData) : undefined,
          psdExtraMergedChannels: decoded.psdExtraMergedChannels?.map(bytesToBase64),
        })
        flattenedPsd.guides = (decoded.psdGuides ?? []).map(g => ({ ...g, id: uid() }))
        flattenedPsd.savedPaths = (decoded.psdPaths ?? []).map(p => ({ ...p, id: uid(), anchors: p.anchors.map(a => ({ ...a })) }))
        flattenedPsd.psdEditablePathResourceIds = (decoded.psdPaths ?? []).map(p => p.psdPathResourceId)
        for (const warning of (decoded.warnings ?? []).slice(0, 3)) store.pushToast(`${file.name}: ${warning}`, 'info')
        continue
      }
      if (!asLayer && hasDedicatedDocumentParser(file.name)) {
        const decoded = await decodeFile(file)
        if (decoded.documentLayers?.length) {
          // A PDF keeps its title, its author and its keywords in the file, so
          // they are shown in the File Info panel and written back on export.
          addStructuredDocument(file.name, decoded,
            mergePdfDocumentInfo(metadata, decoded.documentInfo))
          for (const warning of (decoded.warnings ?? []).slice(0, 3)) store.pushToast(warning, 'info')
          if ((decoded.warnings?.length ?? 0) > 3) store.pushToast(`${decoded.warnings!.length - 3} additional import warnings`, 'info')
          continue
        }
      }
      // Animated GIFs carry composited frames. Opening one offers the same
      // choice as the video picker: one frame, or every frame as a layer.
      if (!asLayer && format === 'gif') {
        const decoded = await decodeFile(file)
        const frameLayers = (decoded.documentLayers ?? []).filter(frame => !!frame.canvas)
        if (frameLayers.length > 1) {
          const { pickGifFrames } = await import('../formats/gif-frame-picker')
          const choice = await pickGifFrames(file.name, frameLayers.map(frame => ({
            name: frame.name,
            canvas: frame.canvas ?? null,
            delayMs: typeof frame.metadata?.delayMs === 'number' ? frame.metadata.delayMs : undefined,
          })), { loopCount: decoded.gifLoopCount })
          if (choice === null) continue
          if (choice.index === null) {
            addStructuredDocument(file.name, decoded, metadata)
            store.pushToast(
              `Imported ${frameLayers.length} GIF frames as separate layers — only the first is visible.`,
              'info',
            )
          } else {
            const chosen = frameLayers[choice.index]
            if (!chosen?.canvas) throw new Error('Selected GIF frame has no image')
            engine.addCanvasDocument(chosen.canvas, file.name + ' — ' + chosen.name, {
              sourceBitDepth: decoded.sourceBitDepth ?? 8,
              workingBitDepth: canvasProfile(chosen.canvas).bitDepth,
              resolutionPpi: decoded.resolutionPpi ?? metadataResolutionPpi(metadata),
              metadata,
            })
          }
        } else {
          engine.addCanvasDocument(decoded.canvas, file.name, {
            sourceBitDepth: decoded.sourceBitDepth ?? 8,
            workingBitDepth: canvasProfile(decoded.canvas).bitDepth,
            resolutionPpi: decoded.resolutionPpi ?? metadataResolutionPpi(metadata),
            metadata,
          })
        }
        for (const warning of (decoded.warnings ?? []).slice(0, 3)) store.pushToast(warning, 'info')
        continue
      }
      // Multi-page raster and scientific containers carry independent frames.
      // Represent these as independently selectable layers instead of silently discarding pages.
      if (!asLayer && ['tiff', 'pcx', 'fits', 'dicom', 'exr'].includes(format ?? '')) {
        const decoded = await decodeFile(file)
        if (decoded.documentLayers?.length) {
          const choice = await chooseImagePages(file.name, decoded.documentLayers.map(page => ({
            name: page.name, canvas: page.canvas,
          })))
          if (choice === null) continue
          if (choice === 'all') {
            addStructuredDocument(file.name, decoded, metadata)
          } else {
            const chosen = decoded.documentLayers[choice]
            if (!chosen?.canvas) throw new Error('Selected page has no image')
            engine.addCanvasDocument(chosen.canvas, file.name + ' — ' + chosen.name, {
              sourceBitDepth: decoded.sourceBitDepth ?? 8,
              workingBitDepth: format==='exr' && chosen.hdrPixels ? 32 : canvasProfile(chosen.canvas).bitDepth,
              hdrPixels:format==='exr' && chosen.hdrPixels ? new Float32Array(chosen.hdrPixels) : undefined,
              resolutionPpi: decoded.resolutionPpi ?? metadataResolutionPpi(metadata),
              metadata,
            })
          }
        } else {
          engine.addCanvasDocument(decoded.canvas, file.name, {
            sourceBitDepth: decoded.sourceBitDepth ?? 8,
            workingBitDepth: canvasProfile(decoded.canvas).bitDepth,
            resolutionPpi: decoded.resolutionPpi ?? metadataResolutionPpi(metadata),
            metadata,
          })
        }
        for (const warning of (decoded.warnings ?? []).slice(0, 3)) store.pushToast(warning, 'info')
        continue
      }
      const decoded = await decodeToCanvas(file, rawSettings ?? undefined)
      for (const warning of (decoded.warnings ?? [])) store.pushToast(`${file.name}: ${warning}`, 'info')
      if (asLayer && engine.activeDoc) {
        engine.addLayerFromCanvas(decoded.canvas, file.name.replace(/\.[^.]+$/, ''), { hdrPixels: engine.activeDoc?.workingBitDepth === 32 ? decoded.hdrPixels : undefined })
        if (decoded.sourceBitDepth > 8) {
          const targetDepth = engine.activeDoc?.workingBitDepth ?? 8
          store.pushToast(`${file.name}: ${decoded.sourceBitDepth}-bit source placed into the ${targetDepth}-bit document`, 'info')
        }
      } else {
        engine.addCanvasDocument(decoded.canvas, file.name, { sourceBitDepth: decoded.sourceBitDepth, workingBitDepth: decoded.workingBitDepth, resolutionPpi: decoded.resolutionPpi ?? metadataResolutionPpi(metadata), hdrPixels: decoded.hdrPixels, metadata })
      }
      if(isRaw){
        if(selectedBatch){
          batchTemplate=selectedBatch
          store.pushToast('Batch RAW development enabled for remaining selected RAW photos','info')
        }
        if(usingBatch)batchApplied++
      }
    } catch (err) {
      // Cancel is an expected part of choosing a video frame; keep existing
      // documents and the remainder of a multi-file import unaffected.
      if (err instanceof Error && err.name === 'AbortError') continue
      const why = err instanceof Error && err.message ? ` — ${err.message}` : ''
      store.pushToast(`Failed to open ${file.name}${why}`, 'error')
    }
  }
  if(batchApplied>0)store.pushToast(
    'Applied shared RAW development to '+batchApplied+' additional photo'+(batchApplied===1?'':'s'),
    'success',
  )
}

function layerFromParsed(parsed: ParsedDocumentLayer, width: number, height: number): Layer | null {
  const kind = parsed.kind
  const layer = newLayer(kind, parsed.name || 'Layer', width, height)
  if (parsed.metadata?.sourceFormat === 'pdf') layer.pdfSource = structuredClone(parsed.metadata)
  layer.visible = parsed.visible !== false
  layer.opacity = Math.max(0, Math.min(100, Math.round(Number(parsed.opacity ?? 100))))
  layer.blendMode = (parsed.blendMode || 'normal') as Layer['blendMode']

  if (kind === 'raster') {
    if (!parsed.canvas) return null
    layer.canvas = parsed.canvas
    if(parsed.hdrPixels?.length===parsed.canvas.width*parsed.canvas.height*4){
      layer.hdrPixels = new Float32Array(parsed.hdrPixels)
      layer.hdrColorSpace = 'linear-srgb'
    }
    layer.offsetX = Number(parsed.left) || 0
    layer.offsetY = Number(parsed.top) || 0
  } else if (kind === 'smart') {
    if (!parsed.source && !parsed.canvas) return null
    layer.source = parsed.source ?? parsed.canvas ?? null
    layer.transform = parsed.transform ?? {
      x: (Number(parsed.left) || 0) + (layer.source?.width ?? width) / 2,
      y: (Number(parsed.top) || 0) + (layer.source?.height ?? height) / 2,
      scale: 1, rotation: 0,
    }
  } else if (kind === 'text') {
    if (!parsed.text) return null
    layer.text = { ...DEFAULT_TEXT, ...parsed.text } as TextSpec
  } else if (kind === 'shape') {
    if (!parsed.shape) return null
    layer.shape = { ...DEFAULT_SHAPE, ...parsed.shape } as ShapeSpec
  }
  return layer
}

function addStructuredDocument(name: string, decoded: DecodedImage, metadata?: ImageMetadata): PsDocument {
  const width = Math.max(1, decoded.width), height = Math.max(1, decoded.height)
  const doc: PsDocument = {
    id: uid(), name, width, height,
    resolutionPpi: Math.max(1, Math.min(12000, Number(decoded.resolutionPpi ?? metadataResolutionPpi(metadata)) || 72)),
    workingBitDepth: decoded.format === 'exr' && decoded.sourceFloatPixels ? 32 : 8,
    sourceBitDepth: decoded.sourceBitDepth ?? 8,
    workingColorSpace: 'srgb',
    metadata: metadata ? structuredClone(metadata) : undefined,
    pdfSource: decoded.pdfSource,
    layers: [], activeLayerId: null,
    selection: null, channelView: 'rgb', channelTarget: 'composite', channelEditingTarget: null, savedChannels: [],
    guides: [],
    view: { zoom: 1, panX: 0, panY: 0 },
    history: { states: [], index: -1 },
    historyBrushSourceIndex: 0,
    dirty: false, previewFilter: null, previewAdjustment: null,
    _epoch: 1, _stroke: null, _strokeLayerId: null, _strokeErase: false, _strokeOpacity: 1, _strokeBlendMode: 'normal', _strokeBbox: null, _strokeBgColor: null, _strokeV: 0, _liveDrag: null,
  }
  for (const parsed of decoded.documentLayers ?? []) {
    const layer = layerFromParsed(parsed, width, height)
    if (layer) doc.layers.push(layer)
  }
  if (!doc.layers.length) return engine.addCanvasDocument(decoded.canvas, name, {
    sourceBitDepth: decoded.sourceBitDepth ?? 8,
    workingBitDepth: canvasProfile(decoded.canvas).bitDepth,
    resolutionPpi: decoded.resolutionPpi ?? metadataResolutionPpi(metadata),
    metadata,
    pdfSource: decoded.pdfSource,
  })
  doc.activeLayerId = doc.layers[doc.layers.length - 1].id
  engine.docs.push(doc)
  engine.setActiveDocument(doc.id)
  engine.pushHistory(`Open ${decoded.format.toUpperCase()}`, doc)
  engine.maybeCreateAutomaticHistorySnapshot('open', doc)
  engine.emit()
  return doc
}

/** build a document from decoded PSD layers */
function addPsdDocument(name: string, decoded: DecodedImage, metadata?: ImageMetadata): PsDocument {
  const { width, height } = decoded
  const doc: PsDocument = {
    id: uid(), name, width, height,
    resolutionPpi: Math.max(1, Math.min(12000, Number(decoded.resolutionPpi) || 72)),
    workingBitDepth: decoded.sourceBitDepth === 32 && decoded.psdLayers?.some(l => l.hdrPixels) ? 32 : canvasProfile(decoded.canvas).bitDepth,
    sourceBitDepth: decoded.sourceBitDepth ?? 8,
    psdImageResources: decoded.psdImageResources?.map(bytesToBase64),    psdGlobalLayerMaskData: decoded.psdGlobalLayerMaskData?.length ? bytesToBase64(decoded.psdGlobalLayerMaskData) : undefined,    psdGlobalAdditionalInfo: decoded.psdGlobalAdditionalInfo?.map(bytesToBase64),
          psdGlobalOpaqueTail: decoded.psdGlobalOpaqueTail?.length ? bytesToBase64(decoded.psdGlobalOpaqueTail) : undefined,
    psdColorModeData: decoded.psdColorModeData?.length ? bytesToBase64(decoded.psdColorModeData) : undefined,
    psdSourceColorMode: decoded.psdSourceColorMode,
    psdExtraMergedChannels: decoded.psdExtraMergedChannels?.map(bytesToBase64),
    psdEditablePathResourceIds: (decoded.psdPaths ?? []).map(p => p.psdPathResourceId),
    savedPaths: (decoded.psdPaths ?? []).map(p => ({ ...p, id: uid(), anchors: p.anchors.map(a => ({ ...a })) })),
    metadata: metadata ? structuredClone(metadata) : undefined,
    workingColorSpace: 'srgb',
    layers: [], activeLayerId: null,
    selection: null, channelView: 'rgb', channelTarget: 'composite', channelEditingTarget: null, savedChannels: [],
    guides: (decoded.psdGuides ?? []).map(g => ({ ...g, id: uid() })),
    view: { zoom: 1, panX: 0, panY: 0 },
    history: { states: [], index: -1 },
    historyBrushSourceIndex: 0,
    dirty: false, previewFilter: null, previewAdjustment: null,
    _epoch: 1, _stroke: null, _strokeLayerId: null, _strokeErase: false, _strokeOpacity: 1, _strokeBlendMode: 'normal', _strokeBbox: null, _strokeBgColor: null, _strokeV: 0, _liveDrag: null,
  }
  for (const psd of decoded.psdLayers ?? []) {
    const layer = newLayer('raster', psd.name || 'Layer', width, height)
    layer.canvas = psd.canvas
    if (psd.hdrPixels) {
      layer.hdrPixels = new Float32Array(psd.hdrPixels)
      layer.hdrColorSpace = 'linear-srgb'
    }
    layer.offsetX = psd.left
    layer.offsetY = psd.top
    layer.opacity = Math.round(psd.opacity)
    layer.blendMode = (psd.blendMode || 'normal') as Layer['blendMode']
    if (psd.rawBlendKey?.length === 4) layer.psdBlendKey = psd.rawBlendKey
    if (psd.groupPath?.length) layer.psdGroupPath = [...psd.groupPath]
    layer.visible = psd.visible
    layer.locked = psd.locked === true
    if (psd.transparencyProtected) layer.psdTransparencyProtected = true
    layer.clipped = !!psd.clipped
    if (psd.mask) { layer.mask = psd.mask; layer.maskEnabled = psd.maskEnabled !== false }
    if (psd.unsupportedRealMask) layer.psdUnsupportedRealMask = true
    if (psd.preservedMaskChannels) {
      const data = psd.preservedMaskChannels
      layer.psdPreservedMaskChannels = {
        metadata: bytesToBase64(data.metadata),
        real: bytesToBase64(data.real),
        user: data.user ? bytesToBase64(data.user) : undefined,
        sourceFormat: data.sourceFormat, depth: data.depth,
        docWidth: data.docWidth, docHeight: data.docHeight,
        left: data.left, top: data.top,
        width: data.width, height: data.height,
        maskFingerprint: psd.mask ? psdPixelFingerprint(psd.mask) : null,
        maskEnabled: psd.mask ? psd.maskEnabled !== false : false,
      }
    }
    if (psd.fx) layer.fx = structuredClone(psd.fx)
    if (psd.additionalInfo?.length) {
      layer.psdAdditionalInfo = psd.additionalInfo.map(bytesToBase64)
      const kind = psdNativeObjectKind(psd.additionalInfo)
      if (kind) layer.psdNativeOrigin = {
        kind,
        pixelFingerprint: psdPixelFingerprint(psd.canvas, psd.hdrPixels),
        maskFingerprint: psd.mask ? psdPixelFingerprint(psd.mask) : null,
        maskEnabled: psd.mask ? psd.maskEnabled !== false : false,
        left: psd.left, top: psd.top,
        width: psd.canvas.width, height: psd.canvas.height,
      }
      // Use Studio's existing non-destructive Smart Layer model for an
      // imported Photoshop Smart Object's *cached raster preview*. The real
      // embedded/linked Photoshop payload remains in its opaque PSD blocks.
      // Never convert high-bit or combined-mask previews here: that could
      // quantize precision or change an unrendered vector mask.
      if (kind === 'smart' && decoded.sourceBitDepth === 8 &&
          !psd.hdrPixels && !psd.unsupportedRealMask &&
          psd.canvas.width > 0 && psd.canvas.height > 0) {
        layer.kind = 'smart'
        layer.source = psd.canvas
        layer.canvas = null
        layer.transform = {
          x: psd.left + psd.canvas.width / 2,
          y: psd.top + psd.canvas.height / 2,
          scale: 1, rotation: 0,
        }
        layer.offsetX = 0
        layer.offsetY = 0
      }
    }
    if (psd.blendingRanges?.length) layer.psdBlendingRanges = bytesToBase64(psd.blendingRanges)
    if (psd.blendIf) layer.blendIf = structuredClone(psd.blendIf)
    doc.layers.push(layer as Layer)
  }
  if (!doc.layers.length) return engine.addCanvasDocument(decoded.canvas, name, {
    sourceBitDepth: decoded.sourceBitDepth ?? 8,
    workingBitDepth: decoded.sourceFloatPixels ? 32 : canvasProfile(decoded.canvas).bitDepth,
    hdrPixels: decoded.sourceFloatPixels,
    resolutionPpi: decoded.resolutionPpi,
    metadata,
  })
  if (decoded.psdSectionMarkers?.length) {
    doc.psdSectionMarkers = decoded.psdSectionMarkers.map(m => ({
      kind: m.kind, beforeLayerIndex: m.beforeLayerIndex, name: m.name, opacity: m.opacity,
      visible: m.visible, blendKey: m.blendKey,
      additionalInfo: m.additionalInfo.map(bytesToBase64),
      blendingRanges: bytesToBase64(m.blendingRanges),
    }))
    doc.psdSectionLayerOrder = doc.layers.map(l => l.id)
  }
  doc.activeLayerId = doc.layers[doc.layers.length - 1].id
  engine.docs.push(doc)
  engine.setActiveDocument(doc.id)
  engine.pushHistory('Open PSD', doc)
  engine.maybeCreateAutomaticHistorySnapshot('open', doc)
  engine.emit()
  return doc
}

export async function placeImageAsSmartLayer(file: File, frame?: FrameRef | null) {
  const store = useEditorStore.getState()
  try {
    const isRaw = publishedFormatKind(file.name) === 'raw'
    const rawMetadata=isRaw?await readImageMetadata(file).catch(()=>undefined):undefined
    const settings = isRaw ? await chooseRawDevelopSettings(file.name,undefined,rawMetadata,file) : undefined
    if (settings === null) return
    const decoded = await decodeToCanvas(file, settings)
    const doc = engine.activeDoc
    if (frame && doc?.id !== frame.docId) {
      store.pushToast('The target frame changed while the image was loading; image placement was cancelled', 'error')
      return
    }
    let placeOptions: Parameters<typeof engine.placeSmartLayer>[2] | undefined
    if (frame && doc) {
      const g = frame.geometry
      const mask = createCanvas(doc.width, doc.height)
      const mctx = ctx2d(mask)
      mctx.fillStyle = '#fff'
      mctx.beginPath()
      if (g.shape === 'ellipse') mctx.ellipse(g.x + g.width / 2, g.y + g.height / 2, g.width / 2, g.height / 2, 0, 0, Math.PI * 2)
      else if (g.shape === 'rounded-rect' && g.radius) mctx.roundRect(g.x, g.y, g.width, g.height, Math.min(g.radius, g.width / 2, g.height / 2))
      else mctx.rect(g.x, g.y, g.width, g.height)
      mctx.fill()
      const scale = Math.max(g.width / decoded.canvas.width, g.height / decoded.canvas.height)
      placeOptions = { transform: { x: g.x + g.width / 2, y: g.y + g.height / 2, scale, rotation: 0 }, mask, frame: { layerId: frame.layerId, geometry: g } }
    }
    const layer = engine.placeSmartLayer(decoded.canvas, file.name.replace(/\.[^.]+$/, ''), placeOptions)
    if (!layer) {
      store.pushToast('Open a document before placing a Smart Object', 'error')
      return
    }
    if (isRaw && settings?.smartObject) {
      const source = await embeddedRawSource(file, settings)
      if (source) engine.setLayerProps(layer.id, {rawSmart:source}, {label:'Embed original camera RAW'})
      else store.pushToast('RAW exceeds 64 MiB: Smart Object holds developed pixels only; original RAW not embedded', 'info')
    }
    if (decoded.sourceBitDepth > 8) {
      store.pushToast(`${file.name}: ${decoded.sourceBitDepth}-bit source placed as a ${decoded.workingBitDepth}-bit Smart Object`, 'info')
    }
    for(const warning of decoded.warnings ?? [])store.pushToast(`${file.name}: ${warning}`, 'info')
    store.pushToast(`Placed ${file.name} as Smart Object`, 'success')
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') return
    store.pushToast(`Failed to place ${file.name}: ${err instanceof Error ? err.message : String(err)}`, 'error')
  }
}

/** Re-run LibRaw on the embedded original; existing Smart Filters and transforms remain. */
export async function redevelopActiveRawSmartLayer(): Promise<void> {
  const store=useEditorStore.getState()
  const layer=engine.activeLayer
  const source=layer?.rawSmart
  if(!layer || layer.kind!=='smart' || !source) {
    store.pushToast('Select a RAW Smart Object to redevelop', 'info')
    return
  }
  try {
    const file=new File([base64ToBytes(source.dataBase64) as BlobPart],source.fileName,{type:source.mimeType})
    const rawMetadata=await readImageMetadata(file).catch(()=>undefined)
    const settings=await chooseRawDevelopSettings(source.fileName,source.settings,rawMetadata,file)
    if(!settings)return
    const developed=await decodeToCanvas(file,settings)
    engine.setLayerProps(layer.id,{
      source:developed.canvas,
      rawSmart:{...source,settings:structuredClone(settings)},
    },{label:'Redevelop RAW Smart Object'})
    for(const warning of developed.warnings ?? [])store.pushToast(`${source.fileName}: ${warning}`,'info')
    store.pushToast('RAW Smart Object redeveloped; source bytes and Smart Filters retained','success')
  }catch(err){
    store.pushToast(`Could not redevelop RAW: ${err instanceof Error?err.message:String(err)}`,'error')
  }
}

// ---------- project format ----------
interface SerializedFloatCanvas {
  width: number
  height: number
  colorSpace: 'srgb' | 'display-p3'
  data: string
}

interface SerializedHdrCanvas {
  width: number
  height: number
  colorSpace: 'linear-srgb'
  data: string
}

export interface SerializedLayer {
  props: Record<string, any>
  canvas?: string
  canvas16?: SerializedFloatCanvas
  hdr32?: SerializedHdrCanvas
  mask?: string
  source?: string
  source16?: SerializedFloatCanvas
}

interface SerializedHistoryState {
  label: string
  time: number
  width: number
  height: number
  resolutionPpi?: number
  activeLayerId: string | null
  channelView: string
  channelTarget?: string
  channelEditingTarget?: string | null
  layers: SerializedLayer[]
  selection?: { bounds: any; mask: string } | null
  savedChannels?: { id: string; name: string; mask: string }[]
  savedPaths?: import('../types').SavedPath[]
  artboards?: import('../artboards').Artboard[]
  activeArtboardId?: string | null
  showArtboardOutlines?: boolean
  linkedDesignStyles?: import('../linked-design-styles').LinkedDesignStyle[]
}

interface SerializedHistorySnapshot {
  id: string
  name: string
  note?: string
  time: number
  thumbnail?: string
  state: SerializedHistoryState
}

export interface SerializedProject {
  format: 'z-photo-project'
  version: 1 | 2 | 3 | 4 | 5
  doc: {
    name: string
    width: number
    height: number
    channelView?: string
    channelTarget?: string
    channelEditingTarget?: string | null
    guides?: any[]
    view?: { zoom: number; panX: number; panY: number }
    frames?: any[]
    activeLayerId?: string | null
    historyBrushSourceIndex?: number
    workingBitDepth?: 8 | 16 | 32
    sourceBitDepth?: number
    workingColorSpace?: 'srgb' | 'display-p3'
    proof?: import('../types').ProofSettings
    resolutionPpi?: number
    psdImageResources?: string[]
    psdEditablePathResourceIds?: number[]
    psdGlobalLayerMaskData?: string
    psdGlobalAdditionalInfo?: string[]
    psdGlobalOpaqueTail?: string
    psdColorModeData?: string
    psdSourceColorMode?: number
    psdExtraMergedChannels?: string[]
    psdSectionMarkers?: PsDocument['psdSectionMarkers']
    psdSectionLayerOrder?: string[]
    metadata?: ImageMetadata
    colorSamplers?: { id: string; x: number; y: number }[]
    measurements?: import('../types').SavedMeasurement[]
    savedPaths?: import('../types').SavedPath[]
    layerComps?: import('../types').LayerComp[]
    webRegions?: import('../web-assets').WebRegion[]
    countMarkers?: import('../count-markers').CountMarker[]
    artboards?: import('../artboards').Artboard[]
    activeArtboardId?: string | null
    showArtboardOutlines?: boolean
    linkedDesignStyles?: import('../linked-design-styles').LinkedDesignStyle[]
    activeLayerCompId?: string | null
    historyBrushSnapshotId?: string | null
    historySnapshotAutoPolicy?: 'inherit' | 'always' | 'never'
  }
  layers: SerializedLayer[]
  selection?: { bounds: any; mask: string } | null
  savedChannels?: { id: string; name: string; mask: string }[]
  historySnapshots?: SerializedHistorySnapshot[]
}

const projectHandles = new Map<string, any>()

function bytesToBase64(bytes: Uint8Array): string {
  let out = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    out += String.fromCharCode(...bytes.subarray(i, Math.min(bytes.length, i + chunk)))
  }
  return btoa(out)
}

function base64ToBytes(text: string): Uint8Array {
  const raw = atob(text)
  const out = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

function serializeFloatCanvas(c: HTMLCanvasElement | null): SerializedFloatCanvas | undefined {
  if (!c || canvasProfile(c).bitDepth !== 16) return undefined
  const image = getFloat16ImageData(c)
  if (!image?.data?.buffer) return undefined
  const data = image.data
  const bytes = new Uint8Array(data.buffer, data.byteOffset ?? 0, data.byteLength)
  return {
    width: c.width,
    height: c.height,
    colorSpace: canvasProfile(c).colorSpace,
    data: bytesToBase64(bytes),
  }
}

function serializeHdrPixels(l: Layer): SerializedHdrCanvas | undefined {
  if (!l.hdrPixels || !l.canvas) return undefined
  const bytes = new Uint8Array(l.hdrPixels.buffer, l.hdrPixels.byteOffset, l.hdrPixels.byteLength)
  return {
    width: l.canvas.width,
    height: l.canvas.height,
    colorSpace: 'linear-srgb',
    data: bytesToBase64(bytes),
  }
}

function serializeLayer(l: Layer, toDataURL: (c: HTMLCanvasElement) => string): SerializedLayer {
  return {
    props: {
      id: l.id, name: l.name, kind: l.kind, visible: l.visible, opacity: l.opacity,
      pdfSource: l.pdfSource ? structuredClone(l.pdfSource) : undefined,
      blendMode: l.blendMode, locked: l.locked, clipped: l.clipped, maskEnabled: l.maskEnabled,
      transform: l.transform, smartFilters: l.smartFilters,
      adjustment: l.adjustment, text: l.text, shape: l.shape, frame: l.frame ? structuredClone(l.frame) : undefined, blendIf: l.blendIf, fx: l.fx,
      linkedDesignStyles: normalizeLayerStyleReferences(l.linkedDesignStyles),
      vectorMask: cloneVectorMask(l.vectorMask),
      psdAdditionalInfo: Array.isArray(l.psdAdditionalInfo) ? [...l.psdAdditionalInfo] : undefined,
      psdBlendingRanges: l.psdBlendingRanges,
      psdBlendKey: l.psdBlendKey,
      psdTransparencyProtected: l.psdTransparencyProtected,
      psdUnsupportedRealMask: l.psdUnsupportedRealMask,
      psdPreservedMaskChannels: l.psdPreservedMaskChannels
        ? structuredClone(l.psdPreservedMaskChannels) : undefined,
      psdNativeOrigin: l.psdNativeOrigin ? structuredClone(l.psdNativeOrigin) : undefined,
      psdGroupPath: l.psdGroupPath ? [...l.psdGroupPath] : undefined,
      offsetX: l.offsetX ?? 0, offsetY: l.offsetY ?? 0, origin: l.origin ?? null,
      rawSmart: l.kind === 'smart' && l.rawSmart ? structuredClone(l.rawSmart) : undefined,
    },
    canvas: l.canvas ? toDataURL(l.canvas) : undefined,
    canvas16: serializeFloatCanvas(l.canvas),
    hdr32: serializeHdrPixels(l),
    mask: l.mask ? toDataURL(l.mask) : undefined,
    source: l.source ? toDataURL(l.source) : undefined,
    source16: serializeFloatCanvas(l.source),
  }
}

function serializeHistoryState(st: HistoryState, toDataURL: (c: HTMLCanvasElement) => string): SerializedHistoryState {
  return {
    label: st.label,
    time: st.time,
    width: st.width,
    height: st.height,
    resolutionPpi: st.resolutionPpi,
    activeLayerId: st.activeLayerId,
    channelView: st.channelView,
    channelTarget: st.channelTarget ?? 'composite',
    channelEditingTarget: st.channelEditingTarget ?? null,
    layers: st.layers.map(l => serializeLayer(l, toDataURL)),
    selection: st.selection ? { bounds: { ...st.selection.bounds }, mask: toDataURL(st.selection.mask) } : null,
    savedChannels: st.savedChannels.map(ch => ({ id: ch.id, name: ch.name, mask: toDataURL(ch.mask) })),
    savedPaths: (st.savedPaths ?? []).map(p => ({ ...p, anchors: p.anchors.map(a => ({ ...a })) })),
    artboards: normalizeArtboards(st.artboards, st.width, st.height),
    activeArtboardId: st.activeArtboardId ?? null,
    showArtboardOutlines: st.showArtboardOutlines !== false,
    linkedDesignStyles: normalizeLinkedDesignStyles(st.linkedDesignStyles),
  }
}

export function serializeProject(doc: PsDocument): SerializedProject {
  const toDataURL = (c: HTMLCanvasElement) => c.toDataURL('image/png')
  const layers: SerializedLayer[] = doc.layers.map(l => serializeLayer(l, toDataURL))
  return {
    format: 'z-photo-project', version: 5,
    doc: {
      name: doc.name, width: doc.width, height: doc.height,
      channelView: doc.channelView, guides: doc.guides ?? [], view: { ...doc.view },
      frames: doc.frames ? structuredClone(doc.frames) : undefined, activeLayerId: doc.activeLayerId,
      historyBrushSourceIndex: doc.historyBrushSourceIndex ?? 0,
      workingBitDepth: doc.workingBitDepth ?? 8,
      sourceBitDepth: doc.sourceBitDepth ?? doc.workingBitDepth ?? 8,
      workingColorSpace: doc.workingColorSpace ?? 'srgb',
      proof: doc.proof ? structuredClone(doc.proof) : undefined,
      resolutionPpi: doc.resolutionPpi ?? 72,
      psdImageResources: doc.psdImageResources ? [...doc.psdImageResources] : undefined,
      psdEditablePathResourceIds: doc.psdEditablePathResourceIds ? [...doc.psdEditablePathResourceIds] : undefined,
      psdGlobalLayerMaskData: doc.psdGlobalLayerMaskData,
      psdGlobalAdditionalInfo: doc.psdGlobalAdditionalInfo ? [...doc.psdGlobalAdditionalInfo] : undefined,
      psdGlobalOpaqueTail: doc.psdGlobalOpaqueTail,
      psdColorModeData: doc.psdColorModeData,
      psdSourceColorMode: doc.psdSourceColorMode,
      psdExtraMergedChannels: doc.psdExtraMergedChannels ? [...doc.psdExtraMergedChannels] : undefined,
      psdSectionMarkers: doc.psdSectionMarkers ? structuredClone(doc.psdSectionMarkers) : undefined,
      psdSectionLayerOrder: doc.psdSectionLayerOrder ? [...doc.psdSectionLayerOrder] : undefined,
      metadata: doc.metadata ? structuredClone(doc.metadata) : undefined,
      colorSamplers: doc.colorSamplers?.map(s => ({ ...s })) ?? [],
      measurements: (doc.measurements ?? []).map(m => ({
        ...m,
        segments: m.segments.map(s => ({ a: { ...s.a }, b: { ...s.b } })),
      })),
      savedPaths: (doc.savedPaths ?? []).map(p => ({ ...p, anchors: p.anchors.map(a => ({ ...a })) })),
      layerComps: (doc.layerComps ?? []).map(comp => structuredClone(comp)),
      webRegions: normalizeWebRegions(doc.webRegions, doc.width, doc.height),
      countMarkers: normalizeCountMarkers(doc.countMarkers, doc.width, doc.height),
      artboards: normalizeArtboards(doc.artboards, doc.width, doc.height),
      activeArtboardId: doc.artboards?.some(a => a.id === doc.activeArtboardId) ? doc.activeArtboardId : null,
      showArtboardOutlines: doc.showArtboardOutlines !== false,
      linkedDesignStyles: normalizeLinkedDesignStyles(doc.linkedDesignStyles),
      activeLayerCompId: doc.activeLayerCompId ?? null,
      historyBrushSnapshotId: doc.historyBrushSnapshotId ?? null,
      historySnapshotAutoPolicy: doc.historySnapshotAutoPolicy ?? 'inherit',
    },
    layers,
    selection: doc.selection ? { bounds: { ...doc.selection.bounds }, mask: toDataURL(doc.selection.mask) } : null,
    savedChannels: doc.savedChannels.map(ch => ({ id: ch.id, name: ch.name, mask: toDataURL(ch.mask) })),
    historySnapshots: (doc.historySnapshots ?? []).map(s => ({
      id: s.id,
      name: s.name,
      note: typeof s.note === 'string' && s.note ? s.note : undefined,
      time: s.time,
      thumbnail: typeof s.thumbnail === 'string' ? s.thumbnail : undefined,
      state: serializeHistoryState(s.state, toDataURL),
    })),
  }
}

function projectFileName(doc: PsDocument) {
  const base = doc.name.replace(/\.zproj\.json$/i, '').replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]+/g, '-').trim() || 'Untitled'
  return `${base}.zproj.json`
}

/** Save to the same File System Access handle when available. `saveAs` forces a picker.
 *  Browsers without the API keep the download fallback. */
export async function saveProject(opts: { saveAs?: boolean } = {}) {
  const store = useEditorStore.getState()
  const doc = engine.activeDoc
  if (!doc) return
  const json = JSON.stringify(serializeProject(doc))
  const blob = new Blob([json], { type: 'application/json' })
  const picker = (window as any).showSaveFilePicker as undefined | ((options: any) => Promise<any>)
  try {
    if (picker) {
      let handle = opts.saveAs ? null : projectHandles.get(doc.id)
      if (!handle) {
        handle = await picker({
          suggestedName: projectFileName(doc),
          types: [{ description: "Chay's Photo Studio Project", accept: { 'application/json': ['.zproj.json'] } }],
        })
      }
      const writable = await handle.createWritable()
      await writable.write(blob)
      await writable.close()
      projectHandles.set(doc.id, handle)
    } else {
      downloadBlob(blob, projectFileName(doc))
    }
    doc.dirty = false
    engine.emit()
    window.dispatchEvent(new CustomEvent('chays:project-saved', { detail: doc.id }))
    store.pushToast(opts.saveAs ? 'Project saved as new file' : 'Project saved', 'success')
  } catch (err: any) {
    if (err?.name === 'AbortError') return
    store.pushToast(`Project save failed${err?.message ? ` — ${err.message}` : ''}`, 'error')
  }
}

async function dataURLToCanvas(url: string, hi?: SerializedFloatCanvas): Promise<HTMLCanvasElement> {
  const img = new Image()
  img.src = url
  await img.decode()
  const profile = hi ? { bitDepth: 16 as const, colorSpace: hi.colorSpace } : { bitDepth: 8 as const, colorSpace: 'srgb' as const }
  const c = createCanvas(img.naturalWidth, img.naturalHeight, profile)
  ctx2d(c).drawImage(img, 0, 0)
  if (hi && hi.width === c.width && hi.height === c.height) {
    const Float16 = (globalThis as any).Float16Array
    if (typeof Float16 === 'function') {
      try {
        const bytes = base64ToBytes(hi.data)
        const aligned = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer
        putFloat16Pixels(c, new Float16(aligned), hi.colorSpace)
      } catch { /* keep PNG compatibility preview */ }
    }
  }
  return c
}

async function deserializeHistoryLayer(sl: SerializedLayer, width: number, height: number): Promise<Layer> {
  const layer = newLayer(sl.props.kind ?? 'raster', sl.props.name ?? 'Layer', width, height)
  layer.id = typeof sl.props.id === 'string' && sl.props.id ? sl.props.id : uid()
  Object.assign(layer, {
    name: sl.props.name, kind: sl.props.kind, visible: sl.props.visible ?? true,
    opacity: sl.props.opacity ?? 100, blendMode: sl.props.blendMode ?? 'normal',
    locked: !!sl.props.locked, clipped: !!sl.props.clipped,
    maskEnabled: sl.props.maskEnabled ?? true,
    transform: sl.props.transform ?? null,
    smartFilters: sl.props.smartFilters ?? [],
    adjustment: sl.props.adjustment ?? null,
    text: sl.props.text ?? null, shape: sl.props.shape ? { sides: 5, starInset: 45, ...sl.props.shape } : null,
    frame: sl.props.frame && ['rect', 'ellipse', 'rounded-rect'].includes(sl.props.frame.shape) && [sl.props.frame.x, sl.props.frame.y, sl.props.frame.width, sl.props.frame.height].every(Number.isFinite) && sl.props.frame.width > 0 && sl.props.frame.height > 0 ? structuredClone(sl.props.frame) as Layer['frame'] : null,
    linkedDesignStyles: normalizeLayerStyleReferences(sl.props.linkedDesignStyles),
    pdfSource: sl.props.pdfSource?.sourceFormat === 'pdf' &&
      typeof sl.props.pdfSource?.pageNumber === 'number' &&
      Number.isSafeInteger(sl.props.pdfSource.pageNumber) && sl.props.pdfSource.pageNumber > 0 &&
      JSON.stringify(sl.props.pdfSource).length < 8192
      ? structuredClone(sl.props.pdfSource) : undefined,
    blendIf: sl.props.blendIf ?? null,
    fx: sl.props.fx ?? null,
    vectorMask: normalizeVectorMask(sl.props.vectorMask),
    psdAdditionalInfo: Array.isArray(sl.props.psdAdditionalInfo) ? sl.props.psdAdditionalInfo.filter((v: unknown) => typeof v === 'string') : undefined,
    psdBlendingRanges: typeof sl.props.psdBlendingRanges === 'string' ? sl.props.psdBlendingRanges : undefined,
    psdBlendKey: typeof sl.props.psdBlendKey === 'string' && sl.props.psdBlendKey.length === 4 ? sl.props.psdBlendKey : undefined,
    psdTransparencyProtected: sl.props.psdTransparencyProtected === true,
    psdUnsupportedRealMask: sl.props.psdUnsupportedRealMask === true,
    psdPreservedMaskChannels: (() => {
      const m = sl.props.psdPreservedMaskChannels
      if (!m || typeof m.metadata !== 'string' || typeof m.real !== 'string' ||
          (m.user !== undefined && typeof m.user !== 'string') ||
          !['psd', 'psb'].includes(m.sourceFormat) || ![8, 16, 32].includes(m.depth) ||
          ![m.docWidth, m.docHeight, m.left, m.top, m.width, m.height].every(Number.isSafeInteger) ||
          !Number.isSafeInteger(m.docWidth) || m.docWidth <= 0 || m.docHeight <= 0 ||
          m.width < 0 || m.height < 0 ||
          typeof m.maskEnabled !== 'boolean' ||
          (m.maskFingerprint !== null && typeof m.maskFingerprint !== 'string') ||
          m.metadata.length > 1024 * 1024 ||
          m.real.length > 512 * 1024 * 1024 ||
          (m.user?.length ?? 0) > 512 * 1024 * 1024) return undefined
      return structuredClone(m) as Layer['psdPreservedMaskChannels']
    })(),
    psdGroupPath: Array.isArray(sl.props.psdGroupPath) && sl.props.psdGroupPath.every((name: unknown) => typeof name === 'string')
      ? sl.props.psdGroupPath.slice(0, 64) : undefined,
    psdNativeOrigin: ['text', 'smart', 'vector'].includes(sl.props.psdNativeOrigin?.kind) &&
      typeof sl.props.psdNativeOrigin?.pixelFingerprint === 'string' &&
      (sl.props.psdNativeOrigin.maskFingerprint === null || typeof sl.props.psdNativeOrigin.maskFingerprint === 'string') &&
      typeof sl.props.psdNativeOrigin.maskEnabled === 'boolean' &&
      Number.isFinite(sl.props.psdNativeOrigin?.left) && Number.isFinite(sl.props.psdNativeOrigin?.top) &&
      Number.isFinite(sl.props.psdNativeOrigin?.width) && Number.isFinite(sl.props.psdNativeOrigin?.height)
      ? structuredClone(sl.props.psdNativeOrigin) : undefined,
    offsetX: sl.props.offsetX ?? 0, offsetY: sl.props.offsetY ?? 0,
    origin: sl.props.origin ?? null,
    rawSmart: sl.props.kind === 'smart' && typeof sl.props.rawSmart?.dataBase64 === 'string' &&
      sl.props.rawSmart.dataBase64.length <= MAX_EMBEDDED_RAW_BYTES * 4 / 3 + 8
      ? { ...sl.props.rawSmart, settings: structuredClone(sl.props.rawSmart.settings) } : null,
  })
  if (sl.canvas) layer.canvas = await dataURLToCanvas(sl.canvas, sl.canvas16)
  if (sl.hdr32?.data && sl.hdr32.width > 0 && sl.hdr32.height > 0) {
    try {
      const bytes = base64ToBytes(sl.hdr32.data)
      const copy = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer
      const hdr = new Float32Array(copy)
      if (hdr.length === sl.hdr32.width * sl.hdr32.height * 4) {
        layer.hdrPixels = new Float32Array(hdr)
        layer.hdrColorSpace = 'linear-srgb'
        layer.canvas = hdrFloat32ToPreviewCanvas(layer.hdrPixels, sl.hdr32.width, sl.hdr32.height, 'srgb')
      }
    } catch { /* keep PNG/float16 compatibility canvas */ }
  }
  if (sl.mask) layer.mask = await dataURLToCanvas(sl.mask)
  if (sl.source) layer.source = await dataURLToCanvas(sl.source, sl.source16)
  if (layer.kind === 'raster' && !layer.canvas) layer.canvas = createCanvas(width, height)
  layer._v = 1
  layer._mv = 1
  return layer
}

async function deserializeHistoryState(st: SerializedHistoryState): Promise<HistoryState> {
  const width = Math.max(1, Math.round(Number(st.width) || 1))
  const height = Math.max(1, Math.round(Number(st.height) || 1))
  const selection = st.selection?.mask
    ? {
        bounds: st.selection.bounds,
        mask: await dataURLToCanvas(st.selection.mask),
        _v: 1, _pathsV: -1, _paths: null,
      }
    : null
  const savedChannels: HistoryState['savedChannels'] = []
  for (const ch of st.savedChannels ?? []) {
    if (!ch?.mask) continue
    savedChannels.push({ id: ch.id || uid(), name: ch.name || 'Channel', mask: await dataURLToCanvas(ch.mask), _v: 1 })
  }
  const layers: Layer[] = []
  for (const sl of st.layers ?? []) layers.push(await deserializeHistoryLayer(sl, width, height))
  return {
    label: st.label || 'Snapshot',
    time: Number.isFinite(st.time) ? st.time : Date.now(),
    layers,
    activeLayerId: st.activeLayerId ?? null,
    selection,
    width,
    height,
    resolutionPpi: Number.isFinite(st.resolutionPpi) ? Math.max(1, Number(st.resolutionPpi)) : 72,
    channelView: (st.channelView ?? 'rgb') as HistoryState['channelView'],
    channelTarget: (st.channelTarget ?? 'composite') as HistoryState['channelTarget'],
    channelEditingTarget: (st.channelEditingTarget ?? null) as HistoryState['channelEditingTarget'],
    savedChannels,
    savedPaths: Array.isArray(st.savedPaths)
      ? st.savedPaths.map(p => ({ ...p, anchors: p.anchors.map(a => ({ ...a })) }))
      : [],
    artboards: normalizeArtboards(st.artboards, width, height),
    activeArtboardId: typeof st.activeArtboardId === 'string' &&
      normalizeArtboards(st.artboards, width, height).some(a => a.id === st.activeArtboardId)
      ? st.activeArtboardId : null,
    showArtboardOutlines: st.showArtboardOutlines !== false,
    linkedDesignStyles: normalizeLinkedDesignStyles(st.linkedDesignStyles),
  }
}

export async function openSerializedProject(project: SerializedProject, label = 'Open Project'): Promise<PsDocument> {
  if (project.format !== 'z-photo-project') throw new Error('Unsupported project format')
  const { name, width, height, channelView } = project.doc
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) throw new Error('Invalid project dimensions')
  const caps = canvasPixelCapabilities()
  const requestedDepth = project.doc.workingBitDepth === 32 ? 32 : project.doc.workingBitDepth === 16 ? 16 : 8
  const physicalDepth: 8 | 16 = requestedDepth !== 8 && caps.float16Context && caps.float16ImageData ? 16 : 8
  setCanvasWorkingProfile({
    bitDepth: physicalDepth,
    colorSpace: requestedDepth === 32 ? 'srgb' : (project.doc.workingColorSpace === 'display-p3' && caps.displayP3 ? 'display-p3' : 'srgb'),
  })
  const doc: PsDocument = {
    id: uid(), name, width, height,
    workingBitDepth: requestedDepth === 32 ? 32 : physicalDepth,
    sourceBitDepth: Number.isFinite(project.doc.sourceBitDepth)
      ? Number(project.doc.sourceBitDepth)
      : (project.doc.workingBitDepth === 32 ? 32 : project.doc.workingBitDepth === 16 ? 16 : 8),
    psdColorModeData: typeof project.doc.psdColorModeData === 'string' ? project.doc.psdColorModeData : undefined,
    psdSourceColorMode: Number.isSafeInteger(project.doc.psdSourceColorMode) ? project.doc.psdSourceColorMode : undefined,
    psdExtraMergedChannels: Array.isArray(project.doc.psdExtraMergedChannels)
      ? project.doc.psdExtraMergedChannels.filter((v: unknown) => typeof v === 'string')
      : undefined,
    psdGlobalLayerMaskData: typeof project.doc.psdGlobalLayerMaskData === 'string' ? project.doc.psdGlobalLayerMaskData : undefined,
    psdGlobalAdditionalInfo: Array.isArray(project.doc.psdGlobalAdditionalInfo)
      ? project.doc.psdGlobalAdditionalInfo.filter((v: unknown) => typeof v === 'string') : undefined,
    psdGlobalOpaqueTail: typeof project.doc.psdGlobalOpaqueTail === 'string' ? project.doc.psdGlobalOpaqueTail : undefined,
    psdImageResources: Array.isArray(project.doc.psdImageResources)
      ? project.doc.psdImageResources.filter((v: unknown) => typeof v === 'string')
      : undefined,
    psdEditablePathResourceIds: Array.isArray(project.doc.psdEditablePathResourceIds)
      ? project.doc.psdEditablePathResourceIds.filter((id: unknown) =>
          Number.isInteger(id) && Number(id) >= 2000 && Number(id) <= 2997)
      : undefined,
    psdSectionMarkers: Array.isArray(project.doc.psdSectionMarkers)
      ? project.doc.psdSectionMarkers.filter(m => m && Number.isSafeInteger(m.beforeLayerIndex) && m.beforeLayerIndex >= 0 &&
          typeof m.name === 'string' && Array.isArray(m.additionalInfo) && m.additionalInfo.every(x => typeof x === 'string')).map(m => structuredClone(m))
      : undefined,
    psdSectionLayerOrder: Array.isArray(project.doc.psdSectionLayerOrder)
      ? project.doc.psdSectionLayerOrder.filter((id: unknown) => typeof id === 'string')
      : undefined,
    metadata: project.doc.metadata && typeof project.doc.metadata === 'object'
      ? structuredClone(project.doc.metadata)
      : undefined,
    workingColorSpace: requestedDepth === 32 ? 'srgb' : (project.doc.workingColorSpace === 'display-p3' && canvasPixelCapabilities().displayP3 ? 'display-p3' : 'srgb'),
    proof: project.doc.proof && typeof project.doc.proof === 'object' ? structuredClone(project.doc.proof) : undefined,
    resolutionPpi: Math.max(1, Math.min(12000, Number(project.doc.resolutionPpi) || 72)),
    layers: [], activeLayerId: null, selection: null,
    channelView: (channelView ?? 'rgb') as PsDocument['channelView'],
    channelTarget: (project.doc.channelTarget ?? 'composite') as PsDocument['channelTarget'],
    channelEditingTarget: (project.doc.channelEditingTarget ?? null) as PsDocument['channelEditingTarget'],
    savedChannels: [],
    guides: Array.isArray(project.doc.guides) ? project.doc.guides : [],
    view: project.doc.view && Number.isFinite(project.doc.view.zoom)
      ? { ...project.doc.view }
      : { zoom: 1, panX: 0, panY: 0 },
    history: { states: [], index: -1 },
    historyBrushSourceIndex: Number.isFinite(project.doc.historyBrushSourceIndex) ? Math.max(0, Math.round(project.doc.historyBrushSourceIndex!)) : 0,
    historySnapshots: [],
    historySnapshotAutoPolicy:
      project.doc.historySnapshotAutoPolicy === 'always' || project.doc.historySnapshotAutoPolicy === 'never'
        ? project.doc.historySnapshotAutoPolicy
        : 'inherit',
    historyBrushSnapshotId: typeof project.doc.historyBrushSnapshotId === 'string' ? project.doc.historyBrushSnapshotId : null,
    layerComps: Array.isArray(project.doc.layerComps)
      ? project.doc.layerComps
          .filter(c => c && typeof c.id === 'string' && typeof c.name === 'string' && c.layers && typeof c.layers === 'object')
          .map(c => structuredClone(c))
      : [],
    activeLayerCompId: typeof project.doc.activeLayerCompId === 'string' ? project.doc.activeLayerCompId : null,
    webRegions: normalizeWebRegions(project.doc.webRegions, width, height),
    countMarkers: normalizeCountMarkers(project.doc.countMarkers, width, height),
    artboards: normalizeArtboards(project.doc.artboards, width, height),
    activeArtboardId: normalizeArtboards(project.doc.artboards, width, height).some(a => a.id === project.doc.activeArtboardId)
      ? project.doc.activeArtboardId : null,
    showArtboardOutlines: project.doc.showArtboardOutlines !== false,
    linkedDesignStyles: normalizeLinkedDesignStyles(project.doc.linkedDesignStyles),
    colorSamplers: Array.isArray(project.doc.colorSamplers)
      ? project.doc.colorSamplers
          .filter(s => s && Number.isFinite(s.x) && Number.isFinite(s.y))
          .slice(0, 10)
          .map(s => ({ id: typeof s.id === 'string' ? s.id : uid(), x: Number(s.x), y: Number(s.y) }))
      : [],
    measurements: Array.isArray(project.doc.measurements)
      ? project.doc.measurements
          .filter(m => m && Array.isArray(m.segments))
          .map(m => {
            const unit: import('../types').SavedMeasurement['unit'] =
              m.unit === 'mm' || m.unit === 'cm' || m.unit === 'in' ? m.unit : 'px'
            const segments = m.segments
              .filter((s: any) => s?.a && s?.b && Number.isFinite(s.a.x) && Number.isFinite(s.a.y) && Number.isFinite(s.b.x) && Number.isFinite(s.b.y))
              .map((s: any) => ({
                a: { x: Number(s.a.x), y: Number(s.a.y) },
                b: { x: Number(s.b.x), y: Number(s.b.y) },
              }))
            return {
              id: typeof m.id === 'string' && m.id ? m.id : uid(),
              name: typeof m.name === 'string' && m.name ? m.name : 'Measurement',
              segments,
              unit,
              pixelsPerUnit: Math.max(.001, Number(m.pixelsPerUnit) || 1),
              totalLengthPx: segments.reduce((sum: number, s: any) => sum + Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y), 0),
              createdAt: Number.isFinite(m.createdAt) ? Number(m.createdAt) : Date.now(),
            }
          })
          .filter(m => m.segments.length > 0)
      : [],
    savedPaths: Array.isArray(project.doc.savedPaths)
      ? project.doc.savedPaths
          .filter(p => p && Array.isArray(p.anchors))
          .map(p => ({
            id: typeof p.id === 'string' && p.id ? p.id : uid(),
            name: typeof p.name === 'string' && p.name ? p.name : 'Path',
            closed: !!p.closed,
            visible: p.visible !== false,
            anchors: p.anchors
              .filter(a => a && Number.isFinite(a.x) && Number.isFinite(a.y))
              .map(a => ({
                x: Number(a.x), y: Number(a.y),
                inX: Number(a.inX) || 0, inY: Number(a.inY) || 0,
                outX: Number(a.outX) || 0, outY: Number(a.outY) || 0,
                pair: a.pair !== false,
              })),
          }))
      : [],
    dirty: false, previewFilter: null, previewAdjustment: null,
    frames: Array.isArray(project.doc.frames) ? structuredClone(project.doc.frames) : undefined,
    _epoch: 1, _stroke: null, _strokeLayerId: null, _strokeErase: false, _strokeOpacity: 1, _strokeBlendMode: 'normal', _strokeBbox: null, _strokeBgColor: null, _strokeV: 0, _liveDrag: null,
  }
  const layerIds = new Set<string>()
  for (const sl of project.layers ?? []) {
    const layer = newLayer(sl.props.kind ?? 'raster', sl.props.name ?? 'Layer', width, height)
    const requestedId = typeof sl.props.id === 'string' && sl.props.id ? sl.props.id : layer.id
    layer.id = layerIds.has(requestedId) ? uid() : requestedId
    layerIds.add(layer.id)
    Object.assign(layer, {
      name: sl.props.name, kind: sl.props.kind, visible: sl.props.visible ?? true,
      opacity: sl.props.opacity ?? 100, blendMode: sl.props.blendMode ?? 'normal',
      locked: !!sl.props.locked, clipped: !!sl.props.clipped,
      maskEnabled: sl.props.maskEnabled ?? true,
      transform: sl.props.transform ?? null,
      smartFilters: sl.props.smartFilters ?? [],
      adjustment: sl.props.adjustment ?? null,
      text: sl.props.text ?? null, shape: sl.props.shape ? { sides: 5, starInset: 45, ...sl.props.shape } : null,
      frame: sl.props.frame && ['rect', 'ellipse', 'rounded-rect'].includes(sl.props.frame.shape) && [sl.props.frame.x, sl.props.frame.y, sl.props.frame.width, sl.props.frame.height].every(Number.isFinite) && sl.props.frame.width > 0 && sl.props.frame.height > 0 ? structuredClone(sl.props.frame) as Layer['frame'] : null,
      linkedDesignStyles: normalizeLayerStyleReferences(sl.props.linkedDesignStyles),
      blendIf: sl.props.blendIf ?? null,
      fx: sl.props.fx ?? null,
      vectorMask: normalizeVectorMask(sl.props.vectorMask),
      offsetX: sl.props.offsetX ?? 0, offsetY: sl.props.offsetY ?? 0,
      origin: sl.props.origin ?? null,
    })
    if (sl.canvas) layer.canvas = await dataURLToCanvas(sl.canvas)
    if (sl.mask) layer.mask = await dataURLToCanvas(sl.mask)
    if (sl.source) layer.source = await dataURLToCanvas(sl.source)
    if (layer.kind === 'raster' && !layer.canvas) layer.canvas = createCanvas(width, height)
    layer._v = 1; layer._mv = 1
    doc.layers.push(layer as Layer)
  }
  if (!doc.layers.length) doc.layers.push(newLayer('raster', 'Layer 1', width, height))

  if (project.selection?.mask) {
    doc.selection = {
      bounds: project.selection.bounds,
      mask: await dataURLToCanvas(project.selection.mask),
      _v: 1, _pathsV: -1, _paths: null,
    }
  }
  if (Array.isArray(project.savedChannels)) {
    for (const ch of project.savedChannels) {
      if (!ch?.mask) continue
      doc.savedChannels.push({ id: ch.id || uid(), name: ch.name || 'Channel', mask: await dataURLToCanvas(ch.mask), _v: 1 })
    }
  }

  if (Array.isArray(project.historySnapshots)) {
    for (const raw of project.historySnapshots.slice(0, 20)) {
      if (!raw?.state || typeof raw.id !== 'string') continue
      try {
        doc.historySnapshots!.push({
          id: raw.id || uid(),
          name: typeof raw.name === 'string' && raw.name ? raw.name : 'Snapshot',
          note: typeof raw.note === 'string' && raw.note.trim() ? raw.note.trim().slice(0, 2000) : undefined,
          time: Number.isFinite(raw.time) ? raw.time : Date.now(),
          thumbnail: typeof raw.thumbnail === 'string' && raw.thumbnail.startsWith('data:image/') ? raw.thumbnail : undefined,
          state: await deserializeHistoryState(raw.state),
        })
      } catch {
        // A corrupt snapshot should not prevent the rest of the project from opening.
      }
    }
  }
  if (doc.historyBrushSnapshotId && !doc.historySnapshots?.some(s => s.id === doc.historyBrushSnapshotId)) {
    doc.historyBrushSnapshotId = null
  }

  doc.activeLayerId = project.doc.activeLayerId && doc.layers.some(l => l.id === project.doc.activeLayerId)
    ? project.doc.activeLayerId
    : doc.layers[doc.layers.length - 1].id
  engine.docs.push(doc)
  engine.setActiveDocument(doc.id)
  engine.pushHistory(label, doc)
  engine.maybeCreateAutomaticHistorySnapshot('open', doc)
  doc.dirty = false
  engine.emit()
  return doc
}

export async function openProjectFile(file: File) {
  const store = useEditorStore.getState()
  try {
    const project = JSON.parse(await file.text()) as SerializedProject
    const doc = await openSerializedProject(project)
    store.pushToast(`Project ${doc.name} loaded`, 'success')
  } catch (err) {
    const why = err instanceof Error && err.message ? ` — ${err.message}` : ''
    store.pushToast(`Could not open project file${why}`, 'error')
  }
}

/** Photoshop-style File > New from Clipboard. */
export async function newDocumentFromClipboard(): Promise<boolean> {
  const store = useEditorStore.getState()
  try {
    if (!navigator.clipboard?.read) throw new Error('Clipboard image access is not supported by this browser')
    const items = await navigator.clipboard.read()
    for (const item of items) {
      const type = item.types.find(t => t.startsWith('image/'))
      if (!type) continue
      const blob = await item.getType(type)
      const canvas = await fileToCanvas(blob)
      engine.addCanvasDocument(canvas, 'Clipboard')
      store.pushToast('Created a new document from the clipboard', 'success')
      return true
    }
    store.pushToast('The clipboard does not contain an image', 'info')
  } catch (err) {
    store.pushToast(err instanceof Error ? err.message : 'Could not read the clipboard', 'error')
  }
  return false
}
