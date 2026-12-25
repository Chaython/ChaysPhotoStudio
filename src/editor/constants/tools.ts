import type { BlendMode, ToolDef, ToolId, ControlDef, ShapeSpec } from '../types'
import { TIP_DEFS, ERASER_TIP_IDS } from '../tools/brush-tips'

/** select options for the brush tip dropdown (kept in sync with the picker) */
const tipSelectOptions = TIP_DEFS.map(t => ({ label: t.label, value: t.id }))
/** eraser tip subset (no image stamps for the eraser) */
const eraserTipSelectOptions = ERASER_TIP_IDS.map(id => ({
  label: TIP_DEFS.find(t => t.id === id)?.label ?? id,
  value: id,
}))

const selMode: ControlDef = {
  key: 'mode', label: 'Mode', type: 'select',
  options: [
    { label: 'New', value: 'new' }, { label: 'Add', value: 'add' },
    { label: 'Subtract', value: 'subtract' }, { label: 'Intersect', value: 'intersect' },
  ],
}

const featherCtl: ControlDef = { key: 'feather', label: 'Feather', type: 'slider', min: 0, max: 250, step: 1, unit: 'px' }
const antialiasCtl: ControlDef = { key: 'antiAlias', label: 'Anti-alias', type: 'toggle' }
const selectMaskCtl: ControlDef = {
  key: 'selectMask', label: 'Refine', type: 'custom', customId: 'select-and-mask',
  hint: 'Open Select & Mask with the current selection for live brush/refine-edge work',
}

const symmetryCtl: ControlDef = {
  key: 'symmetry', label: 'Symmetry', type: 'select',
  options: [
    { label: 'Off', value: 'off' }, { label: 'Mirror X', value: 'mirror-x' },
    { label: 'Mirror Y', value: 'mirror-y' }, { label: 'Point', value: 'point' },
    { label: 'Mandala', value: 'mandala' },
  ],
}
const mandalaCtl: ControlDef = { key: 'mandalaCount', label: 'Segments', type: 'slider', min: 3, max: 16, step: 1 }

const brushCtls: ControlDef[] = [
  { key: 'size', label: 'Size', type: 'slider', min: 1, max: 500, step: 1, unit: 'px' },
  { key: 'hardness', label: 'Hardness', type: 'slider', min: 0, max: 100, step: 1, unit: '%' },
  { key: 'opacity', label: 'Opacity', type: 'slider', min: 1, max: 100, step: 1, unit: '%' },
  { key: 'flow', label: 'Flow', type: 'slider', min: 1, max: 100, step: 1, unit: '%' },
  { key: 'spacing', label: 'Spacing', type: 'slider', min: 1, max: 200, step: 5, unit: '%' },
]
const retouchTipCtls: ControlDef[] = [
  { key: 'tip', label: 'Tip', type: 'select', options: tipSelectOptions },
  { key: 'angle', label: 'Angle', type: 'angle', min: 0, max: 360, step: 1, unit: '°' },
  { key: 'roundness', label: 'Roundness', type: 'slider', min: 10, max: 100, step: 1, unit: '%' },
  { key: 'pressureSize', label: 'Pen Pressure → Size', type: 'toggle' },
  { key: 'tiltAngle', label: 'Pen Tilt → Angle', type: 'toggle' },
  { key: 'tiltRoundness', label: 'Pen Tilt → Roundness', type: 'toggle' },
  { key: 'twistAngle', label: 'Pen Rotation → Angle', type: 'toggle' },
]

const exposureCtls: ControlDef[] = [
  { key: 'exposure', label: 'Exposure', type: 'slider', min: -5, max: 5, step: 0.05 },
  { key: 'offset', label: 'Offset', type: 'slider', min: -0.5, max: 0.5, step: 0.01 },
  { key: 'gamma', label: 'Gamma Correction', type: 'slider', min: 0.1, max: 3, step: 0.01 },
]

const paintBlendOptions = [
  { label: 'Normal', value: 'normal' },
  { label: 'Multiply', value: 'multiply' },
  { label: 'Screen', value: 'screen' },
  { label: 'Overlay', value: 'overlay' },
  { label: 'Darken', value: 'darken' },
  { label: 'Lighten', value: 'lighten' },
  { label: 'Color Dodge', value: 'color-dodge' },
  { label: 'Color Burn', value: 'color-burn' },
  { label: 'Hard Light', value: 'hard-light' },
  { label: 'Soft Light', value: 'soft-light' },
  { label: 'Difference', value: 'difference' },
  { label: 'Exclusion', value: 'exclusion' },
  { label: 'Hue', value: 'hue' },
  { label: 'Saturation', value: 'saturation' },
  { label: 'Color', value: 'color' },
  { label: 'Luminosity', value: 'luminosity' },
  { label: 'Linear Dodge (Add)', value: 'linear-dodge' },
  { label: 'Linear Burn', value: 'linear-burn' },
  { label: 'Lighter Color', value: 'lighter-color' },
  { label: 'Vivid Light', value: 'vivid-light' },
  { label: 'Linear Light', value: 'linear-light' },
  { label: 'Pin Light', value: 'pin-light' },
  { label: 'Hard Mix', value: 'hard-mix' },
  { label: 'Subtract', value: 'subtract' },
  { label: 'Divide', value: 'divide' },
]


// Shared gallery of every shape the standard renderer (traceShapePath in
// engine/shape-path) can draw. This is the single source of truth for the
// shape tool's default gallery and the Custom Shape tool's preset library,
// so the pickers and the renderer can never drift out of sync.
// 'path' is deliberately excluded: without path anchors it renders nothing.
export const SHAPE_PRESETS: { id: string; label: string; shape: ShapeSpec['shape']; sides?: number; starInset?: number; radius?: number }[] = [
  { id: 'line', label: 'Line', shape: 'line' },
  { id: 'curve', label: 'Curve', shape: 'curve' },
  { id: 'ellipse', label: 'Oval', shape: 'ellipse' },
  { id: 'rect', label: 'Rectangle', shape: 'rect' },
  { id: 'rounded-rect', label: 'Rounded Rectangle', shape: 'rounded-rect', radius: 12 },
  { id: 'triangle', label: 'Triangle', shape: 'triangle' },
  { id: 'right-triangle', label: 'Right Triangle', shape: 'right-triangle' },
  { id: 'diamond', label: 'Diamond', shape: 'diamond' },
  { id: 'pentagon', label: 'Pentagon', shape: 'pentagon' },
  { id: 'hexagon', label: 'Hexagon', shape: 'hexagon' },
  { id: 'polygon', label: 'Polygon', shape: 'polygon', sides: 6 },
  { id: 'right-arrow', label: 'Right Arrow', shape: 'right-arrow' },
  { id: 'left-arrow', label: 'Left Arrow', shape: 'left-arrow' },
  { id: 'up-arrow', label: 'Up Arrow', shape: 'up-arrow' },
  { id: 'down-arrow', label: 'Down Arrow', shape: 'down-arrow' },
  { id: 'star-4', label: '4-Point Star', shape: 'star-4' },
  { id: 'star-5', label: '5-Point Star', shape: 'star-5', starInset: 45 },
  { id: 'star-6', label: '6-Point Star', shape: 'star-6' },
  { id: 'star', label: 'Star', shape: 'star', sides: 5, starInset: 45 },
  { id: 'rounded-rect-callout', label: 'Rounded Callout', shape: 'rounded-rect-callout' },
  { id: 'oval-callout', label: 'Oval Callout', shape: 'oval-callout' },
  { id: 'cloud-callout', label: 'Cloud Callout', shape: 'cloud-callout' },
  { id: 'lightning-bolt', label: 'Lightning Bolt', shape: 'lightning-bolt' },
]

// Custom Shape presets reuse the shared gallery above (same ids, same
// geometry the renderer draws), keeping the preset library in sync with the
// shape tool.
const CUSTOM_SHAPE_PRESET_IDS = [
  'rect', 'ellipse', 'rounded-rect', 'triangle', 'pentagon', 'hexagon',
  'diamond', 'star', 'star-4', 'star-5', 'star-6', 'line',
] as const

export const CUSTOM_SHAPE_PRESETS: { id: string; label: string; shape: ShapeSpec['shape']; sides?: number; starInset?: number; radius?: number }[] = CUSTOM_SHAPE_PRESET_IDS.map(id => {
  const base = SHAPE_PRESETS.find(p => p.id === id)
  if (!base) throw new Error('Missing shape preset: ' + id)
  return { id, label: base.label, shape: base.shape, sides: base.sides, starInset: base.starInset, radius: base.radius }
})

