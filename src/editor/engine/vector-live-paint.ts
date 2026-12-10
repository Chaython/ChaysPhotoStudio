import type { PathAnchor, ShapeSpec } from '../types'

export type VectorPaintData = NonNullable<ShapeSpec['vectorPaint']>

/** Copy and transform every stored Live Paint contour without sharing mutable anchors. */
export function mapVectorPaintGeometry(
  paint: VectorPaintData,
  mapAnchor: (anchor: PathAnchor) => PathAnchor,
  strokeScale = 1,
): VectorPaintData {
  return {
    regions: paint.regions.map(region => ({
      ...region,
      anchors: region.anchors.map(mapAnchor),
      holes: region.holes?.map(hole => hole.map(mapAnchor)),
      sourceIndices: [...region.sourceIndices],
    })),
    boundaries: paint.boundaries.map(boundary => ({
      ...boundary,
      anchors: boundary.anchors.map(mapAnchor),
      strokeWidth: boundary.strokeWidth * strokeScale,
    })),
  }
}
