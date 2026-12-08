import type { PathAnchor } from '../types'
import type { VectorMask, VectorMaskOp } from './vector-mask'

export type CompoundPathOperation = 'union' | 'subtract' | 'intersect' | 'exclude'

export interface CompoundPathInput {
  anchors: PathAnchor[]
  closed: boolean
}

/** Convert ordered closed paths into an editable compound vector-mask stack. */
export function buildCompoundVectorMask(
  paths: CompoundPathInput[],
  operation: CompoundPathOperation,
): VectorMask | null {
  const valid = paths.filter(path =>
    path.closed && Array.isArray(path.anchors) && path.anchors.length >= 3 &&
    path.anchors.every(anchor =>
      Number.isFinite(anchor.x) && Number.isFinite(anchor.y) &&
      Number.isFinite(anchor.inX) && Number.isFinite(anchor.inY) &&
      Number.isFinite(anchor.outX) && Number.isFinite(anchor.outY),
    ),
  )
  if (valid.length < 2) return null
  const componentOp: VectorMaskOp = operation === 'union' ? 'add' : operation
  const components = valid.map((path, index) => ({
    anchors: path.anchors.map(anchor => ({ ...anchor })),
    closed: true,
    op: (index === 0 ? 'add' : componentOp) as VectorMaskOp,
  }))
  return {
    anchors: components[0].anchors.map(anchor => ({ ...anchor })),
    closed: true,
    enabled: true,
    paths: components,
  }
}