export const TOOL_DEFS: ToolDef[] = [
  // group 0 — navigation / arrangement
  { id: 'move', label: 'Move', group: 0, shortcut: 'V', icon: 'Move', defaults: { autoSelect: true, showTransformControls: true, smartGuides: true, showDistances: true, unit: 'px', useDocResolution: true, pixelsPerUnit: 1, alignTo: 'selection' } as any, options: [
    { key: 'autoSelect', label: 'Auto-select layer', type: 'toggle' },
    { key: 'showTransformControls', label: 'Show Transform Controls', type: 'toggle' },
    { key: 'smartGuides', label: 'Smart Guides', type: 'toggle', hint: 'Snap layer edges/centers and infer equal gaps between neighboring layers' },
    { key: 'showDistances', label: 'Distance Labels', type: 'toggle', hint: 'Show live gap measurements to the nearest overlapping layers or canvas edges while dragging' },
    { key: 'unit', label: 'Distance Units', type: 'select', options: [{ label: 'Pixels', value: 'px' }, { label: 'Millimeters', value: 'mm' }, { label: 'Centimeters', value: 'cm' }, { label: 'Inches', value: 'in' }] },
    { key: 'useDocResolution', label: 'Use Document Resolution', type: 'toggle', hint: 'Calibrate physical distance units from the document PPI metadata' },
    { key: 'pixelsPerUnit', label: 'Custom px / unit', type: 'number', min: 0.001, max: 100000, step: 0.01, hint: 'Used when document resolution is disabled' },
    { key: 'alignTo', label: 'Align To', type: 'select', options: [{ label: 'Selected Layers', value: 'selection' }, { label: 'Primary Layer', value: 'primary' }, { label: 'Canvas', value: 'canvas' }] },
  ]},
  // group 1 — selections
  { id: 'marquee-rect', label: 'Rectangular Marquee', group: 1, shortcut: 'M', icon: 'SquareDashed', cursor: 'crosshair', defaults: { mode: 'new', feather: 0, antiAlias: true, style: 'normal', ratioW: 1, ratioH: 1, fixedW: 100, fixedH: 100, transformSelection: false, transformPivotX: 50, transformPivotY: 50 }, options: [selMode, featherCtl, antialiasCtl, { key: 'transformSelection', label: 'Transform Selection', type: 'toggle', hint: 'Show resize/rotation controls for the selection boundary only' }, { key: 'transformPivotX', label: 'Pivot X', type: 'number', min: 0, max: 100, step: 1, unit: '%' }, { key: 'transformPivotY', label: 'Pivot Y', type: 'number', min: 0, max: 100, step: 1, unit: '%' }, { key: 'style', label: 'Style', type: 'select', options: [{ label: 'Normal', value: 'normal' }, { label: 'Fixed Ratio', value: 'ratio' }, { label: 'Fixed Size', value: 'fixed' }] }, { key: 'ratioW', label: 'Ratio W', type: 'number', min: 0.01, max: 1000, step: 0.1 }, { key: 'ratioH', label: 'Ratio H', type: 'number', min: 0.01, max: 1000, step: 0.1 }, { key: 'fixedW', label: 'Fixed W', type: 'number', min: 1, max: 100000, step: 1, unit: 'px' }, { key: 'fixedH', label: 'Fixed H', type: 'number', min: 1, max: 100000, step: 1, unit: 'px' }, selectMaskCtl]},
  { id: 'marquee-ellipse', label: 'Elliptical Marquee', group: 1, shortcut: 'M', icon: 'CircleDashed', cursor: 'crosshair', defaults: { mode: 'new', feather: 0, antiAlias: true, style: 'normal', ratioW: 1, ratioH: 1, fixedW: 100, fixedH: 100, transformSelection: false, transformPivotX: 50, transformPivotY: 50 }, options: [selMode, featherCtl, antialiasCtl, { key: 'transformSelection', label: 'Transform Selection', type: 'toggle', hint: 'Show resize/rotation controls for the selection boundary only' }, { key: 'transformPivotX', label: 'Pivot X', type: 'number', min: 0, max: 100, step: 1, unit: '%' }, { key: 'transformPivotY', label: 'Pivot Y', type: 'number', min: 0, max: 100, step: 1, unit: '%' }, { key: 'style', label: 'Style', type: 'select', options: [{ label: 'Normal', value: 'normal' }, { label: 'Fixed Ratio', value: 'ratio' }, { label: 'Fixed Size', value: 'fixed' }] }, { key: 'ratioW', label: 'Ratio W', type: 'number', min: 0.01, max: 1000, step: 0.1 }, { key: 'ratioH', label: 'Ratio H', type: 'number', min: 0.01, max: 1000, step: 0.1 }, { key: 'fixedW', label: 'Fixed W', type: 'number', min: 1, max: 100000, step: 1, unit: 'px' }, { key: 'fixedH', label: 'Fixed H', type: 'number', min: 1, max: 100000, step: 1, unit: 'px' }, selectMaskCtl]},
  { id: 'marquee-row', label: 'Single Row Marquee', group: 1, shortcut: 'M', icon: 'Rows3', cursor: 'crosshair', defaults: { mode: 'new', feather: 0 }, options: [selMode, featherCtl, selectMaskCtl] },
  { id: 'marquee-column', label: 'Single Column Marquee', group: 1, shortcut: 'M', icon: 'Columns3', cursor: 'crosshair', defaults: { mode: 'new', feather: 0 }, options: [selMode, featherCtl, selectMaskCtl] },
  { id: 'lasso', label: 'Lasso', group: 1, shortcut: 'L', icon: 'Lasso', cursor: 'crosshair', defaults: { mode: 'new', feather: 0, antiAlias: true, smoothing: 0 }, options: [selMode, featherCtl, antialiasCtl, { key: 'smoothing', label: 'Smoothing', type: 'slider', min: 0, max: 20, step: 1, hint: 'Reduce hand jitter while preserving the contour' }, selectMaskCtl] },
  { id: 'polygon-lasso', label: 'Polygonal Lasso', group: 1, shortcut: 'L', icon: 'Pentagon', cursor: 'crosshair', defaults: { mode: 'new', feather: 0, antiAlias: true, angleSnap: 45 }, options: [selMode, featherCtl, antialiasCtl, { key: 'angleSnap', label: 'Shift Angle', type: 'select', options: [{ label: '15°', value: 15 }, { label: '30°', value: 30 }, { label: '45°', value: 45 }, { label: '90°', value: 90 }] }, selectMaskCtl] },
  { id: 'magnetic-lasso', label: 'Magnetic Lasso', group: 1, shortcut: 'L', icon: 'Magnet', cursor: 'crosshair', defaults: { mode: 'new', width: 16, contrast: 16, frequency: 57, feather: 0.8, antiAlias: true, sample: 'composite' }, options: [selMode, { key: 'width', label: 'Width', type: 'slider', min: 1, max: 40, step: 1, unit: 'px' }, { key: 'contrast', label: 'Contrast', type: 'slider', min: 1, max: 100, step: 1, unit: '%' }, { key: 'frequency', label: 'Frequency', type: 'slider', min: 1, max: 100, step: 1 }, { key: 'sample', label: 'Sample', type: 'select', options: [{ label: 'Composite', value: 'composite' }, { label: 'Active Layer', value: 'layer' }] }, featherCtl, antialiasCtl, selectMaskCtl] },
  { id: 'selection-brush', label: 'Selection Brush', group: 1, shortcut: 'L', icon: 'Brush', cursor: 'none', defaults: { brushMode: 'add', size: 40, hardness: 80, opacity: 100, overlayColor: '#ef4444', overlayOpacity: 45 }, options: [{ key: 'brushMode', label: 'Mode', type: 'select', options: [{ label: 'Add', value: 'add' }, { label: 'Subtract', value: 'subtract' }] }, { key: 'size', label: 'Size', type: 'slider', min: 1, max: 500, step: 1, unit: 'px' }, { key: 'hardness', label: 'Hardness', type: 'slider', min: 0, max: 100, step: 1, unit: '%' }, { key: 'opacity', label: 'Opacity', type: 'slider', min: 1, max: 100, step: 1, unit: '%' }, { key: 'overlayColor', label: 'Overlay', type: 'color' }, { key: 'overlayOpacity', label: 'Overlay Opacity', type: 'slider', min: 10, max: 90, step: 5, unit: '%' }, selectMaskCtl] },
  { id: 'quick-mask', label: 'Quick Mask', group: 1, shortcut: 'Q', icon: 'Brush', cursor: 'none', defaults: { brushMode: 'subtract', size: 40, hardness: 80, opacity: 100, overlayColor: '#ef4444', overlayOpacity: 50 }, options: [{ key: 'brushMode', label: 'Mode', type: 'select', options: [{ label: 'Add', value: 'add' }, { label: 'Subtract', value: 'subtract' }] }, { key: 'size', label: 'Size', type: 'slider', min: 1, max: 500, step: 1, unit: 'px' }, { key: 'hardness', label: 'Hardness', type: 'slider', min: 0, max: 100, step: 1, unit: '%' }, { key: 'opacity', label: 'Opacity', type: 'slider', min: 1, max: 100, step: 1, unit: '%' }, { key: 'overlayColor', label: 'Overlay', type: 'color' }, { key: 'overlayOpacity', label: 'Overlay Opacity', type: 'slider', min: 10, max: 90, step: 5, unit: '%' }, selectMaskCtl] },
  { id: 'object-select', label: 'Object Selection', group: 1, shortcut: 'W', icon: 'ScanSearch', cursor: 'crosshair', defaults: { mode: 'new', geometry: 'rectangle', clickSearch: 35, feather: 1, level: 'balanced', detector: 'builtin', sample: 'composite', antiAlias: true }, options: [selMode, { key: 'geometry', label: 'Region', type: 'select', options: [{ label: 'Rectangle', value: 'rectangle' }, { label: 'Lasso', value: 'lasso' }, { label: 'Click Object', value: 'click' }] }, { key: 'clickSearch', label: 'Click Search', type: 'slider', min: 10, max: 100, step: 5, unit: '%', hint: 'Size of the local search region around a Click Object point' }, { key: 'sample', label: 'Sample', type: 'select', options: [{ label: 'All Layers', value: 'composite' }, { label: 'Active Layer', value: 'layer' }] }, { key: 'detector', label: 'Detector', type: 'select', options: [{ label: 'Built-in Local', value: 'builtin' }, { label: 'ComfyUI Segmentation', value: 'comfyui' }], hint: 'ComfyUI uses the select-subject workflow configured in AI Tools and falls back locally if unavailable' }, { key: 'level', label: 'Refine', type: 'select', options: [{ label: 'Fast', value: 'fast' }, { label: 'Balanced', value: 'balanced' }, { label: 'Thorough', value: 'thorough' }] }, featherCtl, antialiasCtl, selectMaskCtl]},
  { id: 'quick-select', label: 'Quick Selection', group: 1, shortcut: 'W', icon: 'BrushHighlighter', cursor: 'crosshair', defaults: { mode: 'new', size: 40, tolerance: 30, feather: 1, sample: 'composite', autoEnhance: true, refineProvider: 'local' }, options: [selMode, { key: 'size', label: 'Brush Size', type: 'slider', min: 4, max: 300, step: 1, unit: 'px' }, { key: 'tolerance', label: 'Tolerance', type: 'slider', min: 1, max: 100, step: 1, unit: '%' }, { key: 'sample', label: 'Sample', type: 'select', options: [{ label: 'All Layers', value: 'composite' }, { label: 'Active Layer', value: 'layer' }] }, { key: 'autoEnhance', label: 'Auto-Enhance Edge', type: 'toggle' }, { key: 'refineProvider', label: 'Refine', type: 'select', options: [{ label: 'Built-in Local', value: 'local' }, { label: 'ComfyUI Segmentation', value: 'comfyui' }], hint: 'ComfyUI uses the rough painted mask as a segmentation hint and falls back locally if unavailable' }, featherCtl, selectMaskCtl] },
  { id: 'magic-wand', label: 'Magic Wand', group: 1, shortcut: 'W', icon: 'Wand2', cursor: 'crosshair', defaults: { mode: 'new', tolerance: 32, colorTolerance: 32, luminanceTolerance: 32, noiseAware: true, autoTolerance: false, maxRegionPixels: 5000000, contiguous: true, selectionMode: 'contiguous', diagonal: false, sample: 'composite', sampleRadius: 1, sampleMethod: 'mean', edgeAware: 35, edgeSnap: true, preserveThinFeatures: true, edgeDetection: 'lasso', adaptive: true, lockReference: false, matchAlpha: false, exactPixels: false, antiAlias: true, feather: 0, smooth: 0 }, options: [selMode, { key: 'exactPixels', label: 'Pixel Exact', type: 'toggle', hint: 'Raw RGBA matching with hard edges for pixel art, icons and sprites' }, { key: 'colorTolerance', label: 'Colour Tolerance', type: 'slider', min: 0, max: 100, step: 1, unit: '%', hint: 'How much hue and chroma may differ from the sampled colour' }, { key: 'luminanceTolerance', label: 'Luminance Tolerance', type: 'slider', min: 0, max: 100, step: 1, unit: '%', hint: 'How much brightness may differ independently of hue and chroma' }, { key: 'noiseAware', label: 'Noise Aware', type: 'toggle', hint: 'Adds a small robust tolerance allowance for JPEG/compression noise around the sample' }, { key: 'autoTolerance', label: 'Suggest Tolerance on Click', type: 'toggle', hint: 'Estimate separate colour and luminance starting values from a small neighbourhood around each click and update the sliders' }, { key: 'maxRegionPixels', label: 'Maximum Region', type: 'slider', min: 10000, max: 20000000, step: 10000, unit: 'px', hint: 'Stops a flood from selecting more than this many pixels; raise it for large flat backgrounds' }, { key: 'edgeDetection', label: 'Edge Detection', type: 'select', options: [{ label: 'None', value: 'none' }, { label: 'Lasso', value: 'lasso' }, { label: 'Detach', value: 'detach' }], hint: 'GIMP-style edge policy — None is pure colour similarity, Lasso lets the boundary run along an edge and feather into it, Detach cuts the selection off sharply at strong edges' }, { key: 'sampleRadius', label: 'Sample Area', type: 'select', options: [{ label: 'Point', value: 0 }, { label: '3 × 3', value: 1 }, { label: '5 × 5', value: 2 }, { label: '7 × 7', value: 3 }], hint: 'Neighbourhood around the click used to sample the colour' }, { key: 'sampleMethod', label: 'Sampling Method', type: 'select', options: [{ label: 'Average', value: 'mean' }, { label: 'Median (Noise Resistant)', value: 'median' }, { label: 'Weighted (Centre Focus)', value: 'weighted' }], hint: 'Shift-click adds another independent colour sample (up to 8); after the first sample, Ctrl/Command-click excludes a sampled colour; Alt-click subtracts the clicked colour from the current selection. Pixel Exact always uses the clicked pixel.' }, { key: 'edgeAware', label: 'Edge Protection', type: 'slider', min: 0, max: 100, step: 1, unit: '%', hint: 'Resists leaking across strong luminance/color edges' }, { key: 'edgeSnap', label: 'Gradient Edge Snap', type: 'toggle', hint: 'Use local Sobel luminance/chroma gradients to strengthen boundary detection' }, { key: 'preserveThinFeatures', label: 'Preserve Thin Features', type: 'toggle', hint: 'Keep confidently matching edge pixels without allowing them to bridge into the background' }, { key: 'adaptive', label: 'Adaptive Region', type: 'toggle', hint: 'Follows gentle gradients while staying anchored to the sampled color' }, { key: 'lockReference', label: 'Lock Reference Colour', type: 'toggle', hint: 'Keep every accepted pixel anchored to the original click; disables adaptive region drift' }, { key: 'selectionMode', label: 'Region', type: 'select', options: [{ label: 'Connected', value: 'contiguous' }, { label: 'All Similar', value: 'global' }, { label: 'Background + Holes', value: 'background' }], hint: 'Connected selects only the clicked colour region. All Similar selects matching colours anywhere. Background + Holes also fills matching areas fully enclosed inside the image (such as the counters inside o, a, e) without selecting other matching regions that touch the image edge' }, { key: 'diagonal', label: 'Diagonal Fill', type: 'toggle', hint: '8-connected fill — includes diagonally adjacent pixels' }, { key: 'sample', label: 'Source', type: 'select', options: [{ label: 'Composite', value: 'composite' }, { label: 'Active Layer', value: 'layer' }] }, { key: 'matchAlpha', label: 'Match Transparency', type: 'toggle' }, { key: 'smooth', label: 'Smooth', type: 'slider', min: 0, max: 8, step: 1 }, { key: 'feather', label: 'Feather', type: 'slider', min: 0, max: 20, step: 0.5, unit: 'px' }, antialiasCtl, selectMaskCtl] },
  { id: 'crop', label: 'Crop', group: 2, shortcut: 'C', icon: 'Crop', cursor: 'crosshair', defaults: { ratio: 'free', ratioW: 1, ratioH: 1, targetWidth: 1920, targetHeight: 1080, resolutionPpi: 0, overlay: 'thirds', deletePixels: false, straighten: false }, options: [{ key: 'straighten', label: 'Straighten', type: 'toggle', hint: 'Drag a line that should be horizontal; the canvas rotates to level it' }, { key: 'ratio', label: 'Ratio', type: 'select', options: [{ label: 'Free', value: 'free' }, { label: 'Custom Ratio', value: 'custom' }, { label: 'Target Size', value: 'target' }, { label: '1:1', value: '1:1' }, { label: '4:3', value: '4:3' }, { label: '3:2', value: '3:2' }, { label: '16:9', value: '16:9' }, { label: '9:16', value: '9:16' }] }, { key: 'ratioW', label: 'Ratio W', type: 'number', min: 0.01, max: 1000, step: 0.1 }, { key: 'ratioH', label: 'Ratio H', type: 'number', min: 0.01, max: 1000, step: 0.1 }, { key: 'targetWidth', label: 'Target W', type: 'number', min: 1, max: 100000, step: 1, unit: 'px', hint: 'Used when Ratio is Target Size' }, { key: 'targetHeight', label: 'Target H', type: 'number', min: 1, max: 100000, step: 1, unit: 'px', hint: 'Used when Ratio is Target Size' }, { key: 'resolutionPpi', label: 'Resolution', type: 'number', min: 0, max: 12000, step: 1, unit: 'PPI', hint: '0 preserves the current document resolution; a positive value updates print-resolution metadata on crop' }, { key: 'overlay', label: 'Overlay', type: 'select', options: [{ label: 'Rule of Thirds', value: 'thirds' }, { label: 'Grid', value: 'grid' }, { label: 'Diagonal', value: 'diagonal' }, { label: 'Golden Ratio', value: 'golden' }, { label: 'None', value: 'none' }] }, { key: 'deletePixels', label: 'Delete Cropped Pixels', type: 'toggle', hint: 'Off preserves hidden raster pixels outside the new frame' }] },
  { id: 'perspective-crop', label: 'Perspective Crop', group: 2, shortcut: 'C', icon: 'Scan', cursor: 'crosshair', defaults: { output: 'auto', targetWidth: 1920, targetHeight: 1080, resolutionPpi: 0, grid: 'thirds' }, options: [
    { key: 'output', label: 'Output Size', type: 'select', options: [{ label: 'Auto from Quad', value: 'auto' }, { label: 'Target Size', value: 'target' }] },
    { key: 'targetWidth', label: 'Target W', type: 'number', min: 1, max: 100000, step: 1, unit: 'px' },
    { key: 'targetHeight', label: 'Target H', type: 'number', min: 1, max: 100000, step: 1, unit: 'px' },
    { key: 'resolutionPpi', label: 'Resolution', type: 'number', min: 0, max: 12000, step: 1, unit: 'PPI', hint: '0 preserves the current document resolution' },
    { key: 'grid', label: 'Grid', type: 'select', options: [{ label: 'Rule of Thirds', value: 'thirds' }, { label: '4 × 4', value: 'grid' }, { label: 'Diagonals', value: 'diagonal' }, { label: 'None', value: 'none' }] },
  ]},
  { id: 'eyedropper', label: 'Color Picker', group: 4, shortcut: 'I', icon: 'Pipette', cursor: 'crosshair', defaults: { sample: 'composite', radius: 1, hud: 'all' }, options: [{ key: 'sample', label: 'Sample', type: 'select', options: [{ label: 'All Layers', value: 'composite' }, { label: 'Current Layer', value: 'layer' }] }, { key: 'radius', label: 'Sample Size', type: 'select', options: [{ label: 'Point Sample', value: 1 }, { label: '3 × 3 Average', value: 3 }, { label: '5 × 5 Average', value: 5 }, { label: '7 × 7 Average', value: 7 }, { label: '11 × 11 Average', value: 11 }] }, { key: 'hud', label: 'HUD', type: 'select', options: [{ label: 'HEX', value: 'hex' }, { label: 'RGB', value: 'rgb' }, { label: 'HSL', value: 'hsl' }, { label: 'Lab', value: 'lab' }, { label: 'CMYK', value: 'cmyk' }, { label: 'All', value: 'all' }] }] },  { id: 'color-sampler', label: 'Color Sampler', group: 4, shortcut: 'I', icon: 'Crosshair', cursor: 'crosshair', defaults: { sample: 'composite', radius: 1, showLabels: true }, options: [
    { key: 'sample', label: 'Sample', type: 'select', options: [{ label: 'All Layers', value: 'composite' }, { label: 'Current Layer', value: 'layer' }] },
    { key: 'radius', label: 'Sample Size', type: 'select', options: [{ label: 'Point Sample', value: 1 }, { label: '3 × 3 Average', value: 3 }, { label: '5 × 5 Average', value: 5 }, { label: '7 × 7 Average', value: 7 }, { label: '11 × 11 Average', value: 11 }] },
    { key: 'showLabels', label: 'Show Color Labels', type: 'toggle' },
  ] },

  { id: 'measure', label: 'Measure', group: 2, shortcut: 'K', icon: 'Ruler', cursor: 'crosshair', defaults: { angleSnap: 45, showDelta: true, persist: true, chain: false, unit: 'px', useDocResolution: true, pixelsPerUnit: 1 }, options: [{ key: 'chain', label: 'Multi-segment', type: 'toggle', hint: 'Each new drag continues from the previous endpoint and reports total length' }, { key: 'angleSnap', label: 'Shift Angle', type: 'select', options: [{ label: '15°', value: 15 }, { label: '30°', value: 30 }, { label: '45°', value: 45 }, { label: '90°', value: 90 }] }, { key: 'unit', label: 'Units', type: 'select', options: [{ label: 'Pixels', value: 'px' }, { label: 'Millimeters', value: 'mm' }, { label: 'Centimeters', value: 'cm' }, { label: 'Inches', value: 'in' }] }, { key: 'useDocResolution', label: 'Use Document Resolution', type: 'toggle', hint: 'Calibrate physical units from the document PPI metadata' }, { key: 'pixelsPerUnit', label: 'Custom px / unit', type: 'number', min: 0.001, max: 100000, step: 0.01, hint: 'Used when Document Resolution is off' }, { key: 'showDelta', label: 'Show ΔX / ΔY', type: 'toggle' }, { key: 'persist', label: 'Keep Measurement', type: 'toggle', hint: 'Keep the ruler visible after switching tools' }, { key: 'measureActions', label: 'Ruler Actions', type: 'custom', customId: 'measure-actions', hint: 'Save the ruler to Info or clear it' }] },

  { id: 'frame', label: 'Frame Tool', group: 2, shortcut: 'K', icon: 'Frame', cursor: 'crosshair',
    defaults: { shape: 'rect', radius: 18 }, options: [
      { key: 'shape', label: 'Frame Shape', type: 'select', options: [{ label: 'Rectangle', value: 'rect' }, { label: 'Ellipse', value: 'ellipse' }, { label: 'Rounded Rectangle', value: 'rounded-rect' }] },
      { key: 'radius', label: 'Corner Radius', type: 'slider', min: 0, max: 200, step: 1, unit: 'px' },
    ] },

  { id: 'artboard', label: 'Artboard', group: 2, shortcut: 'V', icon: 'PanelsTopLeft', cursor: 'crosshair',
    defaults: {}, options: [] },
  { id: 'count', label: 'Count', group: 2, shortcut: 'N', icon: 'ListOrdered', cursor: 'crosshair',
    defaults: { group: '1', markerSize: 10, showLabels: true },
    options: [
      { key:'group', label:'Count group', type:'select', options:[
        {label:'Group 1',value:'1'}, {label:'Group 2',value:'2'}, {label:'Group 3',value:'3'},
        {label:'Group 4',value:'4'}, {label:'Group 5',value:'5'}] },
      { key:'markerSize', label:'Marker Size', type:'slider', min:5, max:32, step:1, unit:'px' },
      { key:'showLabels', label:'Group Totals', type:'toggle' },
      { key:'countActions', label:'Export counts', type:'custom', customId:'count-actions' },
    ],
  },

  { id: 'slice', label: 'Slice', group: 2, shortcut: 'K', icon: 'PanelsTopLeft', cursor: 'crosshair',
    defaults: { showLabels: true },
    options: [{ key: 'showLabels', label: 'Show Region Names', type: 'toggle' }],
  },
  { id: 'hotspot', label: 'Hotspot', group: 2, shortcut: 'K', icon: 'MousePointer2', cursor: 'crosshair',
    defaults: { showLabels: true, shape: 'rect' },
    options: [
      { key: 'shape', label: 'Shape', type: 'select', options: [{ label: 'Rectangle', value: 'rect' }, { label: 'Circle', value: 'circle' }, { label: 'Polygon', value: 'poly' }], hint: 'Polygon: click to add vertices, click the first vertex or press Enter to finish, Esc to cancel' },
      { key: 'showLabels', label: 'Show Region Names', type: 'toggle' },
    ],
  },

  // GIMP-specific transform tools (group 3 — crop / measure / transform)
  { id: 'alignment', label: 'Alignment', group: 3, shortcut: 'Q', icon: 'AlignHorizontalDistributeCenter', cursor: 'crosshair', requiresLayer: true,
    defaults: { alignTo: 'first', relativeTo: 'first', offsetX: 0, offsetY: 0 }, options: [
      { key: 'alignTo', label: 'Align To', type: 'select', options: [{ label: 'First Item', value: 'first' }, { label: 'Image', value: 'image' }, { label: 'Selection', value: 'selection' }, { label: 'Active Layer', value: 'layer' }, { label: 'Grid', value: 'grid' }] },
      { key: 'relativeTo', label: 'Relative To', type: 'select', options: [{ label: 'First Item', value: 'first' }, { label: 'Image', value: 'image' }, { label: 'Selection', value: 'selection' }, { label: 'Active Layer', value: 'layer' }, { label: 'Grid', value: 'grid' }] },
      { key: 'offsetX', label: 'Horizontal Offset', type: 'number', min: -10000, max: 10000, step: 1, unit: 'px' },
      { key: 'offsetY', label: 'Vertical Offset', type: 'number', min: -10000, max: 10000, step: 1, unit: 'px' },
    ] },
  { id: 'rotate', label: 'Rotate', group: 3, shortcut: 'Shift+R', icon: 'RotateCcw', cursor: 'crosshair', requiresLayer: true,
    defaults: { angle: 0, centerX: 50, centerY: 50, interpolation: 'cubic', clipping: 'adjust' }, options: [
      { key: 'angle', label: 'Angle', type: 'angle', min: -180, max: 180, step: 1, unit: '°' },
      { key: 'centerX', label: 'Center X', type: 'number', min: 0, max: 100, step: 1, unit: '%' },
      { key: 'centerY', label: 'Center Y', type: 'number', min: 0, max: 100, step: 1, unit: '%' },
      { key: 'interpolation', label: 'Interpolation', type: 'select', hint: 'LoHalo/NoHalo map to bicubic (best available resampler)', options: [{ label: 'None', value: 'none' }, { label: 'Linear', value: 'linear' }, { label: 'Cubic', value: 'cubic' }, { label: 'LoHalo', value: 'lohalo' }, { label: 'NoHalo', value: 'nohalo' }] },
      { key: 'clipping', label: 'Clipping', type: 'select', options: [{ label: 'Adjust', value: 'adjust' }, { label: 'Clip', value: 'clip' }, { label: 'Crop to Result', value: 'crop' }, { label: 'Crop with Aspect', value: 'crop-aspect' }] },
    ] },
  { id: 'scale', label: 'Scale', group: 3, shortcut: 'Shift+T', icon: 'Maximize2', cursor: 'crosshair', requiresLayer: true,
    defaults: { width: 100, height: 100, link: true, interpolation: 'cubic', clipping: 'adjust' }, options: [
      { key: 'width', label: 'Width', type: 'number', min: 0.01, max: 1000, step: 0.1, unit: '%' },
      { key: 'height', label: 'Height', type: 'number', min: 0.01, max: 1000, step: 0.1, unit: '%' },
      { key: 'link', label: 'Chain Aspect Ratio', type: 'toggle' },
      { key: 'interpolation', label: 'Interpolation', type: 'select', hint: 'LoHalo/NoHalo map to bicubic (best available resampler)', options: [{ label: 'None', value: 'none' }, { label: 'Linear', value: 'linear' }, { label: 'Cubic', value: 'cubic' }, { label: 'LoHalo', value: 'lohalo' }, { label: 'NoHalo', value: 'nohalo' }] },
      { key: 'clipping', label: 'Clipping', type: 'select', options: [{ label: 'Adjust', value: 'adjust' }, { label: 'Clip', value: 'clip' }, { label: 'Crop to Result', value: 'crop' }, { label: 'Crop with Aspect', value: 'crop-aspect' }] },
    ] },
  { id: 'shear', label: 'Shear', group: 3, shortcut: 'Shift+S', icon: 'Slash', cursor: 'crosshair', requiresLayer: true,
    defaults: { angleX: 0, angleY: 0, interpolation: 'cubic', clipping: 'adjust' }, options: [
      { key: 'angleX', label: 'Shear X', type: 'angle', min: -90, max: 90, step: 1, unit: '°' },
      { key: 'angleY', label: 'Shear Y', type: 'angle', min: -90, max: 90, step: 1, unit: '°' },
      { key: 'interpolation', label: 'Interpolation', type: 'select', hint: 'LoHalo/NoHalo map to bicubic (best available resampler)', options: [{ label: 'None', value: 'none' }, { label: 'Linear', value: 'linear' }, { label: 'Cubic', value: 'cubic' }, { label: 'LoHalo', value: 'lohalo' }, { label: 'NoHalo', value: 'nohalo' }] },
      { key: 'clipping', label: 'Clipping', type: 'select', options: [{ label: 'Adjust', value: 'adjust' }, { label: 'Clip', value: 'clip' }, { label: 'Crop to Result', value: 'crop' }, { label: 'Crop with Aspect', value: 'crop-aspect' }] },
    ] },
  { id: 'perspective', label: 'Perspective', group: 3, shortcut: 'Shift+P', icon: 'Box', cursor: 'crosshair', requiresLayer: true,
    defaults: { interpolation: 'cubic', clipping: 'adjust' }, options: [
      { key: 'interpolation', label: 'Interpolation', type: 'select', hint: 'LoHalo/NoHalo map to bicubic (best available resampler)', options: [{ label: 'None', value: 'none' }, { label: 'Linear', value: 'linear' }, { label: 'Cubic', value: 'cubic' }, { label: 'LoHalo', value: 'lohalo' }, { label: 'NoHalo', value: 'nohalo' }] },
      { key: 'clipping', label: 'Clipping', type: 'select', options: [{ label: 'Adjust', value: 'adjust' }, { label: 'Clip', value: 'clip' }, { label: 'Crop to Result', value: 'crop' }, { label: 'Crop with Aspect', value: 'crop-aspect' }] },
    ] },
  { id: 'unified-transform', label: 'Unified Transform', group: 3, shortcut: 'Shift+T', icon: 'Move3d', cursor: 'crosshair', requiresLayer: true,
    defaults: { transform: 'combined', angle: 0, scaleX: 100, scaleY: 100, shearX: 0, shearY: 0, perspectiveX: 0, perspectiveY: 0, centerX: 50, centerY: 50, interpolation: 'cubic', clipping: 'adjust' }, options: [
      { key: 'transform', label: 'Transform', type: 'select', options: [{ label: 'Combined', value: 'combined' }, { label: 'Scale', value: 'scale' }, { label: 'Rotate', value: 'rotate' }, { label: 'Shear', value: 'shear' }, { label: 'Perspective', value: 'perspective' }] },
      { key: 'angle', label: 'Angle', type: 'angle', min: -180, max: 180, step: 1, unit: '°' },
      { key: 'scaleX', label: 'Scale X', type: 'number', min: 0.01, max: 1000, step: 0.1, unit: '%' },
      { key: 'scaleY', label: 'Scale Y', type: 'number', min: 0.01, max: 1000, step: 0.1, unit: '%' },
      { key: 'shearX', label: 'Shear X', type: 'angle', min: -90, max: 90, step: 1, unit: '°' },
      { key: 'shearY', label: 'Shear Y', type: 'angle', min: -90, max: 90, step: 1, unit: '°' },
      { key: 'perspectiveX', label: 'Perspective X', type: 'number', min: -100, max: 100, step: 1 },
      { key: 'perspectiveY', label: 'Perspective Y', type: 'number', min: -100, max: 100, step: 1 },
      { key: 'centerX', label: 'Center X', type: 'number', min: 0, max: 100, step: 1, unit: '%' },
      { key: 'centerY', label: 'Center Y', type: 'number', min: 0, max: 100, step: 1, unit: '%' },
      { key: 'interpolation', label: 'Interpolation', type: 'select', hint: 'LoHalo/NoHalo map to bicubic (best available resampler)', options: [{ label: 'None', value: 'none' }, { label: 'Linear', value: 'linear' }, { label: 'Cubic', value: 'cubic' }, { label: 'LoHalo', value: 'lohalo' }, { label: 'NoHalo', value: 'nohalo' }] },
      { key: 'clipping', label: 'Clipping', type: 'select', options: [{ label: 'Adjust', value: 'adjust' }, { label: 'Clip', value: 'clip' }, { label: 'Crop to Result', value: 'crop' }, { label: 'Crop with Aspect', value: 'crop-aspect' }] },
    ] },
  { id: 'handle-transform', label: 'Handle Transform', group: 3, shortcut: 'Shift+L', icon: 'CornerUpLeft', cursor: 'crosshair', requiresLayer: true,
    defaults: { handles: 4, interpolation: 'cubic', clipping: 'adjust' }, options: [
      { key: 'handles', label: 'Handle Count', type: 'select', options: [{ label: '4 Corners', value: 4 }, { label: '8 Handles', value: 8 }] },
      { key: 'interpolation', label: 'Interpolation', type: 'select', hint: 'LoHalo/NoHalo map to bicubic (best available resampler)', options: [{ label: 'None', value: 'none' }, { label: 'Linear', value: 'linear' }, { label: 'Cubic', value: 'cubic' }, { label: 'LoHalo', value: 'lohalo' }, { label: 'NoHalo', value: 'nohalo' }] },
      { key: 'clipping', label: 'Clipping', type: 'select', options: [{ label: 'Adjust', value: 'adjust' }, { label: 'Clip', value: 'clip' }, { label: 'Crop to Result', value: 'crop' }, { label: 'Crop with Aspect', value: 'crop-aspect' }] },
    ] },
  { id: 'flip', label: 'Flip', group: 3, shortcut: 'Shift+F', icon: 'FlipHorizontal2', cursor: 'crosshair', requiresLayer: true,
    defaults: { direction: 'horizontal', centerX: 50, centerY: 50 }, options: [
      { key: 'direction', label: 'Direction', type: 'select', options: [{ label: 'Horizontal', value: 'horizontal' }, { label: 'Vertical', value: 'vertical' }] },
      { key: 'centerX', label: 'Center X', type: 'number', min: 0, max: 100, step: 1, unit: '%' },
      { key: 'centerY', label: 'Center Y', type: 'number', min: 0, max: 100, step: 1, unit: '%' },
    ] },
  { id: 'cage-transform', label: 'Cage Transform', group: 3, shortcut: 'Shift+C', icon: 'Grid', cursor: 'crosshair', requiresLayer: true,
    defaults: { rows: 4, cols: 4, interpolation: 'cubic', clipping: 'adjust' }, options: [
      { key: 'rows', label: 'Rows', type: 'slider', min: 2, max: 10, step: 1 },
      { key: 'cols', label: 'Columns', type: 'slider', min: 2, max: 10, step: 1 },
      { key: 'interpolation', label: 'Interpolation', type: 'select', hint: 'LoHalo/NoHalo map to bicubic (best available resampler)', options: [{ label: 'None', value: 'none' }, { label: 'Linear', value: 'linear' }, { label: 'Cubic', value: 'cubic' }, { label: 'LoHalo', value: 'lohalo' }, { label: 'NoHalo', value: 'nohalo' }] },
      { key: 'clipping', label: 'Clipping', type: 'select', options: [{ label: 'Adjust', value: 'adjust' }, { label: 'Clip', value: 'clip' }, { label: 'Crop to Result', value: 'crop' }, { label: 'Crop with Aspect', value: 'crop-aspect' }] },
    ] },
  { id: 'warp-transform', label: 'Warp Transform', group: 3, shortcut: 'Shift+W', icon: 'Waves', cursor: 'crosshair', requiresLayer: true,
    defaults: { gridSize: 4, interpolation: 'cubic', clipping: 'adjust' }, options: [
      { key: 'gridSize', label: 'Grid Size', type: 'slider', min: 2, max: 12, step: 1 },
      { key: 'interpolation', label: 'Interpolation', type: 'select', hint: 'LoHalo/NoHalo map to bicubic (best available resampler)', options: [{ label: 'None', value: 'none' }, { label: 'Linear', value: 'linear' }, { label: 'Cubic', value: 'cubic' }, { label: 'LoHalo', value: 'lohalo' }, { label: 'NoHalo', value: 'nohalo' }] },
      { key: 'clipping', label: 'Clipping', type: 'select', options: [{ label: 'Adjust', value: 'adjust' }, { label: 'Clip', value: 'clip' }, { label: 'Crop to Result', value: 'crop' }, { label: 'Crop with Aspect', value: 'crop-aspect' }] },
    ] },
  { id: 'scissors-select', label: 'Scissors Select', group: 1, shortcut: 'I', icon: 'Scissors', cursor: 'crosshair', requiresLayer: true,
    defaults: { mode: 'new', feather: 0, antiAlias: true, interactive: true }, options: [
      { key: 'mode', label: 'Mode', type: 'select', options: [{ label: 'New', value: 'new' }, { label: 'Add', value: 'add' }, { label: 'Subtract', value: 'subtract' }, { label: 'Intersect', value: 'intersect' }] },
      { key: 'feather', label: 'Feather', type: 'slider', min: 0, max: 250, step: 1, unit: 'px' },
      { key: 'antiAlias', label: 'Anti-alias', type: 'toggle' },
      { key: 'interactive', label: 'Interactive Boundary', type: 'toggle', hint: 'Update the selection boundary in real-time while placing control nodes' },
      selectMaskCtl,
    ] },
  { id: 'foreground-select', label: 'Foreground Select', group: 1, shortcut: 'G', icon: 'User', cursor: 'crosshair', requiresLayer: true,
    defaults: { mode: 'new', feather: 0, drawForeground: true, drawBackground: true, strokeWidth: 5, refinementIterations: 1, previewColor: '#ff0000' }, options: [
      { key: 'mode', label: 'Mode', type: 'select', options: [{ label: 'New', value: 'new' }, { label: 'Add', value: 'add' }, { label: 'Subtract', value: 'subtract' }, { label: 'Intersect', value: 'intersect' }] },
      { key: 'feather', label: 'Feather', type: 'slider', min: 0, max: 250, step: 1, unit: 'px', hint: 'Softens the final selection mask after graph-cut classification and edge reconstruction' },
      { key: 'drawForeground', label: 'Draw Foreground', type: 'toggle', hint: 'Show red foreground scribbles. Paint inside the object to force those pixels into the selection' },
      { key: 'drawBackground', label: 'Draw Background', type: 'toggle', hint: 'Show cyan background scribbles. Hold Alt or Ctrl while painting to force those pixels out of the selection' },
      { key: 'strokeWidth', label: 'Stroke Width', type: 'slider', min: 1, max: 50, step: 1, unit: 'px', hint: 'Controls the visible scribble width and the hard seed area used by segmentation' },
      { key: 'refinementIterations', label: 'Model Refinement Passes', type: 'slider', min: 1, max: 5, step: 1, unit: 'passes', hint: 'Repeat foreground/background colour-model fitting after the first graph cut. More passes may help some images but can drift on others; 1 is the quality-first default.' },
      { key: 'previewColor', label: 'Preview Color', type: 'color', hint: 'Colour of the foreground seed marks and selection preview' },
      selectMaskCtl,
    ] },

  // group 2 — color picker (standalone button — always visible in the toolbar)

  // group 3 — crop / measure

  // group 4 — painting (GIMP-style symmetry painting + dynamics + procedural tip library)
  { id: 'brush', label: 'Brush', group: 5, shortcut: 'B', icon: 'Brush', cursor: 'none', requiresLayer: true, defaults: { size: 40, hardness: 80, opacity: 100, flow: 100, spacing: 15, blendMode: 'normal', tip: 'round-soft', angle: 0, angleFollow: false, tiltAngle: false, tiltRoundness: false, twistAngle: false, roundness: 100, jitter: 0, smoothing: 0, symmetry: 'off', mandalaCount: 6, scatter: 0, scatterBothAxes: true, count: 1, countJitter: 0, fade: 0, airbrush: false, dynamics: 'off', stampId: null, pressureFlow: true, pressureOpacity: false, pressureSize: false, sizeJitter: 0, minDiameter: 25, angleJitter: 0, roundnessJitter: 0, minRoundness: 25, opacityJitter: 0, flowJitter: 0, textureEnabled: false, texture: 'canvas', textureScale: 100, textureDepth: 45, textureInvert: false, dualBrush: false, dualTip: 'round-hard', dualSize: 65, dualAngle: 0, colorDynamics: false, colorDynamicsJitter: 0, colorDynamicsPurity: 100, transfer: false, transferScale: 60, transferSmoothness: 50, buildUp: false, wetEdges: false, wetEdgesStrength: 60, smoothingMode: 'lazy', pose: 'off' }, options: [...brushCtls, { key: 'blendMode', label: 'Mode', type: 'select', options: paintBlendOptions }, { key: 'pressureSize', label: 'Pen Pressure → Size', type: 'toggle' }, { key: 'pressureOpacity', label: 'Pen Pressure → Opacity', type: 'toggle' }, { key: 'pressureFlow', label: 'Pen Pressure → Flow', type: 'toggle' }, { key: 'sizeJitter', label: 'Size Jitter', type: 'slider', min: 0, max: 100, step: 1, unit: '%' }, { key: 'minDiameter', label: 'Minimum Diameter', type: 'slider', min: 1, max: 100, step: 1, unit: '%' }, { key: 'tip', label: 'Tip', type: 'select', options: tipSelectOptions }, { key: 'angle', label: 'Angle', type: 'angle', min: 0, max: 360, step: 1, unit: '°', hint: 'Tip rotation (rotatable tips)' }, { key: 'angleJitter', label: 'Angle Jitter', type: 'slider', min: 0, max: 100, step: 1, unit: '%' }, { key: 'roundness', label: 'Roundness', type: 'slider', min: 10, max: 100, step: 1, unit: '%', hint: 'Calligraphy nib squash' }, { key: 'roundnessJitter', label: 'Roundness Jitter', type: 'slider', min: 0, max: 100, step: 1, unit: '%' }, { key: 'minRoundness', label: 'Minimum Roundness', type: 'slider', min: 1, max: 100, step: 1, unit: '%' }, { key: 'angleFollow', label: 'Follow', type: 'toggle', hint: 'Rotate the tip with the stroke direction' }, { key: 'tiltAngle', label: 'Pen Tilt → Angle', type: 'toggle', hint: 'Rotate supported brush tips with stylus tilt direction' }, { key: 'tiltRoundness', label: 'Pen Tilt → Roundness', type: 'toggle', hint: 'Flatten the nib as the stylus tilts' }, { key: 'twistAngle', label: 'Pen Rotation → Angle', type: 'toggle', hint: 'Use stylus barrel rotation when supported' }, { key: 'pose', label: 'Pose', type: 'select', options: [{ label: 'Off', value: 'off' }, { label: 'Stroke Direction', value: 'direction' }, { label: 'Pen Pressure', value: 'pressure' }], hint: 'Drive the nib pose per dab: Stroke Direction poses the tip along the smoothed travel direction; Pen Pressure flattens the nib with stylus load' }, { key: 'opacityJitter', label: 'Opacity Jitter', type: 'slider', min: 0, max: 100, step: 1, unit: '%' }, { key: 'flowJitter', label: 'Flow Jitter', type: 'slider', min: 0, max: 100, step: 1, unit: '%' }, { key: 'jitter', label: 'Color Jitter', type: 'slider', min: 0, max: 100, step: 1, unit: '%', hint: 'Per-dab color variation' }, { key: 'colorDynamics', label: 'Color Dynamics', type: 'toggle' }, { key: 'colorDynamicsJitter', label: 'Fg-Bg Jitter', type: 'slider', min: 0, max: 100, step: 1, unit: '%', hint: 'Per-dab hue/saturation/brightness jitter between fg and bg' }, { key: 'colorDynamicsPurity', label: 'Purity', type: 'slider', min: 0, max: 100, step: 1, unit: '%' }, { key: 'smoothing', label: 'Smoothing', type: 'slider', min: 0, max: 90, step: 5, unit: '%' }, { key: 'smoothingMode', label: 'Smoothing Mode', type: 'select', options: [{ label: 'Lazy', value: 'lazy' }, { label: 'Pulled String', value: 'pulled-string' }] }, symmetryCtl, mandalaCtl, { key: 'scatter', label: 'Scatter', type: 'slider', min: 0, max: 300, step: 5, unit: '%' }, { key: 'scatterBothAxes', label: 'Scatter Both Axes', type: 'toggle', hint: 'Off scatters perpendicular to the stroke direction' }, { key: 'count', label: 'Count', type: 'slider', min: 1, max: 16, step: 1 }, { key: 'countJitter', label: 'Count Jitter', type: 'slider', min: 0, max: 100, step: 1, unit: '%' }, { key: 'fade', label: 'Fade', type: 'slider', min: 0, max: 600, step: 10, unit: 'px' }, { key: 'airbrush', label: 'Build-up / Airbrush', type: 'toggle' }, { key: 'transfer', label: 'Transfer', type: 'toggle', hint: 'Smooth flow ramp-in at the stroke start and ramp-out at the end' }, { key: 'transferScale', label: 'Transfer Scale', type: 'slider', min: 1, max: 500, step: 1, unit: 'px', hint: 'Distance over which flow ramps in and out' }, { key: 'transferSmoothness', label: 'Transfer Smoothness', type: 'slider', min: 0, max: 100, step: 1, unit: '%' }, { key: 'buildUp', label: 'Build-up', type: 'toggle', hint: 'Opacity accumulates across overlapping dabs within the stroke (watercolor build-up)' }, { key: 'wetEdges', label: 'Wet Edges', type: 'toggle', hint: 'Pigment darkens at stroke edges where the stroke overlaps itself' }, { key: 'wetEdgesStrength', label: 'Wet Edge Strength', type: 'slider', min: 0, max: 100, step: 1, unit: '%' }, { key: 'dynamics', label: 'Legacy Dynamics', type: 'select', options: [{ label: 'Off', value: 'off' }, { label: 'Velocity → Size', value: 'velocity' }, { label: 'Velocity → Opacity', value: 'velocity-opacity' }, { label: 'Pressure → Size', value: 'pressure' }] }, { key: 'textureEnabled', label: 'Texture', type: 'toggle' }, { key: 'texture', label: 'Texture Pattern', type: 'select', options: [{ label: 'Canvas', value: 'canvas' }, { label: 'Paper Grain', value: 'paper' }, { label: 'Noise', value: 'noise' }, { label: 'Dots', value: 'dots' }] }, { key: 'textureScale', label: 'Texture Scale', type: 'slider', min: 25, max: 400, step: 5, unit: '%' }, { key: 'textureDepth', label: 'Texture Depth', type: 'slider', min: 0, max: 100, step: 1, unit: '%' }, { key: 'textureInvert', label: 'Invert Texture', type: 'toggle' }, { key: 'dualBrush', label: 'Dual Brush', type: 'toggle' }, { key: 'dualTip', label: 'Dual Tip', type: 'select', options: tipSelectOptions }, { key: 'dualSize', label: 'Dual Size', type: 'slider', min: 10, max: 200, step: 5, unit: '%' }, { key: 'dualAngle', label: 'Dual Angle', type: 'angle', min: 0, max: 360, step: 1, unit: '°' }] },
  { id: 'pencil', label: 'Pencil', group: 5, shortcut: 'B', icon: 'Pencil', cursor: 'none', requiresLayer: true, defaults: { size: 8, hardness: 100, opacity: 100, flow: 100, spacing: 12, blendMode: 'normal', symmetry: 'off', mandalaCount: 6, autoErase: false, pressureFlow: true, pressureSize: false, minDiameter: 25, smoothing: 0, smoothingMode: 'lazy' }, options: [{ key: 'size', label: 'Size', type: 'slider', min: 1, max: 500, step: 1, unit: 'px' }, { key: 'opacity', label: 'Opacity', type: 'slider', min: 1, max: 100, step: 1, unit: '%' }, { key: 'spacing', label: 'Spacing', type: 'slider', min: 1, max: 200, step: 5, unit: '%' }, { key: 'blendMode', label: 'Mode', type: 'select', options: paintBlendOptions }, { key: 'autoErase', label: 'Auto Erase', type: 'toggle' }, { key: 'pressureFlow', label: 'Pen Pressure → Flow', type: 'toggle' }, { key: 'pressureSize', label: 'Pen Pressure → Size', type: 'toggle' }, { key: 'minDiameter', label: 'Minimum Diameter', type: 'slider', min: 1, max: 100, step: 1, unit: '%' }, { key: 'smoothing', label: 'Stroke Smoothing', type: 'slider', min: 0, max: 90, step: 5, unit: '%', hint: 'Stabilize aliased pencil lines without softening pixel edges' }, { key: 'smoothingMode', label: 'Smoothing Mode', type: 'select', options: [{ label: 'Lazy', value: 'lazy' }, { label: 'Pulled String', value: 'pulled-string' }] }, symmetryCtl, mandalaCtl] },
  { id: 'mixer-brush', label: 'Mixer Brush', group: 5, shortcut: 'B', icon: 'Paintbrush', cursor: 'none', requiresLayer: true, defaults: { size: 55, hardness: 55, wet: 50, load: 50, mix: 50, flow: 60, spacing: 12, sampleAllLayers: true, pressureFlow: true, pressureSize: false, brushActions: null, tip: 'round-soft', angle: 0, roundness: 100, angleFollow: false, tiltAngle: false, tiltRoundness: false, twistAngle: false, bristle: false, bristleCount: 18, bristleLength: 70, bristleStiffness: 65, tiltBristles: true, twistBristles: false, autoClean: false }, options: [
    { key: 'brushActions', label: 'Brush', type: 'custom', customId: 'mixer-brush-actions' },
    { key: 'size', label: 'Size', type: 'slider', min: 2, max: 500, step: 1, unit: 'px' },
    { key: 'hardness', label: 'Hardness', type: 'slider', min: 0, max: 100, step: 1, unit: '%' },
    { key: 'wet', label: 'Wet', type: 'slider', min: 0, max: 100, step: 1, unit: '%' },
    { key: 'load', label: 'Load', type: 'slider', min: 0, max: 100, step: 1, unit: '%' },
    { key: 'mix', label: 'Mix', type: 'slider', min: 0, max: 100, step: 1, unit: '%' },
    { key: 'flow', label: 'Flow', type: 'slider', min: 1, max: 100, step: 1, unit: '%' },
    { key: 'spacing', label: 'Spacing', type: 'slider', min: 1, max: 100, step: 1, unit: '%' },
    { key: 'sampleAllLayers', label: 'Sample All Layers', type: 'toggle' },
    { key: 'pressureFlow', label: 'Pen Pressure → Flow', type: 'toggle' },
    { key: 'pressureSize', label: 'Pen Pressure → Size', type: 'toggle' },
    { key: 'tip', label: 'Tip', type: 'select', options: tipSelectOptions },
    { key: 'angle', label: 'Angle', type: 'angle', min: 0, max: 360, step: 1, unit: '°' },
    { key: 'roundness', label: 'Roundness', type: 'slider', min: 10, max: 100, step: 1, unit: '%' },
    { key: 'angleFollow', label: 'Follow Stroke', type: 'toggle' },
    { key: 'tiltAngle', label: 'Pen Tilt → Angle', type: 'toggle' },
    { key: 'tiltRoundness', label: 'Pen Tilt → Roundness', type: 'toggle' },
    { key: 'twistAngle', label: 'Pen Rotation → Angle', type: 'toggle' },
    { key: 'bristle', label: 'Bristle Brush', type: 'toggle', hint: 'Render separated paint-bearing bristles instead of the selected procedural tip' },
    { key: 'bristleCount', label: 'Bristles', type: 'slider', min: 3, max: 64, step: 1 },
    { key: 'bristleLength', label: 'Bristle Length', type: 'slider', min: 10, max: 180, step: 5, unit: '%' },
    { key: 'bristleStiffness', label: 'Stiffness', type: 'slider', min: 0, max: 100, step: 1, unit: '%' },
    { key: 'tiltBristles', label: 'Pen Tilt → Bristles', type: 'toggle' },
    { key: 'twistBristles', label: 'Pen Rotation → Bristles', type: 'toggle' },
    { key: 'autoClean', label: 'Clean Brush After Stroke', type: 'toggle' },
  ] },
  { id: 'color-replacement', label: 'Color Replacement', group: 5, shortcut: 'B', icon: 'Paintbrush2', cursor: 'none', requiresLayer: true, defaults: { size: 50, hardness: 70, spacing: 15, tolerance: 30, opacity: 100, mode: 'color', perceptual: true, sampling: 'continuous', limits: 'find-edges', pressureSize: false }, options: [
    { key: 'size', label: 'Size', type: 'slider', min: 2, max: 500, step: 1, unit: 'px' },
    { key: 'hardness', label: 'Hardness', type: 'slider', min: 0, max: 100, step: 1, unit: '%' },
    { key: 'spacing', label: 'Spacing', type: 'slider', min: 1, max: 200, step: 5, unit: '%' },
    { key: 'mode', label: 'Mode', type: 'select', options: [{ label: 'Color', value: 'color' }, { label: 'Hue', value: 'hue' }, { label: 'Saturation', value: 'saturation' }, { label: 'Luminosity', value: 'luminosity' }] },
    { key: 'tolerance', label: 'Tolerance', type: 'slider', min: 0, max: 100, step: 1, unit: '%' },
    { key: 'perceptual', label: 'Perceptual Match', type: 'toggle', hint: 'Use Lab color distance for tolerance matching' },
    { key: 'opacity', label: 'Opacity', type: 'slider', min: 1, max: 100, step: 1, unit: '%' },
    { key: 'sampling', label: 'Sampling', type: 'select', options: [{ label: 'Continuous', value: 'continuous' }, { label: 'Once', value: 'once' }, { label: 'Background Swatch', value: 'background' }] },
    { key: 'limits', label: 'Limits', type: 'select', options: [{ label: 'Discontiguous', value: 'discontiguous' }, { label: 'Contiguous', value: 'contiguous' }, { label: 'Find Edges', value: 'find-edges' }] },
    { key: 'pressureSize', label: 'Pen Pressure → Size', type: 'toggle' },
  ] },

  // GIMP-specific paint tools
  { id: 'airbrush', label: 'Airbrush', group: 5, shortcut: 'A', icon: 'SprayCan', cursor: 'none', requiresLayer: true,
    defaults: { size: 40, hardness: 70, opacity: 100, flow: 50, spacing: 15, rate: 50, pressure: true, tip: 'round-soft', angle: 0, roundness: 100 }, options: [
    { key: 'size', label: 'Size', type: 'slider', min: 1, max: 500, step: 1, unit: 'px' },
    { key: 'hardness', label: 'Hardness', type: 'slider', min: 0, max: 100, step: 1, unit: '%' },
    { key: 'opacity', label: 'Opacity', type: 'slider', min: 1, max: 100, step: 1, unit: '%' },
    { key: 'flow', label: 'Flow', type: 'slider', min: 1, max: 100, step: 1, unit: '%' },
    { key: 'spacing', label: 'Spacing', type: 'slider', min: 1, max: 200, step: 5, unit: '%' },
    { key: 'rate', label: 'Rate', type: 'slider', min: 1, max: 100, step: 1, unit: '%', hint: 'Paint application rate per time unit' },
    { key: 'pressure', label: 'Pen Pressure', type: 'toggle' },
    { key: 'tip', label: 'Tip', type: 'select', options: tipSelectOptions },
    { key: 'angle', label: 'Angle', type: 'angle', min: 0, max: 360, step: 1, unit: '°' },
    { key: 'roundness', label: 'Roundness', type: 'slider', min: 10, max: 100, step: 1, unit: '%' },
  ] },
  { id: 'ink', label: 'Ink', group: 5, shortcut: 'K', icon: 'Pen', cursor: 'none', requiresLayer: true, defaults: { size: 20, angle: 0, sensitivity: 0.5, tilt: 0, pressureSize: true, pressureAngle: true }, options: [
    { key: 'size', label: 'Size', type: 'slider', min: 1, max: 200, step: 1, unit: 'px' },
    { key: 'angle', label: 'Angle', type: 'angle', min: 0, max: 360, step: 1, unit: '°' },
    { key: 'sensitivity', label: 'Size Sensitivity', type: 'slider', min: 0, max: 2, step: 0.1, hint: 'How much pen pressure affects nib size' },
    { key: 'tilt', label: 'Tilt', type: 'angle', min: 0, max: 90, step: 1, unit: '°', hint: 'Nib tilt angle for calligraphic effect' },
    { key: 'pressureSize', label: 'Pen Pressure → Size', type: 'toggle' },
    { key: 'pressureAngle', label: 'Pen Pressure → Angle', type: 'toggle' },
  ] },
  { id: 'mypaint-brush', label: 'MyPaint Brush', group: 5, shortcut: 'N', icon: 'Paintbrush', cursor: 'none', requiresLayer: true, defaults: { radius: 20, hardness: 0.5, opacity: 1.0, speed: 1.0, e: 1.0, random: 0.0 }, options: [
    { key: 'radius', label: 'Radius', type: 'slider', min: 1, max: 500, step: 1, unit: 'px' },
    { key: 'hardness', label: 'Hardness', type: 'slider', min: 0, max: 1, step: 0.01 },
    { key: 'opacity', label: 'Opacity', type: 'slider', min: 0, max: 1, step: 0.01 },
    { key: 'speed', label: 'Speed', type: 'slider', min: 0.1, max: 5, step: 0.1 },
    { key: 'e', label: 'E', type: 'slider', min: 0.1, max: 5, step: 0.1 },
    { key: 'random', label: 'Random', type: 'slider', min: 0, max: 1, step: 0.01 },
  ] },

  { id: 'history-brush', label: 'History Brush', group: 5, shortcut: 'Y', icon: 'Brush', cursor: 'none', requiresLayer: true, defaults: { size: 45, hardness: 75, opacity: 100, flow: 100, spacing: 15, source: 'marked', pressureFlow: true, pressureSize: false }, options: [
    { key: 'source', label: 'Source', type: 'select', options: [{ label: 'Marked History Source', value: 'marked' }, { label: 'Previous History State', value: 'previous' }, { label: 'Original State', value: 'original' }] },
    { key: 'size', label: 'Size', type: 'slider', min: 1, max: 500, step: 1, unit: 'px' },
    { key: 'hardness', label: 'Hardness', type: 'slider', min: 0, max: 100, step: 1, unit: '%' },
    { key: 'opacity', label: 'Opacity', type: 'slider', min: 1, max: 100, step: 1, unit: '%' },
    { key: 'flow', label: 'Flow', type: 'slider', min: 1, max: 100, step: 1, unit: '%' },
    { key: 'spacing', label: 'Spacing', type: 'slider', min: 1, max: 200, step: 5, unit: '%' },
    { key: 'pressureFlow', label: 'Pen Pressure → Flow', type: 'toggle' },
    { key: 'pressureSize', label: 'Pen Pressure → Size', type: 'toggle' },
  ] },
  { id: 'art-history-brush', label: 'Art History Brush', group: 5, shortcut: 'Y', icon: 'Brush', cursor: 'none', requiresLayer: true, defaults: { size: 38, opacity: 100, flow: 70, spacing: 18, source: 'marked', style: 'tight-medium', area: 50, tolerance: 0, pressureFlow: true, pressureSize: false, seed: 0 }, options: [
    { key: 'source', label: 'Source', type: 'select', options: [{ label: 'Marked History Source', value: 'marked' }, { label: 'Previous History State', value: 'previous' }, { label: 'Original State', value: 'original' }] },
    { key: 'style', label: 'Style', type: 'select', options: [{ label: 'Tight Short', value: 'tight-short' }, { label: 'Tight Medium', value: 'tight-medium' }, { label: 'Tight Long', value: 'tight-long' }, { label: 'Loose Short', value: 'loose-short' }, { label: 'Loose Medium', value: 'loose-medium' }, { label: 'Loose Long', value: 'loose-long' }, { label: 'Dab', value: 'dab' }, { label: 'Spatter', value: 'spatter' }, { label: 'Curl', value: 'curl' }] },
    { key: 'size', label: 'Brush Size', type: 'slider', min: 2, max: 300, step: 1, unit: 'px' },
    { key: 'area', label: 'Area', type: 'slider', min: 1, max: 200, step: 1, unit: '%' },
    { key: 'tolerance', label: 'Tolerance', type: 'slider', min: 0, max: 100, step: 1, unit: '%' },
    { key: 'opacity', label: 'Opacity', type: 'slider', min: 1, max: 100, step: 1, unit: '%' },
    { key: 'flow', label: 'Flow', type: 'slider', min: 1, max: 100, step: 1, unit: '%' },
    { key: 'spacing', label: 'Spacing', type: 'slider', min: 1, max: 200, step: 5, unit: '%' },
    { key: 'pressureFlow', label: 'Pen Pressure → Flow', type: 'toggle' },
    { key: 'pressureSize', label: 'Pen Pressure → Size', type: 'toggle' },
    { key: 'seed', label: 'Random Seed', type: 'number', min: 0, max: 2147483647, step: 1, hint: '0 = new random stroke; a fixed value reproduces the same painterly mark sequence' },
  ] },

  { id: 'eraser', label: 'Eraser', group: 5, shortcut: 'E', icon: 'Eraser', cursor: 'none', requiresLayer: true, defaults: { size: 40, hardness: 70, opacity: 100, flow: 100, spacing: 15, tip: 'round-soft', angle: 0, angleFollow: false, tiltAngle: false, tiltRoundness: false, twistAngle: false, roundness: 100, symmetry: 'off', mandalaCount: 6, mode: 'brush', eraseToHistory: false, pressure: true, pressureSize: false, sizeJitter: 0, minDiameter: 25, angleJitter: 0, roundnessJitter: 0, minRoundness: 25, flowJitter: 0 }, options: [{ key: 'mode', label: 'Mode', type: 'select', options: [{ label: 'Brush', value: 'brush' }, { label: 'Pencil', value: 'pencil' }, { label: 'Block', value: 'block' }] }, { key: 'eraseToHistory', label: 'Erase to History', type: 'toggle', hint: 'Restore pixels from the source marker in the History panel instead of making them transparent' }, ...brushCtls, { key: 'pressure', label: 'Pen Pressure → Flow', type: 'toggle' }, { key: 'pressureSize', label: 'Pen Pressure → Size', type: 'toggle' }, { key: 'sizeJitter', label: 'Size Jitter', type: 'slider', min: 0, max: 100, step: 1, unit: '%' }, { key: 'minDiameter', label: 'Minimum Diameter', type: 'slider', min: 1, max: 100, step: 1, unit: '%' }, { key: 'tip', label: 'Tip', type: 'select', options: eraserTipSelectOptions }, { key: 'angle', label: 'Angle', type: 'angle', min: 0, max: 360, step: 1, unit: '°', hint: 'Tip rotation (rotatable tips)' }, { key: 'angleJitter', label: 'Angle Jitter', type: 'slider', min: 0, max: 100, step: 1, unit: '%' }, { key: 'roundness', label: 'Roundness', type: 'slider', min: 10, max: 100, step: 1, unit: '%', hint: 'Calligraphy nib squash' }, { key: 'roundnessJitter', label: 'Roundness Jitter', type: 'slider', min: 0, max: 100, step: 1, unit: '%' }, { key: 'minRoundness', label: 'Minimum Roundness', type: 'slider', min: 1, max: 100, step: 1, unit: '%' }, { key: 'angleFollow', label: 'Follow', type: 'toggle', hint: 'Rotate the tip with the stroke direction' }, { key: 'tiltAngle', label: 'Pen Tilt → Angle', type: 'toggle' }, { key: 'tiltRoundness', label: 'Pen Tilt → Roundness', type: 'toggle' }, { key: 'twistAngle', label: 'Pen Rotation → Angle', type: 'toggle' }, { key: 'flowJitter', label: 'Flow Jitter', type: 'slider', min: 0, max: 100, step: 1, unit: '%' }, symmetryCtl, mandalaCtl] },
  { id: 'background-eraser', label: 'Background Eraser', group: 5, shortcut: 'E', icon: 'Eraser', cursor: 'none', requiresLayer: true, defaults: { size: 50, hardness: 70, spacing: 18, tolerance: 30, sampling: 'continuous', limits: 'find-edges', protectForeground: false, decontaminate: 35, pressureSize: false }, options: [
    { key: 'size', label: 'Size', type: 'slider', min: 4, max: 500, step: 1, unit: 'px' },
    { key: 'hardness', label: 'Hardness', type: 'slider', min: 0, max: 100, step: 1, unit: '%' },
    { key: 'spacing', label: 'Spacing', type: 'slider', min: 1, max: 200, step: 5, unit: '%' },
    { key: 'tolerance', label: 'Tolerance', type: 'slider', min: 0, max: 100, step: 1, unit: '%' },
    { key: 'sampling', label: 'Sampling', type: 'select', options: [{ label: 'Continuous', value: 'continuous' }, { label: 'Once', value: 'once' }, { label: 'Background Swatch', value: 'background' }] },
    { key: 'limits', label: 'Limits', type: 'select', options: [{ label: 'Contiguous', value: 'contiguous' }, { label: 'Discontiguous', value: 'discontiguous' }, { label: 'Find Edges', value: 'find-edges' }] },
    { key: 'protectForeground', label: 'Protect Foreground Color', type: 'toggle' },
    { key: 'decontaminate', label: 'Edge Decontaminate', type: 'slider', min: 0, max: 100, step: 1, unit: '%', hint: 'Pull surviving fringe colors away from the sampled background toward nearby foreground colors' },
    { key: 'pressureSize', label: 'Pen Pressure → Size', type: 'toggle' },
  ] },

  // group 5 — retouching
  // Magic Eraser is tonal pixel cleanup (retouching), not painting, so it
  // rides with the retouching family (group 6) rather than painting (group 5).
  { id: 'magic-eraser', label: 'Magic Eraser', group: 6, shortcut: 'E', icon: 'WandSparkles', cursor: 'crosshair', requiresLayer: true, defaults: { tolerance: 32, opacity: 100, contiguous: true, antiAlias: true, sampleAllLayers: false, sampleRadius: 0, edgeAware: 20, decontaminate: 35, exactPixels: false, output: 'pixels' }, options: [
    { key: 'output', label: 'Output', type: 'select', options: [{ label: 'Erase Pixels', value: 'pixels' }, { label: 'Layer Mask', value: 'mask' }], hint: 'Layer Mask hides the matched region non-destructively' },
    { key: 'tolerance', label: 'Tolerance', type: 'slider', min: 0, max: 100, step: 1, unit: '%' },
    { key: 'opacity', label: 'Opacity', type: 'slider', min: 1, max: 100, step: 1, unit: '%' },
    { key: 'contiguous', label: 'Contiguous', type: 'toggle' },
    { key: 'antiAlias', label: 'Anti-alias', type: 'toggle' },
    { key: 'sampleAllLayers', label: 'Sample All Layers', type: 'toggle', hint: 'Use the visible composite to decide what matches, but erase only the active layer' },
    { key: 'sampleRadius', label: 'Sample', type: 'select', options: [{ label: 'Point', value: 0 }, { label: '3 × 3 Average', value: 1 }, { label: '5 × 5 Average', value: 2 }] },
    { key: 'edgeAware', label: 'Edge Protection', type: 'slider', min: 0, max: 100, step: 1, unit: '%' },
    { key: 'decontaminate', label: 'Edge Decontaminate', type: 'slider', min: 0, max: 100, step: 1, unit: '%', hint: 'For pixel output, reduce background-color spill on surviving anti-aliased edge pixels' },
    { key: 'exactPixels', label: 'Pixel Exact', type: 'toggle', hint: 'Hard RGBA matching for sprites/icons' },
  ]},
  { id: 'clone-stamp', label: 'Clone Stamp', group: 6, shortcut: 'S', icon: 'Stamp', cursor: 'none', requiresLayer: true, defaults: { size: 60, hardness: 70, opacity: 100, flow: 100, spacing: 15, blendMode: 'normal', brushAngle: 0, brushRoundness: 100, pressureSize: false, pressureOpacity: true, sourceSlot: 1, aligned: true, mirrored: false, rotate: 0, scale: 100, sourceTransforms: { 1: { rotate: 0, scale: 100, mirrored: false, showOverlay: true, overlayOpacity: 50, overlayAutoHide: true, overlayInvert: false }, 2: { rotate: 0, scale: 100, mirrored: false, showOverlay: true, overlayOpacity: 50, overlayAutoHide: true, overlayInvert: false }, 3: { rotate: 0, scale: 100, mirrored: false, showOverlay: true, overlayOpacity: 50, overlayAutoHide: true, overlayInvert: false }, 4: { rotate: 0, scale: 100, mirrored: false, showOverlay: true, overlayOpacity: 50, overlayAutoHide: true, overlayInvert: false }, 5: { rotate: 0, scale: 100, mirrored: false, showOverlay: true, overlayOpacity: 50, overlayAutoHide: true, overlayInvert: false } }, sample: 'layer', showOverlay: true, overlayOpacity: 50, overlayAutoHide: true, overlayClipped: true, overlayBlend: 'normal', overlayInvert: false }, options: [{ key: 'sourceSlot', label: 'Source', type: 'select', options: [{ label: '#1', value: 1 }, { label: '#2', value: 2 }, { label: '#3', value: 3 }, { label: '#4', value: 4 }, { label: '#5', value: 5 }], hint: 'Five independent Clone Source slots' }, ...brushCtls, { key: 'blendMode', label: 'Mode', type: 'select', options: paintBlendOptions }, { key: 'brushAngle', label: 'Brush Angle', type: 'angle', min: 0, max: 360, step: 1, unit: '°' }, { key: 'brushRoundness', label: 'Brush Roundness', type: 'slider', min: 5, max: 100, step: 1, unit: '%' }, { key: 'pressureSize', label: 'Pen Pressure → Size', type: 'toggle' }, { key: 'pressureOpacity', label: 'Pen Pressure → Opacity', type: 'toggle' }, { key: 'sample', label: 'Sample', type: 'select', options: [{ label: 'Current Layer', value: 'layer' }, { label: 'Current & Below', value: 'current-below' }, { label: 'All Layers', value: 'composite' }] }, { key: 'ignoreAdjustments', label: 'Ignore Adjustment Layers', type: 'toggle' }, { key: 'aligned', label: 'Aligned', type: 'toggle' }, { key: 'mirrored', label: 'Mirrored', type: 'toggle' }, { key: 'rotate', label: 'Rotate', type: 'angle' }, { key: 'scale', label: 'Source Scale', type: 'slider', min: 25, max: 400, step: 1, unit: '%' }, { key: 'showOverlay', label: 'Show Overlay', type: 'toggle' }, { key: 'overlayOpacity', label: 'Overlay Opacity', type: 'slider', min: 0, max: 100, step: 1, unit: '%' }, { key: 'overlayAutoHide', label: 'Auto Hide Overlay', type: 'toggle' }, { key: 'overlayClipped', label: 'Clipped', type: 'toggle', hint: 'Clip the source overlay to the brush outline' }, { key: 'overlayBlend', label: 'Overlay Blend', type: 'select', options: [{ label: 'Normal', value: 'normal' }, { label: 'Darken', value: 'darken' }, { label: 'Lighten', value: 'lighten' }, { label: 'Difference', value: 'difference' }] }, { key: 'overlayInvert', label: 'Invert Overlay', type: 'toggle' }] },  { id: 'pattern-stamp', label: 'Pattern Stamp', group: 6, shortcut: 'S', icon: 'Stamp', cursor: 'none', requiresLayer: true, defaults: { size: 60, hardness: 70, opacity: 100, flow: 100, spacing: 15, blendMode: 'normal', pattern: 'checker', patternScale: 100, patternOffsetX: 0, patternOffsetY: 0, aligned: true, impressionist: false, impressionistStroke: 55, impressionistScatter: 45, pressureFlow: true, pressureSize: false }, options: [
    ...brushCtls,
    { key: 'blendMode', label: 'Mode', type: 'select', options: paintBlendOptions },
    { key: 'pattern', label: 'Pattern', type: 'select', options: [{ label: 'Checker', value: 'checker' }, { label: 'Diagonal Stripes', value: 'diagonal' }, { label: 'Dots', value: 'dots' }, { label: 'Grid', value: 'grid' }] },
    { key: 'patternScale', label: 'Pattern Scale', type: 'slider', min: 25, max: 400, step: 5, unit: '%' },
    { key: 'patternOffsetX', label: 'Pattern X', type: 'number', min: -10000, max: 10000, step: 1, unit: 'px' },
    { key: 'patternOffsetY', label: 'Pattern Y', type: 'number', min: -10000, max: 10000, step: 1, unit: 'px' },
    { key: 'aligned', label: 'Aligned', type: 'toggle', hint: 'Keep the pattern phase locked across separate strokes' },
    { key: 'impressionist', label: 'Impressionist', type: 'toggle', hint: 'Paint loose color-sampled strokes instead of literal pattern pixels' },
    { key: 'impressionistStroke', label: 'Stroke Length', type: 'slider', min: 10, max: 150, step: 5, unit: '%' },
    { key: 'impressionistScatter', label: 'Stroke Scatter', type: 'slider', min: 0, max: 100, step: 5, unit: '%' },
    { key: 'pressureFlow', label: 'Pen Pressure → Flow', type: 'toggle' },
    { key: 'pressureSize', label: 'Pen Pressure → Size', type: 'toggle' },
  ] },

  { id: 'healing-brush', label: 'Healing Brush', group: 6, shortcut: 'J', icon: 'Bandage', cursor: 'none', requiresLayer: true, defaults: { size: 40, hardness: 60, opacity: 100, flow: 100, spacing: 15, blendMode: 'normal', brushAngle: 0, brushRoundness: 100, pressureSize: false, source: 'sampled', aligned: true, sample: 'layer', ignoreAdjustments: false, pattern: 'checker', patternScale: 100, patternOffsetX: 0, patternOffsetY: 0, diffusion: 5, pressure: true, mirrored: false, rotate: 0, scale: 100 }, options: [...brushCtls, { key: 'blendMode', label: 'Mode', type: 'select', options: paintBlendOptions }, { key: 'brushAngle', label: 'Brush Angle', type: 'angle', min: 0, max: 360, step: 1, unit: '°' }, { key: 'brushRoundness', label: 'Brush Roundness', type: 'slider', min: 5, max: 100, step: 1, unit: '%' }, { key: 'pressureSize', label: 'Pen Pressure → Size', type: 'toggle' }, { key: 'source', label: 'Source', type: 'select', options: [{ label: 'Sampled', value: 'sampled' }, { label: 'Pattern', value: 'pattern' }] }, { key: 'sample', label: 'Sample', type: 'select', options: [{ label: 'Current Layer', value: 'layer' }, { label: 'Current & Below', value: 'current-below' }, { label: 'All Layers', value: 'composite' }] }, { key: 'ignoreAdjustments', label: 'Ignore Adjustment Layers', type: 'toggle' }, { key: 'pattern', label: 'Pattern', type: 'select', options: [{ label: 'Checker', value: 'checker' }, { label: 'Diagonal Stripes', value: 'diagonal' }, { label: 'Dots', value: 'dots' }, { label: 'Grid', value: 'grid' }] }, { key: 'patternScale', label: 'Pattern Scale', type: 'slider', min: 25, max: 400, step: 5, unit: '%' }, { key: 'patternOffsetX', label: 'Pattern X', type: 'number', min: -10000, max: 10000, step: 1, unit: 'px' }, { key: 'patternOffsetY', label: 'Pattern Y', type: 'number', min: -10000, max: 10000, step: 1, unit: 'px' }, { key: 'aligned', label: 'Aligned', type: 'toggle' }, { key: 'diffusion', label: 'Diffusion', type: 'slider', min: 1, max: 7, step: 1 }, { key: 'pressure', label: 'Pen Pressure', type: 'toggle' }, { key: 'mirrored', label: 'Mirrored', type: 'toggle' }, { key: 'rotate', label: 'Source Rotate', type: 'angle' }, { key: 'scale', label: 'Source Scale', type: 'slider', min: 25, max: 400, step: 1, unit: '%' }] },
  { id: 'remove', label: 'Remove Tool', group: 6, shortcut: 'J', icon: 'Eraser', cursor: 'none', requiresLayer: false, defaults: { size: 40, hardness: 75, spacing: 15, expand: 4, feather: 1, sampleAllLayers: true }, options: [{ key: 'size', label: 'Brush Size', type: 'slider', min: 4, max: 500, step: 1, unit: 'px' }, { key: 'hardness', label: 'Hardness', type: 'slider', min: 0, max: 100, step: 1, unit: '%' }, { key: 'spacing', label: 'Spacing', type: 'slider', min: 1, max: 100, step: 1, unit: '%' }, { key: 'expand', label: 'Mask Expansion', type: 'slider', min: 0, max: 32, step: 1, unit: 'px', hint: 'Expands the removal mask to cover object edges' }, { key: 'feather', label: 'Edge Feather', type: 'slider', min: 0, max: 16, step: 1, unit: 'px' }, { key: 'sampleAllLayers', label: 'Sample All Layers', type: 'toggle', hint: 'Reconstruct from the visible composite; output is always a separate editable layer' }] },
  { id: 'spot-healing', label: 'Spot Healing', group: 6, shortcut: 'J', icon: 'Sparkles', cursor: 'none', requiresLayer: true, defaults: { size: 40, hardness: 60, spacing: 25, angle: 0, roundness: 100, type: 'content-aware', provider: 'local', structure: 5, color: 5, sampleAllLayers: false, output: 'current' }, options: [{ key: 'size', label: 'Size', type: 'slider', min: 4, max: 300, step: 1, unit: 'px' }, { key: 'hardness', label: 'Hardness', type: 'slider', min: 0, max: 100, step: 1, unit: '%' }, { key: 'spacing', label: 'Spacing', type: 'slider', min: 1, max: 200, step: 1, unit: '%' }, { key: 'angle', label: 'Angle', type: 'angle', min: 0, max: 360, step: 1, unit: '°' }, { key: 'roundness', label: 'Roundness', type: 'slider', min: 5, max: 100, step: 1, unit: '%' }, { key: 'type', label: 'Type', type: 'select', options: [{ label: 'Content-Aware', value: 'content-aware' }, { label: 'Create Texture', value: 'texture' }, { label: 'Proximity Match', value: 'proximity' }] }, { key: 'provider', label: 'Content-Aware Provider', type: 'select', options: [{ label: 'Built-in Local', value: 'local' }, { label: 'ComfyUI Inpaint', value: 'comfyui' }], hint: 'Used by Content-Aware mode; ComfyUI falls back to the built-in local healer if unavailable' }, { key: 'structure', label: 'Structure', type: 'slider', min: 1, max: 7, step: 1, hint: 'Higher values preserve the painted footprint more tightly' }, { key: 'color', label: 'Color', type: 'slider', min: 0, max: 10, step: 1, hint: 'Blend healed low-frequency color and lighting into the surroundings' }, { key: 'sampleAllLayers', label: 'Sample All Layers', type: 'toggle' }, { key: 'output', label: 'Output', type: 'select', options: [{ label: 'Current Layer', value: 'current' }, { label: 'New Layer', value: 'new' }], hint: 'Heal non-destructively onto a new layer' }] },
  { id: 'patch', label: 'Patch', group: 6, shortcut: 'J', icon: 'Spline', cursor: 'crosshair', requiresLayer: true, defaults: { mode: 'new', direction: 'source', heal: 'content-aware', transparent: false, structure: 5, color: 5, pattern: 'checker', patternScale: 100, patternOffsetX: 0, patternOffsetY: 0, diffusion: 5, sampleAllLayers: false }, options: [selMode, { key: 'direction', label: 'Patch Mode', type: 'select', options: [{ label: 'Source', value: 'source' }, { label: 'Destination', value: 'destination' }], hint: 'Source: select damage and drag to good pixels · Destination: select good pixels and drag them over damage' }, { key: 'heal', label: 'Patch', type: 'select', options: [{ label: 'Content-Aware', value: 'content-aware' }, { label: 'Normal', value: 'texture' }, { label: 'Use Pattern', value: 'pattern' }] }, { key: 'transparent', label: 'Transparent', type: 'toggle', hint: 'Preserve source transparency while applying a Normal patch' }, { key: 'structure', label: 'Structure', type: 'slider', min: 1, max: 7, step: 1 }, { key: 'color', label: 'Color', type: 'slider', min: 0, max: 10, step: 1 }, { key: 'pattern', label: 'Pattern', type: 'select', options: [{ label: 'Checker', value: 'checker' }, { label: 'Diagonal Stripes', value: 'diagonal' }, { label: 'Dots', value: 'dots' }, { label: 'Grid', value: 'grid' }] }, { key: 'patternScale', label: 'Pattern Scale', type: 'slider', min: 25, max: 400, step: 5, unit: '%' }, { key: 'patternOffsetX', label: 'Pattern X', type: 'number', min: -10000, max: 10000, step: 1, unit: 'px' }, { key: 'patternOffsetY', label: 'Pattern Y', type: 'number', min: -10000, max: 10000, step: 1, unit: 'px' }, { key: 'diffusion', label: 'Diffusion', type: 'slider', min: 1, max: 7, step: 1 }, { key: 'sampleAllLayers', label: 'Sample All Layers', type: 'toggle' }] },  { id: 'content-aware-move', label: 'Content-Aware Move', group: 6, shortcut: 'J', icon: 'Move3d', cursor: 'crosshair', requiresLayer: true, defaults: { mode: 'move', structure: 5, color: 5, sampleAllLayers: false, transformOnDrop: false, output: 'current' }, options: [
    { key: 'mode', label: 'Mode', type: 'select', options: [{ label: 'Move', value: 'move' }, { label: 'Extend', value: 'extend' }], hint: 'Move heals the source region; Extend leaves the source intact' },
    { key: 'structure', label: 'Structure', type: 'slider', min: 1, max: 7, step: 1 },
    { key: 'color', label: 'Color', type: 'slider', min: 0, max: 10, step: 1 },
    { key: 'sampleAllLayers', label: 'Sample All Layers', type: 'toggle', hint: 'Sample the moved subject from the visible composite but write only to the active layer/result layer' },
    { key: 'transformOnDrop', label: 'Transform On Drop', type: 'toggle', hint: 'After moving, resize/rotate the subject before Content-Aware blending. Enter applies; Escape cancels.' },
    { key: 'output', label: 'Output', type: 'select', options: [{ label: 'Current Layer', value: 'current' }, { label: 'New Layer', value: 'new' }], hint: 'New Layer preserves the original layer hidden beneath the result' },
  ] },

  { id: 'red-eye', label: 'Red Eye', group: 6, shortcut: 'J', icon: 'Eye', cursor: 'crosshair', requiresLayer: true, defaults: { size: 60, darken: 50, threshold: 25 }, options: [
    { key: 'size', label: 'Pupil Size', type: 'slider', min: 8, max: 300, step: 1, unit: 'px' },
    { key: 'darken', label: 'Darken Amount', type: 'slider', min: 0, max: 100, step: 1, unit: '%' },
    { key: 'threshold', label: 'Red Threshold', type: 'slider', min: 0, max: 100, step: 1, unit: '%' },
  ] },
  { id: 'blur', label: 'Blur', group: 6, shortcut: 'R', icon: 'Droplets', cursor: 'none', requiresLayer: true, defaults: { size: 60, hardness: 60, strength: 60, protectEdges: false, edgeThreshold: 35, pressure: true, sampleAllLayers: false, output: 'current', tip: 'round-soft', angle: 0, roundness: 100, tiltAngle: false, tiltRoundness: false, twistAngle: false }, options: [{ key: 'size', label: 'Size', type: 'slider', min: 4, max: 400, step: 1, unit: 'px' }, { key: 'hardness', label: 'Hardness', type: 'slider', min: 0, max: 100, step: 1, unit: '%' }, ...retouchTipCtls, { key: 'strength', label: 'Strength', type: 'slider', min: 1, max: 100, step: 1, unit: '%' }, { key: 'protectEdges', label: 'Protect Edges', type: 'toggle', hint: 'Reduce blur across strong luminance edges while still smoothing within surfaces' }, { key: 'edgeThreshold', label: 'Edge Threshold', type: 'slider', min: 1, max: 100, step: 1, unit: '%', hint: 'Lower values protect more edges; higher values allow more smoothing across them' }, { key: 'pressure', label: 'Pen Pressure', type: 'toggle' }, { key: 'sampleAllLayers', label: 'Sample All Layers', type: 'toggle', hint: 'Used for non-destructive New Layer output' }, { key: 'output', label: 'Output', type: 'select', options: [{ label: 'Current Layer', value: 'current' }, { label: 'New Layer', value: 'new' }] }] },
  { id: 'sharpen', label: 'Sharpen', group: 6, shortcut: 'R', icon: 'Zap', cursor: 'none', requiresLayer: true, defaults: { size: 60, hardness: 60, strength: 50, threshold: 2, protectDetail: true, reduceNoise: 10, pressure: true, sampleAllLayers: false, output: 'current', tip: 'round-soft', angle: 0, roundness: 100, tiltAngle: false, tiltRoundness: false, twistAngle: false }, options: [{ key: 'size', label: 'Size', type: 'slider', min: 4, max: 400, step: 1, unit: 'px' }, { key: 'hardness', label: 'Hardness', type: 'slider', min: 0, max: 100, step: 1, unit: '%' }, ...retouchTipCtls, { key: 'strength', label: 'Strength', type: 'slider', min: 1, max: 100, step: 1, unit: '%' }, { key: 'threshold', label: 'Threshold', type: 'slider', min: 0, max: 50, step: 1 }, { key: 'protectDetail', label: 'Protect Detail', type: 'toggle', hint: 'Limit halos in flat areas while retaining strong edge detail' }, { key: 'reduceNoise', label: 'Reduce Noise', type: 'slider', min: 0, max: 100, step: 1, unit: '%' }, { key: 'pressure', label: 'Pen Pressure', type: 'toggle' }, { key: 'sampleAllLayers', label: 'Sample All Layers', type: 'toggle', hint: 'Used for non-destructive New Layer output' }, { key: 'output', label: 'Output', type: 'select', options: [{ label: 'Current Layer', value: 'current' }, { label: 'New Layer', value: 'new' }] }] },
  { id: 'smudge', label: 'Smudge', group: 6, shortcut: 'R', icon: 'Fingerprint', cursor: 'none', requiresLayer: true, defaults: { size: 50, hardness: 70, strength: 60, sampleAllLayers: false, fingerPainting: false, pressureStrength: true, pressureSize: false, output: 'current', tip: 'round-soft', angle: 0, roundness: 100, tiltAngle: false, tiltRoundness: false, twistAngle: false }, options: [{ key: 'size', label: 'Size', type: 'slider', min: 4, max: 300, step: 1, unit: 'px' }, { key: 'hardness', label: 'Hardness', type: 'slider', min: 0, max: 100, step: 1, unit: '%' }, ...retouchTipCtls, { key: 'strength', label: 'Strength', type: 'slider', min: 1, max: 100, step: 1, unit: '%' }, { key: 'sampleAllLayers', label: 'Sample All Layers', type: 'toggle' }, { key: 'fingerPainting', label: 'Finger Painting', type: 'toggle' }, { key: 'pressureStrength', label: 'Pen Pressure → Strength', type: 'toggle' }, { key: 'output', label: 'Output', type: 'select', options: [{ label: 'Current Layer', value: 'current' }, { label: 'New Layer', value: 'new' }] }] },
  { id: 'dodge', label: 'Dodge', group: 6, shortcut: 'O', icon: 'Sun', cursor: 'none', requiresLayer: true, defaults: { size: 60, hardness: 60, exposure: 30, range: 'midtones', protectTones: true, pressure: true, airbrush: false, tip: 'round-soft', angle: 0, roundness: 100, tiltAngle: false, tiltRoundness: false, twistAngle: false }, options: [{ key: 'size', label: 'Size', type: 'slider', min: 4, max: 400, step: 1, unit: 'px' }, { key: 'hardness', label: 'Hardness', type: 'slider', min: 0, max: 100, step: 1, unit: '%' }, ...retouchTipCtls, { key: 'exposure', label: 'Exposure', type: 'slider', min: 1, max: 100, step: 1, unit: '%' }, { key: 'range', label: 'Range', type: 'select', options: [{ label: 'Shadows', value: 'shadows' }, { label: 'Midtones', value: 'midtones' }, { label: 'Highlights', value: 'highlights' }] }, { key: 'protectTones', label: 'Protect Tones', type: 'toggle', hint: 'Preserve hue/chroma while changing luminance' }, { key: 'pressure', label: 'Pen Pressure', type: 'toggle' }, { key: 'airbrush', label: 'Airbrush', type: 'toggle', hint: 'Build exposure continuously while the pointer is held still' }] },
  { id: 'burn', label: 'Burn', group: 6, shortcut: 'O', icon: 'Moon', cursor: 'none', requiresLayer: true, defaults: { size: 60, hardness: 60, exposure: 30, range: 'midtones', protectTones: true, pressure: true, airbrush: false, tip: 'round-soft', angle: 0, roundness: 100, tiltAngle: false, tiltRoundness: false, twistAngle: false }, options: [{ key: 'size', label: 'Size', type: 'slider', min: 4, max: 400, step: 1, unit: 'px' }, { key: 'hardness', label: 'Hardness', type: 'slider', min: 0, max: 100, step: 1, unit: '%' }, ...retouchTipCtls, { key: 'exposure', label: 'Exposure', type: 'slider', min: 1, max: 100, step: 1, unit: '%' }, { key: 'range', label: 'Range', type: 'select', options: [{ label: 'Shadows', value: 'shadows' }, { label: 'Midtones', value: 'midtones' }, { label: 'Highlights', value: 'highlights' }] }, { key: 'protectTones', label: 'Protect Tones', type: 'toggle', hint: 'Preserve hue/chroma while changing luminance' }, { key: 'pressure', label: 'Pen Pressure', type: 'toggle' }, { key: 'airbrush', label: 'Airbrush', type: 'toggle', hint: 'Build exposure continuously while the pointer is held still' }] },
  { id: 'sponge', label: 'Sponge', group: 6, shortcut: 'O', icon: 'Paintbrush', cursor: 'none', requiresLayer: true, defaults: { size: 60, hardness: 60, flow: 30, mode: 'saturate', vibrance: true, pressure: true, airbrush: false, tip: 'round-soft', angle: 0, roundness: 100, tiltAngle: false, tiltRoundness: false, twistAngle: false }, options: [{ key: 'size', label: 'Size', type: 'slider', min: 4, max: 400, step: 1, unit: 'px' }, { key: 'hardness', label: 'Hardness', type: 'slider', min: 0, max: 100, step: 1, unit: '%' }, ...retouchTipCtls, { key: 'flow', label: 'Flow', type: 'slider', min: 1, max: 100, step: 1, unit: '%' }, { key: 'mode', label: 'Mode', type: 'select', options: [{ label: 'Saturate', value: 'saturate' }, { label: 'Desaturate', value: 'desaturate' }] }, { key: 'vibrance', label: 'Vibrance', type: 'toggle' }, { key: 'pressure', label: 'Pen Pressure', type: 'toggle' }, { key: 'airbrush', label: 'Airbrush', type: 'toggle', hint: 'Build saturation continuously while the pointer is held still' }] },

  { id: 'adjustment-brush', label: 'Adjustment Brush', group: 6, shortcut: '', icon: 'Sliders', cursor: 'none', requiresLayer: true, defaults: { size: 40, hardness: 60, opacity: 50, flow: 100, exposure: 1, brightness: 0, contrast: 0, saturation: 0, temperature: 0 }, options: [
    { key: 'exposure', label: 'Exposure', type: 'slider', min: -5, max: 5, step: 0.05, hint: 'Stops of brightness' },
    { key: 'brightness', label: 'Brightness', type: 'slider', min: -100, max: 100, step: 1, unit: '%' },
    { key: 'contrast', label: 'Contrast', type: 'slider', min: -100, max: 100, step: 1, unit: '%' },
    { key: 'saturation', label: 'Saturation', type: 'slider', min: -100, max: 100, step: 1, unit: '%' },
    { key: 'temperature', label: 'Temperature', type: 'slider', min: -100, max: 100, step: 1, unit: '%', hint: 'Positive warms, negative cools' },
    { key: 'size', label: 'Size', type: 'slider', min: 1, max: 500, step: 1, unit: 'px' },
    { key: 'hardness', label: 'Hardness', type: 'slider', min: 0, max: 100, step: 1, unit: '%' },
    { key: 'opacity', label: 'Opacity', type: 'slider', min: 1, max: 100, step: 1, unit: '%' },
    { key: 'flow', label: 'Flow', type: 'slider', min: 1, max: 100, step: 1, unit: '%' },
  ] },

  // group 6 — fill & type
  { id: 'gradient', label: 'Gradient', group: 7, shortcut: 'G', icon: 'Blend', cursor: 'crosshair', requiresLayer: true, defaults: {
    mode: 'linear', dither: true, reverse: false, opacity: 100, type: 'fg-bg',
    stops: [
      { pos: 0, color: '#000000', opacity: 100 },
      { pos: 0.5, color: '#808080', opacity: 100 },
      { pos: 1, color: '#ffffff', opacity: 100 },
    ],
    // Legacy three-stop fields remain as migration fallback for old local presets.
    customStart: '#000000', customMid: '#808080', customEnd: '#ffffff', customMidpoint: 50,
    customStartOpacity: 100, customMidOpacity: 100, customEndOpacity: 100,
    interpolation: 'rgb', smoothness: 100, noise: 0, noiseSeed: 0, transparency: true, blendMode: 'normal',
  }, options: [
    { key: 'mode', label: 'Type', type: 'select', options: [{ label: 'Linear', value: 'linear' }, { label: 'Radial', value: 'radial' }, { label: 'Angle', value: 'angle' }, { label: 'Reflected', value: 'reflected' }, { label: 'Diamond', value: 'diamond' }] },
    { key: 'type', label: 'Preset', type: 'select', options: [{ label: 'Foreground → Background', value: 'fg-bg' }, { label: 'Foreground → Transparent', value: 'fg-transparent' }, { label: 'Black → White', value: 'bw' }, { label: 'Spectrum', value: 'spectrum' }, { label: 'Custom', value: 'custom' }] },
    { key: 'stops', label: 'Gradient Editor', type: 'custom', customId: 'gradient-tool-stops', hint: 'Add, remove, recolor, reposition and change opacity of gradient stops' },
    { key: 'interpolation', label: 'Interpolation', type: 'select', options: [{ label: 'RGB', value: 'rgb' }, { label: 'HSL (shortest hue)', value: 'hsl' }, { label: 'Lab (perceptual)', value: 'lab' }, { label: 'OKLab (perceptual)', value: 'oklab' }] },
    { key: 'smoothness', label: 'Smoothness', type: 'slider', min: 0, max: 100, step: 1, unit: '%', hint: 'Lower values ease transitions around color stops; 100% preserves the exact linear ramp' },
    { key: 'noise', label: 'Noise', type: 'slider', min: 0, max: 100, step: 1, unit: '%', hint: 'Adds deterministic fine grain to reduce banding and create textured gradients' },
    { key: 'noiseSeed', label: 'Noise Seed', type: 'number', min: 0, max: 2147483647, step: 1, hint: 'Use a fixed seed for repeatable noise' },
    { key: 'reverse', label: 'Reverse', type: 'toggle' },
    { key: 'opacity', label: 'Opacity', type: 'slider', min: 1, max: 100, step: 1, unit: '%' },
    { key: 'blendMode', label: 'Blend', type: 'select', options: paintBlendOptions },
    { key: 'transparency', label: 'Transparency', type: 'toggle' },
    { key: 'dither', label: 'Dither', type: 'toggle' },
  ] },
  { id: 'paint-bucket', label: 'Paint Bucket', group: 7, shortcut: 'G', icon: 'PaintBucket', cursor: 'crosshair', requiresLayer: true, defaults: { tolerance: 32, contiguous: true, diagonal: false, perceptual: true, smooth: 0, opacity: 100, sample: 'layer', antiAlias: true, fill: 'foreground', pattern: 'checker', patternScale: 100, patternOffsetX: 0, patternOffsetY: 0, blendMode: 'normal' }, options: [{ key: 'tolerance', label: 'Tolerance', type: 'slider', min: 0, max: 100, step: 1, unit: '%' }, { key: 'perceptual', label: 'Perceptual Color', type: 'toggle', hint: 'Match visible color differences instead of raw RGB distance' }, { key: 'contiguous', label: 'Contiguous', type: 'toggle' }, { key: 'diagonal', label: 'Diagonal Fill', type: 'toggle' }, { key: 'smooth', label: 'Smooth Edge', type: 'slider', min: 0, max: 4, step: 1 }, { key: 'antiAlias', label: 'Anti-alias', type: 'toggle' }, { key: 'fill', label: 'Fill', type: 'select', options: [{ label: 'Foreground', value: 'foreground' }, { label: 'Background', value: 'background' }, { label: 'Pattern', value: 'pattern' }, { label: 'Content-Aware', value: 'content-aware' }], hint: 'Content-Aware synthesizes the clicked region directly without requiring a separate selection workflow' }, { key: 'pattern', label: 'Pattern', type: 'select', options: [{ label: 'Checker', value: 'checker' }, { label: 'Diagonal Stripes', value: 'diagonal' }, { label: 'Dots', value: 'dots' }, { label: 'Grid', value: 'grid' }] }, { key: 'patternScale', label: 'Pattern Scale', type: 'slider', min: 25, max: 400, step: 5, unit: '%' }, { key: 'patternOffsetX', label: 'Pattern X', type: 'number', min: -10000, max: 10000, step: 1, unit: 'px' }, { key: 'patternOffsetY', label: 'Pattern Y', type: 'number', min: -10000, max: 10000, step: 1, unit: 'px' }, { key: 'opacity', label: 'Opacity', type: 'slider', min: 1, max: 100, step: 1, unit: '%' }, { key: 'blendMode', label: 'Blend', type: 'select', options: paintBlendOptions }, { key: 'sample', label: 'Sample', type: 'select', options: [{ label: 'Active Layer', value: 'layer' }, { label: 'All Layers', value: 'composite' }] }] },

  { id: 'type-mask-horizontal', label: 'Horizontal Type Mask', group: 7, shortcut: 'T', icon: 'ScanText', cursor: 'text',
    defaults: { text: 'TYPE', family: 'Arial, sans-serif', size: 64, bold: false, italic: false, lineSpacing: 110, mode: 'new' },
    options: [
      { key: 'text', label: 'Text', type: 'text', hint: 'Enter text, then click on the canvas to create a selection from its glyphs' },
      { key: 'family', label: 'Font', type: 'select', options: [{ label: 'Arial', value: 'Arial, sans-serif' }, { label: 'Georgia', value: 'Georgia, serif' }, { label: 'Times', value: '"Times New Roman", serif' }, { label: 'Courier', value: '"Courier New", monospace' }] },
      { key: 'size', label: 'Size', type: 'number', min: 4, max: 1024, step: 1, unit: 'px' },
      { key: 'lineSpacing', label: 'Line Spacing', type: 'slider', min: 50, max: 250, step: 5, unit: '%' },
      { key: 'bold', label: 'Bold', type: 'toggle' }, { key: 'italic', label: 'Italic', type: 'toggle' }, selMode,
    ],
  },
  { id: 'type-mask-vertical', label: 'Vertical Type Mask', group: 7, shortcut: 'T', icon: 'TextCursorInput', cursor: 'text',
    defaults: { text: 'TYPE', family: 'Arial, sans-serif', size: 64, bold: false, italic: false, lineSpacing: 110, mode: 'new' },
    options: [
      { key: 'text', label: 'Text', type: 'text', hint: 'Enter text, then click on the canvas to select vertically stacked glyphs' },
      { key: 'family', label: 'Font', type: 'select', options: [{ label: 'Arial', value: 'Arial, sans-serif' }, { label: 'Georgia', value: 'Georgia, serif' }, { label: 'Times', value: '"Times New Roman", serif' }, { label: 'Courier', value: '"Courier New", monospace' }] },
      { key: 'size', label: 'Size', type: 'number', min: 4, max: 1024, step: 1, unit: 'px' },
      { key: 'lineSpacing', label: 'Line Spacing', type: 'slider', min: 50, max: 250, step: 5, unit: '%' },
      { key: 'bold', label: 'Bold', type: 'toggle' }, { key: 'italic', label: 'Italic', type: 'toggle' }, selMode,
    ],
  },
  { id: 'text', label: 'Type', group: 7, shortcut: 'T', icon: 'Type', cursor: 'text', defaults: { mode: 'point', direction: 'horizontal', kerning: true, ligatures: true, smallCaps: false, fontStretch: 'normal', fontWeight: 400, size: 48, family: 'Georgia, serif', color: '#ffffff', bold: false, italic: false, underline: false, strikethrough: false, align: 'left', lineHeight: 1.2, tracking: 0, wordSpacing: 0, baselineShift: 0, boxWidth: 320, boxHeight: 180, warpStyle: 'none', warpBend: 50, warpHorizontal: 0, warpVertical: 0 }, options: [{ key: 'mode', label: 'Type Mode', type: 'select', options: [{ label: 'Point Text', value: 'point' }, { label: 'Paragraph Box', value: 'paragraph' }] }, { key: 'direction', label: 'Direction', type: 'select', options: [{ label: 'Horizontal', value: 'horizontal' }, { label: 'Vertical', value: 'vertical' }] }, { key: 'kerning', label: 'Font Kerning', type: 'toggle', hint: 'Use the font’s built-in kerning pairs; Tracking is added separately' }, { key: 'ligatures', label: 'Ligatures', type: 'toggle', hint: 'Enable standard OpenType ligatures when the font provides them' }, { key: 'smallCaps', label: 'Small Caps', type: 'toggle', hint: 'Use OpenType small caps where available' }, { key: 'fontStretch', label: 'Width', type: 'select', options: [{ label: 'Condensed', value: 'condensed' }, { label: 'Semi Condensed', value: 'semi-condensed' }, { label: 'Normal', value: 'normal' }, { label: 'Semi Expanded', value: 'semi-expanded' }, { label: 'Expanded', value: 'expanded' }] }, { key: 'fontWeight', label: 'Weight', type: 'slider', min: 100, max: 900, step: 10, hint: 'Uses the standard/variable-font weight axis when the selected font supports it' }, { key: 'boxWidth', label: 'Default W', type: 'number', min: 20, max: 10000, step: 1 }, { key: 'boxHeight', label: 'Default H', type: 'number', min: 20, max: 10000, step: 1 }, { key: 'size', label: 'Size', type: 'slider', min: 6, max: 500, step: 1, unit: 'px' }, { key: 'family', label: 'Font', type: 'select', options: [{ label: 'Georgia (Serif)', value: 'Georgia, serif' }, { label: 'Times (Serif)', value: '"Times New Roman", serif' }, { label: 'Helvetica (Sans)', value: 'Helvetica, Arial, sans-serif' }, { label: 'Arial (Sans)', value: 'Arial, sans-serif' }, { label: 'Courier (Mono)', value: '"Courier New", monospace' }, { label: 'Verdana (Sans)', value: 'Verdana, sans-serif' }] }, { key: 'color', label: 'Color', type: 'color' }, { key: 'bold', label: 'Bold', type: 'toggle' }, { key: 'italic', label: 'Italic', type: 'toggle' }, { key: 'underline', label: 'Underline', type: 'toggle' }, { key: 'strikethrough', label: 'Strikethrough', type: 'toggle' }, { key: 'align', label: 'Align', type: 'select', options: [{ label: 'Left', value: 'left' }, { label: 'Center', value: 'center' }, { label: 'Right', value: 'right' }] }, { key: 'lineHeight', label: 'Leading', type: 'slider', min: 0.5, max: 3, step: 0.05 }, { key: 'tracking', label: 'Tracking', type: 'slider', min: -10, max: 50, step: 0.5, unit: 'px' }, { key: 'wordSpacing', label: 'Word Spacing', type: 'slider', min: -20, max: 100, step: 0.5, unit: 'px' }, { key: 'baselineShift', label: 'Baseline Shift', type: 'slider', min: -200, max: 200, step: 0.5, unit: 'px' }, { key: 'warpStyle', label: 'Warp', type: 'select', options: [{ label: 'None', value: 'none' }, { label: 'Arc', value: 'arc' }, { label: 'Arch', value: 'arch' }, { label: 'Bulge', value: 'bulge' }, { label: 'Flag', value: 'flag' }, { label: 'Wave', value: 'wave' }] }, { key: 'warpBend', label: 'Bend', type: 'slider', min: -100, max: 100, step: 1, unit: '%' }, { key: 'warpHorizontal', label: 'H Distortion', type: 'slider', min: -100, max: 100, step: 1, unit: '%' }, { key: 'warpVertical', label: 'V Distortion', type: 'slider', min: -100, max: 100, step: 1, unit: '%' }] },
    { id: 'path-select', label: 'Path Selection', group: 7, shortcut: 'A', icon: 'MousePointer2', cursor: 'default', defaults: { showAnchors: true, snapGuides: true }, options: [
    { key: 'showAnchors', label: 'Show Anchors', type: 'toggle' },
    { key: 'snapGuides', label: 'Snap to Guides', type: 'toggle' },
  ] },
  { id: 'shape-builder', label: 'Shape Builder', group: 7, shortcut: '', icon: 'Shapes', cursor: 'crosshair', defaults: {}, options: [] },
  { id: 'live-paint-bucket', label: 'Live Paint Bucket', group: 7, shortcut: '', icon: 'PaintBucket', cursor: 'crosshair', defaults: {}, options: [] },
  { id: 'direct-select', label: 'Direct Selection', group: 7, shortcut: 'A', icon: 'MousePointer', cursor: 'default', defaults: { showHandles: true }, options: [
    { key: 'showHandles', label: 'Show Handles', type: 'toggle' },
  ] },

  { id: 'pen-freeform', label: 'Freeform Pen', group: 7, shortcut: 'P', icon: 'PenLine', cursor: 'crosshair',
    defaults: { action: 'path', smoothing: 3, autoClose: false, mode: 'new', feather: 0, antiAlias: true, strokeSize: 8, strokeOpacity: 100 },
    options: [
      { key: 'action', label: 'On Enter', type: 'select', options: [{ label: 'Save Editable Path', value: 'path' }, { label: 'Make Selection', value: 'selection' }, { label: 'Stroke Path', value: 'stroke' }, { label: 'Fill Path', value: 'fill' }] },
      { key: 'smoothing', label: 'Simplify', type: 'slider', min: 0, max: 20, step: 0.5, unit: 'px', hint: 'Simplify the dragged freehand path into a small set of smooth Bezier anchors' },
      { key: 'autoClose', label: 'Close Path', type: 'toggle' },
      selMode, featherCtl, antialiasCtl,
      { key: 'strokeSize', label: 'Stroke Size', type: 'slider', min: 1, max: 200, step: 1, unit: 'px' },
      { key: 'strokeOpacity', label: 'Stroke Opacity', type: 'slider', min: 1, max: 100, step: 1, unit: '%' },
    ],
  },
  { id: 'pen-curvature', label: 'Curvature Pen', group: 7, shortcut: 'P', icon: 'Spline', cursor: 'crosshair',
    defaults: { action: 'path', mode: 'new', feather: 0, antiAlias: true, strokeSize: 8, strokeOpacity: 100 },
    options: [
      { key: 'action', label: 'On Enter', type: 'select', options: [{ label: 'Save Editable Path', value: 'path' }, { label: 'Make Selection', value: 'selection' }, { label: 'Stroke Path', value: 'stroke' }, { label: 'Fill Path', value: 'fill' }] },
      selMode, featherCtl, antialiasCtl,
      { key: 'strokeSize', label: 'Stroke Size', type: 'slider', min: 1, max: 200, step: 1, unit: 'px' },
      { key: 'strokeOpacity', label: 'Stroke Opacity', type: 'slider', min: 1, max: 100, step: 1, unit: '%' },
    ],
  },
{ id: 'pen', label: 'Pen', group: 7, shortcut: 'P', icon: 'PenTool', cursor: 'crosshair', defaults: { mode: 'new', feather: 0, antiAlias: true, action: 'selection', strokeSize: 8, strokeOpacity: 100 }, options: [selMode, featherCtl, antialiasCtl, { key: 'action', label: 'On Commit', type: 'select', options: [{ label: 'Save Work Path', value: 'path' }, { label: 'Make Selection', value: 'selection' }, { label: 'Stroke Path', value: 'stroke' }, { label: 'Fill Path', value: 'fill' }], hint: 'Enter commits the path · Escape cancels' }, { key: 'strokeSize', label: 'Stroke Size', type: 'slider', min: 1, max: 200, step: 1, unit: 'px' }, { key: 'strokeOpacity', label: 'Stroke Opacity', type: 'slider', min: 1, max: 100, step: 1, unit: '%' }] },
  { id: 'shape', label: 'Shape', group: 7, shortcut: 'U', icon: 'Shapes', cursor: 'crosshair', defaults: { shape: 'rect', radius: 12, fill: '#e8a33d', fillOpacity: 100, stroke: '#ffffff', strokeEnabled: false, strokeWidth: 4, strokeOpacity: 100, strokeAlign: 'center', lineCap: 'round', dash: 'solid', dashLength: 12, gapLength: 8, arrowStart: false, arrowEnd: false, sides: 5, starInset: 45 }, options: [{ key: 'shape', label: 'Shape', type: 'select', options: SHAPE_PRESETS.map(s => ({ label: s.label, value: s.id })) }, { key: 'fill', label: 'Fill', type: 'color' }, { key: 'fillOpacity', label: 'Fill Opacity', type: 'slider', min: 0, max: 100, step: 1, unit: '%' }, { key: 'strokeEnabled', label: 'Stroke', type: 'toggle' }, { key: 'stroke', label: 'Stroke Color', type: 'color' }, { key: 'strokeWidth', label: 'Stroke Width', type: 'slider', min: 1, max: 100, step: 1, unit: 'px' }, { key: 'strokeOpacity', label: 'Stroke Opacity', type: 'slider', min: 0, max: 100, step: 1, unit: '%' }, { key: 'strokeAlign', label: 'Stroke Align', type: 'select', options: [{ label: 'Inside', value: 'inside' }, { label: 'Center', value: 'center' }, { label: 'Outside', value: 'outside' }] }, { key: 'lineCap', label: 'Line Cap', type: 'select', options: [{ label: 'Round', value: 'round' }, { label: 'Butt', value: 'butt' }, { label: 'Square', value: 'square' }] }, { key: 'dash', label: 'Stroke Style', type: 'select', options: [{ label: 'Solid', value: 'solid' }, { label: 'Dashed', value: 'dashed' }, { label: 'Dotted', value: 'dotted' }, { label: 'Custom', value: 'custom' }] }, { key: 'dashLength', label: 'Dash', type: 'number', min: 1, max: 1000, step: 1, unit: 'px' }, { key: 'gapLength', label: 'Gap', type: 'number', min: 1, max: 1000, step: 1, unit: 'px' }, { key: 'arrowStart', label: 'Start Arrow', type: 'toggle' }, { key: 'arrowEnd', label: 'End Arrow', type: 'toggle' }, { key: 'radius', label: 'Corner Radius', type: 'slider', min: 0, max: 200, step: 1, unit: 'px' }, { key: 'sides', label: 'Sides / Points', type: 'slider', min: 3, max: 16, step: 1 }, { key: 'starInset', label: 'Star Inset', type: 'slider', min: 10, max: 90, step: 1, unit: '%' }] },

  { id: 'note', label: 'Note', group: 7, shortcut: '', icon: 'StickyNote', cursor: 'default', defaults: { text: 'Note', color: '#fff3b0', textColor: '#373737', w: 160, h: 100 }, options: [
    { key: 'text', label: 'Text', type: 'text', hint: 'Entered when the note is created; double-click a note to edit its text' },
    { key: 'color', label: 'Paper Color', type: 'color' },
    { key: 'textColor', label: 'Text Color', type: 'color' },
    { key: 'w', label: 'Width', type: 'number', min: 80, max: 1200, step: 1 },
    { key: 'h', label: 'Height', type: 'number', min: 60, max: 800, step: 1 },
  ] },
  { id: 'add-point', label: 'Add Point', group: 7, shortcut: '', icon: 'Pin', cursor: 'crosshair', defaults: {}, options: [] },
  { id: 'delete-point', label: 'Delete Point', group: 7, shortcut: '', icon: 'Trash', cursor: 'crosshair', defaults: {}, options: [] },
  { id: 'convert-point', label: 'Convert Point', group: 7, shortcut: '', icon: 'Edit', cursor: 'crosshair', defaults: {}, options: [] },
  { id: 'star', label: 'Star', group: 7, shortcut: '', icon: 'Star', cursor: 'crosshair', defaults: { fill: '#e8a33d', fillOpacity: 100, stroke: '#ffffff', strokeEnabled: false, strokeWidth: 4, strokeOpacity: 100, strokeAlign: 'center', lineCap: 'round', dash: 'solid', sides: 5, starInset: 45 }, options: [
    { key: 'sides', label: 'Points', type: 'slider', min: 3, max: 32, step: 1 },
    { key: 'starInset', label: 'Inner Radius', type: 'slider', min: 10, max: 90, step: 1, unit: '%' },
    { key: 'fill', label: 'Fill', type: 'color' },
    { key: 'fillOpacity', label: 'Fill Opacity', type: 'slider', min: 0, max: 100, step: 1, unit: '%' },
    { key: 'strokeEnabled', label: 'Stroke', type: 'toggle' },
    { key: 'stroke', label: 'Stroke Color', type: 'color' },
    { key: 'strokeWidth', label: 'Stroke Width', type: 'slider', min: 1, max: 100, step: 1, unit: 'px' },
    { key: 'strokeOpacity', label: 'Stroke Opacity', type: 'slider', min: 0, max: 100, step: 1, unit: '%' },
  ] },
  { id: 'custom-shape', label: 'Custom Shape', group: 7, shortcut: '', icon: 'Layers', cursor: 'crosshair', defaults: { preset: 'rect', fill: '#e8a33d', fillOpacity: 100, stroke: '#ffffff', strokeEnabled: false, strokeWidth: 4, strokeOpacity: 100 }, options: [
    { key: 'preset', label: 'Shape', type: 'select', options: CUSTOM_SHAPE_PRESETS.map(p => ({ label: p.label, value: p.id })) },
    { key: 'fill', label: 'Fill', type: 'color' },
    { key: 'fillOpacity', label: 'Fill Opacity', type: 'slider', min: 0, max: 100, step: 1, unit: '%' },
    { key: 'strokeEnabled', label: 'Stroke', type: 'toggle' },
    { key: 'stroke', label: 'Stroke Color', type: 'color' },
    { key: 'strokeWidth', label: 'Stroke Width', type: 'slider', min: 1, max: 100, step: 1, unit: 'px' },
    { key: 'strokeOpacity', label: 'Stroke Opacity', type: 'slider', min: 0, max: 100, step: 1, unit: '%' },
  ] },

  // group 7 — view
  { id: 'slice-select', label: 'Slice Select', group: 2, shortcut: 'K', icon: 'MousePointer2', cursor: 'default', defaults: { showLabels: true }, options: [{ key: 'showLabels', label: 'Show Slice Labels', type: 'toggle' }] },
  { id: 'hand', label: 'Hand', group: 8, shortcut: 'H', icon: 'Hand', cursor: 'grab', defaults: { inertia: true, friction: 92 }, options: [{ key: 'inertia', label: 'Flick / Inertia', type: 'toggle' }, { key: 'friction', label: 'Inertia Friction', type: 'slider', min: 70, max: 98, step: 1, unit: '%' }] },
  { id: 'rotate-view', label: 'Rotate View', group: 8, shortcut: 'R', icon: 'RotateCcw', cursor: 'grab', defaults: { angle: 0, snap: true }, options: [{ key: 'snap', label: 'Snap to 15°', type: 'toggle' }] },
  { id: 'zoom', label: 'Zoom', group: 8, shortcut: 'Z', icon: 'ZoomIn', cursor: 'zoom-in', defaults: { mode: 'in', scrubby: true, resizeWindowToFit: false }, options: [{ key: 'mode', label: 'Mode', type: 'select', options: [{ label: 'Zoom In', value: 'in' }, { label: 'Zoom Out', value: 'out' }] }, { key: 'scrubby', label: 'Scrubby Zoom', type: 'toggle' }, { key: 'resizeWindowToFit', label: 'Resize Window to Fit', type: 'toggle', hint: 'Desktop/windowed builds only; browsers may block programmatic window resizing' }] },
]

