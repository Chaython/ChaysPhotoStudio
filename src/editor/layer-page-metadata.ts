import type { Layer } from './types'
import { normalizeLayerArtboardId } from './artboards'
import { normalizeLayerPdfSource } from './formats/pdf-page-groups'

export interface SerializedLayerPageMetadata {
  artboardId?: string
  pdfSource?: Record<string, unknown>
}

/** Serialize the page/provenance fields shared by project layers and History. */
export function serializeLayerPageMetadata(
  layer: Pick<Layer, 'artboardId' | 'pdfSource'>,
): SerializedLayerPageMetadata {
  return {
    artboardId: normalizeLayerArtboardId(layer.artboardId),
    pdfSource: normalizeLayerPdfSource(layer.pdfSource),
  }
}

/** Restore the page/provenance fields shared by project layers and History. */
export function deserializeLayerPageMetadata(
  props: Record<string, unknown>,
): SerializedLayerPageMetadata {
  return {
    artboardId: normalizeLayerArtboardId(props.artboardId),
    pdfSource: normalizeLayerPdfSource(props.pdfSource),
  }
}
