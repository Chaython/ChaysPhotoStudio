// Tool registry — aggregates every tool module
import type { Tool, ToolId } from '../types'
import { moveTool } from './move'
import { freeformPenTool, curvaturePenTool } from './pen'
import { horizontalTypeMaskTool, verticalTypeMaskTool } from './type-mask'
import { marqueeRectTool, marqueeEllipseTool, marqueeRowTool, marqueeColumnTool } from './marquee'
import { lassoTool } from './lasso'
import { polygonLassoTool } from './polygon-lasso'
import { magneticLassoTool } from './magnetic-lasso'
import { measureTool } from './measure'
import { objectSelectTool, quickSelectTool } from './select-tools'
import { selectionBrushTool } from './selection-brush'
import { quickMaskTool } from './quick-mask'
import { magicWandTool } from './wand'
import { brushTool, pencilTool } from './brush'
import { mixerBrushTool } from './mixer-brush'
import { colorReplacementTool } from './color-replacement'
import { historyBrushTool } from './history-brush'
import { artHistoryBrushTool } from './art-history-brush'
import { penTool } from './pen'
import { pathSelectTool } from './path-select'
import { directSelectTool } from './direct-select'
import { shapeBuilderTool } from './shape-builder'
import { livePaintBucketTool } from './live-paint-bucket'
import { eraserTool } from './eraser'
import { backgroundEraserTool } from './background-eraser'
import { magicEraserTool } from './magic-eraser'
import { cloneStampTool } from './clone-stamp'
import { patternStampTool } from './pattern-stamp'
import { healingBrushTool, spotHealingTool, patchTool } from './healing'
import { removeTool } from './remove'
import { contentAwareMoveTool } from './content-aware-move'
import { redEyeTool } from './red-eye'
import { blurTool, sharpenTool, smudgeTool, dodgeTool, burnTool, spongeTool } from './retouch'
import { gradientTool, paintBucketTool } from './fill'
import { textTool, shapeTool } from './text-shapes'
import { cropTool, eyedropperTool, handTool, zoomTool, rotateViewTool } from './crop'
import { perspectiveCropTool } from './perspective-crop'
import { colorSamplerTool } from './color-sampler'
import { sliceTool, hotspotTool } from './web-region-tools'
import { sliceSelectTool } from './slice-select'
import { artboardTool } from './artboard-tool'
import { countTool } from './count'
import { frameTool } from './frame-tool'
// GIMP-specific tools
import { alignmentTool, rotateTool, scaleTool, shearTool, perspectiveTool, unifiedTransformTool, handleTransformTool, flipTool, cageTransformTool, warpTransformTool } from './gimp-transform'
import { scissorsSelectTool, foregroundSelectTool } from './gimp-selection'
import { airbrushTool, inkTool, mypaintBrushTool } from './gimp-paint'
import { noteTool } from './note'
import { addPointTool, deletePointTool, convertPointTool } from './point-tools'
import { starTool } from './star'
import { customShapeTool } from './custom-shape'
import { adjustmentBrushTool } from './adjustment-brush'

export const TOOLS: Record<ToolId, Tool> = {
  'move': moveTool,
  'marquee-rect': marqueeRectTool,
  'marquee-ellipse': marqueeEllipseTool,
  'marquee-row': marqueeRowTool,
  'marquee-column': marqueeColumnTool,
  'lasso': lassoTool,
  'polygon-lasso': polygonLassoTool,
  'magnetic-lasso': magneticLassoTool,
  'selection-brush': selectionBrushTool,
  'quick-mask': quickMaskTool,
  'measure': measureTool,
  'object-select': objectSelectTool,
  'quick-select': quickSelectTool,
  'magic-wand': magicWandTool,
  'crop': cropTool,
  'perspective-crop': perspectiveCropTool,
  'eyedropper': eyedropperTool,
  'color-sampler': colorSamplerTool,
  'slice': sliceTool,
  'slice-select': sliceSelectTool,
  'hotspot': hotspotTool,
  'artboard': artboardTool,
  'frame': frameTool,
  'count': countTool,
  'brush': brushTool,
  'pencil': pencilTool,
  'mixer-brush': mixerBrushTool,
  'color-replacement': colorReplacementTool,
  'history-brush': historyBrushTool,
  'art-history-brush': artHistoryBrushTool,
  'clone-stamp': cloneStampTool,
  'pattern-stamp': patternStampTool,
  'healing-brush': healingBrushTool,
  'spot-healing': spotHealingTool,
  'remove': removeTool,
  'patch': patchTool,
  'content-aware-move': contentAwareMoveTool,
  'red-eye': redEyeTool,
  'eraser': eraserTool,
  'background-eraser': backgroundEraserTool,
  'magic-eraser': magicEraserTool,
  'gradient': gradientTool,
  'paint-bucket': paintBucketTool,
  'blur': blurTool,
  'sharpen': sharpenTool,
  'smudge': smudgeTool,
  'dodge': dodgeTool,
  'burn': burnTool,
  'sponge': spongeTool,
  'text': textTool,
  'type-mask-horizontal': horizontalTypeMaskTool,
  'type-mask-vertical': verticalTypeMaskTool,
  'pen': penTool,
  'pen-freeform': freeformPenTool,
  'pen-curvature': curvaturePenTool,
  'path-select': pathSelectTool,
  'direct-select': directSelectTool,
  'shape-builder': shapeBuilderTool,
  'live-paint-bucket': livePaintBucketTool,
  'shape': shapeTool,
  'hand': handTool,
  'zoom': zoomTool,
  'rotate-view': rotateViewTool,
  // GIMP transform tools
  'alignment': alignmentTool,
  'rotate': rotateTool,
  'scale': scaleTool,
  'shear': shearTool,
  'perspective': perspectiveTool,
  'unified-transform': unifiedTransformTool,
  'handle-transform': handleTransformTool,
  'flip': flipTool,
  'cage-transform': cageTransformTool,
  'warp-transform': warpTransformTool,
  // GIMP selection tools
  'scissors-select': scissorsSelectTool,
  'foreground-select': foregroundSelectTool,
  // GIMP paint tools
  'airbrush': airbrushTool,
  'ink': inkTool,
  'mypaint-brush': mypaintBrushTool,
  'note': noteTool,
  'add-point': addPointTool,
  'delete-point': deletePointTool,
  'convert-point': convertPointTool,
  'star': starTool,
  'custom-shape': customShapeTool,
  'adjustment-brush': adjustmentBrushTool,
}

let activeToolId: ToolId = 'move'
export function getTool(id: ToolId): Tool | null {
  return TOOLS[id] ?? null
}
export function setActiveTool(id: ToolId) {
  const prev = TOOLS[activeToolId]
  prev?.onDeactivate?.()
  activeToolId = id
  TOOLS[id]?.onActivate?.()
}
export function getActiveToolId(): ToolId { return activeToolId }