export const TOOL_MAP: Record<ToolId, ToolDef> = Object.fromEntries(
  TOOL_DEFS.map(t => [t.id, t])
) as Record<ToolId, ToolDef>

// tools that cycle with repeated shortcut presses
export const TOOL_CYCLES: ToolId[][] = [
  ['path-select', 'direct-select'],
  ['move', 'artboard'],
  ['pen', 'pen-freeform', 'pen-curvature'],
  ['text', 'type-mask-horizontal', 'type-mask-vertical'],
  ['marquee-rect', 'marquee-ellipse', 'marquee-row', 'marquee-column'],
  ['eyedropper', 'color-sampler'],
  ['lasso', 'polygon-lasso', 'magnetic-lasso', 'selection-brush', 'scissors-select', 'foreground-select'],
  ['object-select', 'quick-select', 'magic-wand'],
  ['crop', 'perspective-crop', 'rotate', 'scale', 'shear', 'perspective', 'unified-transform', 'handle-transform', 'flip', 'cage-transform', 'warp-transform'],
  ['measure', 'slice', 'slice-select', 'hotspot', 'frame'],
  ['brush', 'pencil', 'mixer-brush', 'color-replacement', 'airbrush', 'ink', 'mypaint-brush'],
  ['history-brush', 'art-history-brush'],
  ['eraser', 'background-eraser', 'magic-eraser'],
  ['clone-stamp', 'pattern-stamp'],
  ['healing-brush', 'spot-healing', 'remove', 'patch', 'content-aware-move', 'red-eye'],
  ['blur', 'sharpen', 'smudge'],
  ['dodge', 'burn', 'sponge'],
  ['gradient', 'paint-bucket'],
]

// ---------- Blend modes ----------
export const BLEND_MODES: { value: BlendMode; label: string; gco?: GlobalCompositeOperation }[] = [
  { value: 'normal', label: 'Normal', gco: 'source-over' },
  { value: 'multiply', label: 'Multiply', gco: 'multiply' },
  { value: 'screen', label: 'Screen', gco: 'screen' },
  { value: 'overlay', label: 'Overlay', gco: 'overlay' },
  { value: 'darken', label: 'Darken', gco: 'darken' },
  { value: 'lighten', label: 'Lighten', gco: 'lighten' },
  { value: 'color-dodge', label: 'Color Dodge', gco: 'color-dodge' },
  { value: 'color-burn', label: 'Color Burn', gco: 'color-burn' },
  { value: 'linear-dodge', label: 'Linear Dodge (Add)', gco: 'lighter' },
  { value: 'hard-light', label: 'Hard Light', gco: 'hard-light' },
  { value: 'soft-light', label: 'Soft Light', gco: 'soft-light' },
  { value: 'difference', label: 'Difference', gco: 'difference' },
  { value: 'exclusion', label: 'Exclusion', gco: 'exclusion' },
  { value: 'hue', label: 'Hue', gco: 'hue' },
  { value: 'saturation', label: 'Saturation', gco: 'saturation' },
  { value: 'color', label: 'Color', gco: 'color' },
  { value: 'luminosity', label: 'Luminosity', gco: 'luminosity' },
  { value: 'linear-burn', label: 'Linear Burn' },
  { value: 'lighter-color', label: 'Lighter Color' },
  { value: 'vivid-light', label: 'Vivid Light' },
  { value: 'linear-light', label: 'Linear Light' },
  { value: 'pin-light', label: 'Pin Light' },
  { value: 'hard-mix', label: 'Hard Mix' },
  { value: 'subtract', label: 'Subtract' },
  { value: 'divide', label: 'Divide' },
]

export const BLEND_GCO: Record<BlendMode, GlobalCompositeOperation | undefined> = Object.fromEntries(
  BLEND_MODES.map(b => [b.value, b.gco])
) as Record<BlendMode, GlobalCompositeOperation | undefined>

export const ADJUSTMENT_ICONS: Record<string, string> = {
  'curves': 'Spline',
  'levels': 'SlidersHorizontal',
  'brightness-contrast': 'SunDim',
  'exposure': 'Aperture',
  'vibrance': 'Palette',
  'hue-saturation': 'Rainbow',
  'color-balance': 'Scale',
  'black-white': 'CircleDot',
  'photo-filter': 'Camera',
  'channel-mixer': 'Blend',
  'selective-color': 'Droplet',
  'gradient-map': 'Blend',
  'posterize': 'Layers2',
  'threshold': 'Activity',
  'invert': 'FlipHorizontal2',
  'camera-raw': 'Sliders',
  'desaturate': 'CircleDashed',
  'hdr-toning': 'SunMedium',
  'color-lookup': 'Layers',
  'equalize': 'ChartBar',
  'shadow-highlight': 'CloudSun',
}
