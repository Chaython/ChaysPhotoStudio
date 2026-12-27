// ============================================================
// Chay's Photo Studio — Core Type System
// Single source of truth shared by engine, tools, panels, dialogs
// ============================================================

export type Vec = { x: number; y: number }
export type Rect = { x: number; y: number; w: number; h: number }

// ---------- Blend modes ----------
export type BlendMode =
  | 'normal' | 'multiply' | 'screen' | 'overlay' | 'darken' | 'lighten'
  | 'color-dodge' | 'color-burn' | 'linear-dodge' | 'hard-light' | 'soft-light'
  | 'difference' | 'exclusion' | 'hue' | 'saturation' | 'color' | 'luminosity'
  | 'linear-burn' | 'lighter-color' | 'vivid-light' | 'linear-light' | 'pin-light' | 'hard-mix' | 'subtract' | 'divide'

// ---------- Tools ----------
export type ToolId =
  | 'move' | 'marquee-rect' | 'marquee-ellipse' | 'marquee-row' | 'marquee-column' | 'lasso' | 'polygon-lasso' | 'magnetic-lasso' | 'selection-brush' | 'quick-mask'
  | 'object-select' | 'quick-select' | 'magic-wand' | 'crop' | 'perspective-crop' | 'eyedropper' | 'color-sampler' | 'measure' | 'artboard' | 'count' | 'slice' | 'slice-select' | 'hotspot'
  | 'remove' | 'brush' | 'pencil' | 'mixer-brush' | 'color-replacement' | 'history-brush' | 'art-history-brush' | 'clone-stamp' | 'pattern-stamp' | 'healing-brush' | 'spot-healing' | 'patch' | 'content-aware-move' | 'red-eye'
  | 'eraser' | 'background-eraser' | 'magic-eraser' | 'gradient' | 'paint-bucket' | 'blur' | 'sharpen' | 'smudge'
  | 'dodge' | 'burn' | 'sponge' | 'text' | 'type-mask-horizontal' | 'type-mask-vertical' | 'shape' | 'pen' | 'pen-freeform' | 'pen-curvature' | 'path-select' | 'direct-select' | 'hand' | 'zoom' | 'rotate-view' | 'frame'
  | 'alignment' | 'rotate' | 'scale' | 'shear' | 'perspective' | 'unified-transform' | 'handle-transform' | 'flip' | 'cage-transform' | 'warp-transform'
  | 'scissors-select' | 'foreground-select'
  | 'note' | 'add-point' | 'delete-point' | 'convert-point'
  | 'star' | 'custom-shape' | 'adjustment-brush'
  | 'airbrush' | 'ink' | 'mypaint-brush' | 'shape-builder' | 'live-paint-bucket'

export type SelectionCombine = 'new' | 'add' | 'subtract' | 'intersect'

// ---------- Customizable toolbar layout (TASK 17) ----------
/** A section of the tool rail: either one standalone (pinned,
 *  top-level) tool button, or a flyout group of tools in order.
 *  The full layout is an ordered array of these; every ToolId appears exactly once.
 *  
 *  For grid-based layouts (GIMP-style), sections can also specify row/column
 *  positioning to create a multi-column toolbox. */
export type ToolbarSection =
  | { kind: 'single'; tool: ToolId; row?: number; col?: number }
  | { kind: 'group'; tools: ToolId[]; row?: number; col?: number }

/** Toolbar layout mode: 'rail' (vertical single-column) or 'grid' (multi-column GIMP-style) */
export type ToolbarLayoutMode = 'rail' | 'grid'

/** Complete toolbar layout including mode and sections */
export interface ToolbarLayout {
  mode: ToolbarLayoutMode
  sections: ToolbarSection[]
  /** For grid mode: number of columns (default 2 for GIMP-style) */
  gridColumns?: number
  /** For grid mode: row height in tool units (default 1) */
  gridRowHeight?: number
}

// ---------- Adjustments & filters ----------
export type AdjustmentType =
  | 'curves' | 'levels' | 'brightness-contrast' | 'exposure' | 'vibrance'
  | 'hue-saturation' | 'color-balance' | 'black-white' | 'photo-filter'
  | 'channel-mixer' | 'selective-color' | 'gradient-map' | 'posterize'
  | 'threshold' | 'invert' | 'camera-raw' | 'shadow-highlight'
  | 'color-lookup' | 'equalize' | 'desaturate' | 'hdr-toning'

export type FilterType =
  | 'gaussian-blur' | 'motion-blur' | 'radial-blur' | 'box-blur' | 'smart-sharpen'
  | 'add-noise' | 'median' | 'dust-scratches' | 'mosaic' | 'crystallize'
  | 'find-edges' | 'emboss' | 'wind' | 'oil-paint' | 'high-pass'
  | 'custom-kernel' | 'minimum' | 'maximum' | 'twirl' | 'wave' | 'spherize'
  | 'clouds' | 'lens-flare' | 'newsprint' | 'vignette' | 'bloom'
  | 'chromatic-aberration'
  | 'diffuse-glow' | 'glass' | 'ocean-ripple' | 'zigzag' | 'pinch'
  | 'displace' | 'fibers' | 'difference-clouds' | 'average' | 'lens-correction' | 'shear' | 'offset'

// Control schemas power the generic dialog renderer + properties panel
export type ControlType = 'slider' | 'number' | 'text' | 'select' | 'toggle' | 'color' | 'angle' | 'point' | 'gradient' | 'custom'
export interface ControlDef {
  key: string
  label: string
  type: ControlType
  min?: number
  max?: number
  step?: number
  precision?: number
  unit?: string
  options?: { label: string; value: string | number }[]
  customId?: string
  hint?: string
}

export interface AdjustmentDef {
  type: AdjustmentType
  label: string
  controls: ControlDef[]
  defaults: Record<string, any>
  /** mutate ImageData in place */
  apply: (img: ImageData, params: Record<string, any>) => void
  icon?: string
}

export interface FilterDef {
  type: FilterType
  label: string
  group: 'blur' | 'sharpen' | 'noise' | 'pixelate' | 'stylize' | 'distort' | 'render' | 'other'
  controls: ControlDef[]
  defaults: Record<string, any>
  /** mutate ImageData in place */
  apply: (img: ImageData, params: Record<string, any>) => void
}

// ---------- Layers ----------
export type LayerKind = 'raster' | 'smart' | 'adjustment' | 'text' | 'shape' | 'group'

export interface SmartFilter {
  id: string
  type: FilterType
  params: Record<string, any>
  enabled: boolean
}

export interface TransformWarpSpec {
  /** Source-space split positions, normalized 0..1. Arbitrary internal values
   * model Photoshop Split Warp lines; endpoints must remain 0 and 1. */
  u: number[]
  v: number[]
  /** Destination mesh points in normalized source coordinates, row-major.
   * Length = u.length * v.length. Values may extend outside 0..1. */
  points: { x: number; y: number }[]
}

export interface TransformSpec {
  x: number       // doc-space anchor (center of placed source)
  y: number
  scale: number
  rotation: number // radians, cw
  /** Optional projective Smart Object quad in document coordinates.
   * Corners are TL, TR, BR, BL. When present it supersedes x/y/scale/rotation
   * for rendering while those legacy fields remain for backward compatibility. */
  quad?: [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }]
  /** Optional non-destructive Transform Warp mesh, applied in normalized
   * source coordinates before the affine/projective placement above. */
  warp?: TransformWarpSpec | null
}

export interface TextSpec {
  content: string
  fontFamily: string
  fontSize: number
  color: string
  bold: boolean
  /** Numeric OpenType/variable-font weight axis when supported (100..900). */
  fontWeight?: number
  italic: boolean
  underline?: boolean
  strikethrough?: boolean
  align: 'left' | 'center' | 'right'
  /** Horizontal is the default; vertical stacks glyphs top-to-bottom in right-to-left columns. */
  direction?: 'horizontal' | 'vertical'
  /** Browser font kerning. Tracking remains an independent explicit offset. */
  kerning?: boolean
  /** Common OpenType/CSS font feature controls kept editable on the text layer. */
  ligatures?: boolean
  smallCaps?: boolean
  fontStretch?: 'ultra-condensed' | 'extra-condensed' | 'condensed' | 'semi-condensed' | 'normal' | 'semi-expanded' | 'expanded' | 'extra-expanded' | 'ultra-expanded'
  lineHeight: number
  tracking: number
  /** Extra advance added after whitespace characters, in document pixels. */
  wordSpacing?: number
  /** Baseline offset in document pixels (positive moves glyphs up). */
  baselineShift?: number
  /** Paragraph text uses an editable bounding box; point text leaves these unset. */
  boxWidth?: number
  boxHeight?: number
  /** Editable Photoshop-style Warp Text metadata. Rendering deforms the
   * generated text surface without converting the layer to pixels. */
  warpStyle?: 'none' | 'arc' | 'arch' | 'bulge' | 'flag' | 'wave'
  warpBend?: number
  warpHorizontal?: number
  warpVertical?: number
  /** Optional id of a saved path (doc.savedPaths) whose contour the glyphs follow. */
  pathId?: string | null
  /** 'above' places glyphs on the left of the path direction, 'below' on the right. */
  side?: 'above' | 'below'
  /** Mirror each glyph across the path tangent (flips to the opposite side). */
  flip?: boolean
  /** Start of the text span along the path, 0 = path start, 1 = path end. */
  startTrim?: number
  /** End of the text span along the path, 0 = path start, 1 = path end. */
  endTrim?: number
  x: number
  y: number
}

export interface GradientMeshNode {
  /** Position in the owning shape's local normalized coordinate space (0..1). */
  u: number
  v: number
  color: string
  opacity: number
}

export interface GradientMeshSpec {
  /** Node counts, not cell counts. Both dimensions are constrained to 2..12. */
  rows: number
  columns: number
  /** Row-major nodes; index = row * columns + column. */
  nodes: GradientMeshNode[]
}

export interface ShapeSpec {
  shape: 'rect' | 'rounded-rect' | 'ellipse' | 'triangle' | 'polygon' | 'star' | 'line' | 'path' | 'curve' | 'right-triangle' | 'diamond' | 'pentagon' | 'hexagon' | 'right-arrow' | 'left-arrow' | 'up-arrow' | 'down-arrow' | 'star-4' | 'star-5' | 'star-6' | 'rounded-rect-callout' | 'oval-callout' | 'cloud-callout' | 'lightning-bolt'
  x: number
  y: number
  w: number
  h: number
  radius: number
  fill: string | null
  fillOpacity?: number
  stroke: string | null
  strokeWidth: number
  strokeOpacity?: number
  lineCap?: CanvasLineCap
  /** Shape stroke registration relative to the vector path. */
  strokeAlign?: 'inside' | 'center' | 'outside'
  /** Vector stroke pattern retained as editable shape metadata. */
  dash?: 'solid' | 'dashed' | 'dotted' | 'custom'
  dashLength?: number
  gapLength?: number
  /** Photoshop-style line endpoint decorations. */
  arrowStart?: boolean
  arrowEnd?: boolean
  /** polygon/star point count (3–32); ignored by other shapes */
  sides: number
  /** star inner radius as a percentage of the outer radius */
  starInset: number
  /** Arbitrary editable Bezier path when shape === 'path'. */
  pathAnchors?: PathAnchor[]
  pathClosed?: boolean
  /** Editable Illustrator-style color mesh. Nodes are stored in shape-local normalized coordinates. */
  gradientMesh?: GradientMeshSpec
  /** Illustrator-style Live Paint data: independently editable planar face fills
   * and original source boundaries, stored as vector geometry rather than pixels. */
  vectorPaint?: {
    regions: Array<{
      id: string
      anchors: PathAnchor[]
      holes?: PathAnchor[][]
      fill: string
      opacity: number
      sourceIndices: number[]
    }>
    boundaries: Array<{
      anchors: PathAnchor[]
      closed: boolean
      stroke: string | null
      strokeWidth: number
      strokeOpacity: number
      lineCap?: CanvasLineCap
      dash?: 'solid' | 'dashed' | 'dotted' | 'custom'
      dashLength?: number
      gapLength?: number
    }>
  }
}

export interface BlendIfSlider { lo: number; loSoft: number; hi: number; hiSoft: number }
export interface BlendIfSettings {
  channel: 'gray' | 'r' | 'g' | 'b'
  thisLayer: BlendIfSlider
  underLayer: BlendIfSlider
}

// ---------- Layer styles (fx) ----------
/** Editable Photoshop-style transfer curve for effect intensity. Both axes are normalized 0..1. */
export interface StyleContourPoint {
  x: number
  y: number
}

/** Drop-shadow style (also reused for inner shadow). angle in degrees,
 *  0 = pointing right, grows clockwise (Photoshop convention). */
export interface ShadowFX {
  enabled: boolean
  color: string
  opacity: number       // 0..100
  angle: number         // degrees
  distance: number      // px
  blur: number          // px
  blendMode?: BlendMode
  spread?: number        // 0..100; hardens Drop Shadow edge
  noise?: number         // 0..100
  contour?: StyleContourPoint[]
}
export interface GlowFX {
  enabled: boolean
  color: string
  opacity: number       // 0..100
  blur: number          // px
  /** Inner Glow only: edge starts at the contour; center grows inward. */
  source?: 'edge' | 'center'
  choke?: number        // 0..100
  blendMode?: BlendMode
  spread?: number        // 0..100; Outer Glow only (Inner Glow uses choke)
  noise?: number         // 0..100
  contour?: StyleContourPoint[]
}
export interface GradientStyleFX {
  enabled: boolean
  opacity: number       // 0..100
  startColor: string
  endColor: string
  angle: number         // degrees
  scale: number         // 10..400 %
  style: 'linear' | 'radial'
  reverse?: boolean
  blendMode?: BlendMode
}
export interface PatternStyleFX {
  enabled: boolean
  opacity: number       // 0..100
  pattern: string
  scale: number         // 25..400 %
  offsetX: number
  offsetY: number
  fg: string
  bg: string
  blendMode?: BlendMode
}
export interface SatinFX {
  enabled: boolean
  color: string
  opacity: number
  angle: number
  distance: number
  size: number
  invert?: boolean
  blendMode?: BlendMode
  noise?: number         // 0..100
  contour?: StyleContourPoint[]
}
export interface BevelEmbossFX {
  enabled: boolean
  style: 'inner-bevel' | 'outer-bevel' | 'emboss'
  technique: 'smooth' | 'chisel-hard' | 'chisel-soft'
  depth: number         // 1..1000 %
  direction: 'up' | 'down'
  size: number          // px
  soften: number        // px
  angle: number         // degrees
  altitude: number      // degrees
  highlightColor: string
  highlightOpacity: number
  shadowColor: string
  shadowOpacity: number
  highlightBlendMode?: BlendMode
  shadowBlendMode?: BlendMode
  contour?: StyleContourPoint[]
}
export interface StrokeFX {
  enabled: boolean
  color: string
  opacity: number       // 0..100
  size: number          // px
  position: 'outside' | 'center' | 'inside'
  fillType?: 'color' | 'gradient' | 'pattern'
  gradientStart?: string
  gradientEnd?: string
  gradientAngle?: number
  gradientScale?: number
  pattern?: string
  patternScale?: number
  patternOffsetX?: number
  patternOffsetY?: number
  patternFg?: string
  patternBg?: string
  blendMode?: BlendMode
}
export interface ColorOverlayFX {
  enabled: boolean
  color: string
  opacity: number       // 0..100
  blendMode?: BlendMode
}
/** Non-destructive layer styles — rendered by prepareLayer after the layer
 *  mask (the masked silhouette is the fx shape, Photoshop semantics). */
export interface LayerFX {
  bevelEmboss?: BevelEmbossFX
  stroke?: StrokeFX
  innerShadow?: ShadowFX
  innerGlow?: GlowFX
  satin?: SatinFX
  colorOverlay?: ColorOverlayFX
  gradientOverlay?: GradientStyleFX
  patternOverlay?: PatternStyleFX
  outerGlow?: GlowFX
  dropShadow?: ShadowFX
}

export interface Layer {
  /** Photoshop Frame Tool placeholder; content is a separately editable masked Smart Object. */
  frame?: { shape: 'rect' | 'ellipse' | 'rounded-rect'; x: number; y: number; width: number; height: number; radius?: number; contentLayerId?: string } | null
  /** PDF import provenance retained for native layer editing and project round trips. */
  pdfSource?: Record<string, unknown>
  /** Document-scoped reusable color / text-style references. */
  linkedDesignStyles?: import('./linked-design-styles').LayerStyleReferences
  id: string
  name: string
  kind: LayerKind
  visible: boolean
  opacity: number          // 0..100
  blendMode: BlendMode
  locked: boolean
  clipped: boolean         // clipped to layer(s) below
  /** Optional artboard this layer belongs to. When set, the layer is only
   *  rendered and editable while that artboard is active. Layers without an
   *  artboardId appear in all artboards (the default behavior). */
  artboardId?: string
  /** raster pixels (raster/text/shape cache), canvas-space — top-left sits at
   *  (offsetX, offsetY) in doc space. 0/undefined = canvas IS doc space.
   *  Moving a raster layer only shifts these (non-destructive: pixels that
   *  hang off the canvas are kept, like Photoshop). */
  canvas: HTMLCanvasElement | null
  /** True 32-bit scene-linear RGBA backing store. The canvas is only the
   * float16 display/edit mirror for HDR layers; this Float32 buffer is the
   * authoritative raster whenever present. Values may exceed 1.0. */
  hdrPixels?: Float32Array | null
  hdrColorSpace?: 'linear-srgb'
  /** transient pre-edit float16 mirror used to merge Canvas2D edits back into
   * the Float32 store without reducing untouched pixels to half precision. */
  _hdrPreviewBefore?: Float32Array | null
  offsetX?: number
  offsetY?: number
  /** RAW sensor bytes remain untouched; redevelop modifies only the smart layer preview.
   * Project serialization stores this object with its original lossless byte payload. */
  rawSmart?: {
    fileName: string
    mimeType: string
    dataBase64: string
    settings: import('./formats/raw-develop').RawDevelopSettings
  } | null
  /** native resolution source for smart layers */
  source: HTMLCanvasElement | null
  transform: TransformSpec | null
  smartFilters: SmartFilter[]
  /** layer mask — white keeps, black hides; mask value stored in alpha channel */
  mask: HTMLCanvasElement | null
  maskEnabled: boolean
  /** One editable component inside a compound vector mask. */
  vectorMask?: {
    /** Legacy/primary component retained for project/backward compatibility. */
    anchors: PathAnchor[]
    closed: boolean
    enabled: boolean
    /** Photoshop-style compound path operations. When present, the first
     * component is normally Add and later components can add/subtract/
     * intersect/exclude without rasterizing the vector mask. */
    paths?: Array<{
      anchors: PathAnchor[]
      closed: boolean
      op: 'add' | 'subtract' | 'intersect' | 'exclude'
    }>
  } | null
  adjustment: { type: AdjustmentType; params: Record<string, any> } | null
  text: TextSpec | null
  shape: ShapeSpec | null
  blendIf: BlendIfSettings | null
  /** non-destructive layer styles (drop shadow / glow / stroke / overlay) */
  fx: LayerFX | null
  /** Opaque Photoshop additional-layer-information blocks retained from an
   * imported PSD/PSB. They are encoded as base64 so project JSON and history
   * snapshots can preserve unsupported Photoshop metadata losslessly. Blocks
   * that Chay's Photo Studio writes itself (e.g. the Unicode layer name) are
   * regenerated on export rather than stored here. */
  psdAdditionalInfo?: string[]
  /** Opaque Photoshop Blend If ranges, base64; preserved when editing raster pixels. */
  psdBlendingRanges?: string
  /** Original 4-byte Photoshop blend mode, including unsupported native modes. */
  psdBlendKey?: string
  /** Photoshop layer-record bit0, independent of lspf protection flags. */
  psdTransparencyProtected?: boolean
  /** Imported Photoshop channel -3 exists; preserve only when unchanged. */
  psdUnsupportedRealMask?: boolean
  /** Opaque original compressed user/real Photoshop mask channels and metadata.
   * Base64 survives native project/history serialization. */
  psdPreservedMaskChannels?: {
    metadata: string
    real: string
    user?: string
    sourceFormat: 'psd' | 'psb'
    depth: 8 | 16 | 32
    docWidth: number
    docHeight: number
    left: number
    top: number
    width: number
    height: number
    maskFingerprint: string | null
    maskEnabled: boolean
  }
  /** Source Photoshop-native layer descriptor, safe to preserve only while
   * raster pixels AND geometry remain unchanged from the original import. */
  /** Imported Photoshop nested folder names for read-only Layers panel context. */
  psdGroupPath?: string[]
  /** Native layer group. `children` holds member layer ids in stacking order;
   *  nesting is allowed (a child may itself be a group). A group's pixels are
   *  composited from its children; its own opacity/blendMode/mask apply to the
   *  composited result as one unit. Rendered groups carry no canvas of their
   *  own (`canvas` stays null). */
  children?: string[]
  psdNativeOrigin?: {
    kind: 'text' | 'smart' | 'vector'
    pixelFingerprint: string
    maskFingerprint: string | null
    maskEnabled: boolean
    left: number
    top: number
    width: number
    height: number
  }
  /** provenance marker — 'detect' = lifted from an AI-detected object box
   *  (Detect Objects dialog → "Layer"); lets the Layers panel badge it */
  origin?: 'detect'
  /** content version — bump whenever pixels/props affecting render change */
  _v: number
  /** mask version */
  _mv: number
}

// ---------- Canvas annotations (Note tool) ----------
/** A sticky-note / text callout annotation stored on the document. */
export interface Note {
  id: string
  x: number
  y: number
  w: number
  h: number
  text: string
  /** Note paper color. */
  color: string
  /** Text color. */
  textColor: string
  createdAt: number
  updatedAt: number
}

// ---------- Paths ----------
export interface PathAnchor {
  x: number
  y: number
  inX: number
  inY: number
  outX: number
  outY: number
  pair: boolean
}

export interface SavedPath {
  id: string
  name: string
  anchors: PathAnchor[]
  closed: boolean
  visible: boolean
  /** Original Photoshop saved-path image-resource ID (2000–2997). */
  psdPathResourceId?: number
}

// ---------- Selection ----------
export interface SelectionState {
  /** grayscale mask; mask value lives in the alpha channel (255 = selected) */
  mask: HTMLCanvasElement
  bounds: Rect
  _v: number
  _pathsV: number
  _paths: Path2D[] | null
}

// ---------- History ----------
export interface HistoryState {
  label: string
  time: number
  /** Canvas viewport (zoom/pan/rotation) captured with this state. Legacy
   *  states lack the field; undo then preserves the current view. */
  view?: import('./types').ViewportState
  layers: Layer[]
  activeLayerId: string | null
  /**
   * Multi-layer selection retained across Undo/Redo and named Snapshots.
   * `undefined` is a legacy single-layer selection; `[]` or `null` is an
   * explicitly empty selection.
   */
  selectedLayerIds?: string[] | null
  selection: SelectionState | null
  width: number
  height: number
  /** Physical document resolution metadata in pixels per inch. */
  resolutionPpi?: number
  channelView: ChannelView
  /** Editing target from the Channels panel; 'composite' edits everything. */
  channelTarget: ChannelTarget
  /** When set to a saved channel ID, painting/fill writes into that channel's
   *  mask instead of layer pixels (Photoshop-style channel editing). */
  channelEditingTarget: string | null
  savedChannels: SavedChannel[]
  savedPaths?: SavedPath[]
  /** Extra document-space geometry (optional for older serialized Snapshots). */
  guides?: Guide[]
  colorSamplers?: PsDocument['colorSamplers']
  measurements?: SavedMeasurement[]
  frames?: AnimFrame[]
  /** Snapshot of editable artboard regions for geometry Undo/Redo. */
  artboards?: import('./artboards').Artboard[]
  countMarkers?: import('./count-markers').CountMarker[]
  webRegions?: import('./web-assets').WebRegion[]
  /** Recovered PDF objects deleted by the user, so they are not carried back. */
  pdfHandledAnnotations?: PdfHandledAnnotation[]
  /** Durable PDF ownership captured with this History state. */
  pdfSourceOwnership?: PdfSourceOwnership
  activeArtboardId?: string | null
  showArtboardOutlines?: boolean
  linkedDesignStyles?: import('./linked-design-styles').LinkedDesignStyle[]
}

/** Named, durable copy of a history state. Unlike the rolling History list,
 * snapshots are not discarded when old undo states are trimmed. */
export type HistorySnapshotAutoPolicy = 'inherit' | 'always' | 'never'

export interface HistorySnapshot {
  id: string
  name: string
  /** Optional document-persistent note describing why this snapshot matters. */
  note?: string
  time: number
  state: HistoryState
  /** Small persisted composite preview for the History panel. */
  thumbnail?: string
}

/** Which layer properties a Photoshop-style Layer Comp records. */
export interface LayerCompOptions {
  visibility: boolean
  position: boolean
  appearance: boolean
}

/** Sparse per-layer state stored by a Layer Comp. */
export interface LayerCompLayerState {
  visible?: boolean
  offsetX?: number
  offsetY?: number
  transform?: TransformSpec | null
  opacity?: number
  blendMode?: BlendMode
  clipped?: boolean
  maskEnabled?: boolean
  blendIf?: BlendIfSettings | null
  fx?: LayerFX | null
}

/** Photoshop-style document composition snapshot: visibility, position and/or
 * appearance without duplicating layer pixels. */
export interface LayerComp {
  id: string
  name: string
  comment?: string
  createdAt: number
  updatedAt: number
  options: LayerCompOptions
  layers: Record<string, LayerCompLayerState>
}

export type ChannelView = 'rgb' | 'r' | 'g' | 'b'

/** Photoshop-style editing target built from the Channels panel. 'composite'
 *  edits every component; a subset constrains pixel writes to those colour
 *  components while all others (including alpha) are preserved byte-for-byte.
 *  Canonical subset spelling is alphabetical: r < g < b ('rg', 'rb', 'gb'). */
export type ChannelTarget = 'composite' | 'r' | 'g' | 'b' | 'rg' | 'rb' | 'gb'

export interface SavedChannel {
  id: string
  name: string
  mask: HTMLCanvasElement
  _v: number
}

// ---------- Guides & rulers ----------
export interface Guide {
  id: string
  orientation: 'h' | 'v'  // 'h' = horizontal line at y = pos; 'v' = vertical line at x = pos
  pos: number             // doc-space position in px
}

export interface SavedMeasurement {
  id: string
  name: string
  segments: { a: Vec; b: Vec }[]
  unit: 'px' | 'mm' | 'cm' | 'in'
  pixelsPerUnit: number
  totalLengthPx: number
  createdAt: number
}

export interface ImageMetadataField {
  group: string
  tag: string
  label: string
  value: string
}

export interface EditableImageMetadata {
  title?: string
  description?: string
  author?: string
  authorTitle?: string
  keywords?: string[]
  headline?: string
  credit?: string
  source?: string
  instructions?: string
  copyright?: string
  copyrightStatus?: 'unknown' | 'copyrighted' | 'public-domain'
  copyrightUrl?: string
  city?: string
  state?: string
  country?: string
  countryCode?: string
  sublocation?: string
  creatorAddress?: string
  creatorCity?: string
  creatorState?: string
  creatorPostalCode?: string
  creatorCountry?: string
  creatorPhone?: string
  creatorEmail?: string
  creatorWebsite?: string
  rightsUsageTerms?: string
  event?: string
  peopleShown?: string[]
  intellectualGenre?: string
  sceneCodes?: string[]
  subjectCodes?: string[]
  jobIdentifier?: string
  rating?: number
}

/** The destination of a bookmark, in the user space of its target page. */
export interface PdfSourceOutlineDest {
  /** Destination style: XYZ, Fit, FitH, FitV, FitR, FitB, FitBH or FitBV. */
  type: string
  /** Destination arguments, following the destination style. */
  args: Array<number | null>
  /** Pixels per default user-space unit on the target page. */
  scale: number
  /** Lower-left corner of the target page's view box in default user space. */
  originX: number
  originY: number
  /** Source page number (1-based) the destination points at. */
  targetPage: number
}

/** A bookmark of an imported PDF. */
export interface PdfSourceOutline {
  title: string
  /** Internal destination of the bookmark. */
  dest?: PdfSourceOutlineDest
  /** Safe external address of the bookmark. */
  url?: string
  /** The bookmark starts closed in the viewer. */
  closed?: boolean
  /** Colour of the bookmark title, as three values between 0 and 1. */
  color?: [number, number, number]
  /** The title of the bookmark is written in bold. */
  bold?: boolean
  /** The title of the bookmark is written in italic. */
  italic?: boolean
  /** Nested bookmarks. */
  items: PdfSourceOutline[]
}

/** A named destination of an imported PDF. */
export interface PdfSourceNamedDestination {
  /** The name other documents and tools use to reach the destination. */
  name: string
  /** The destination the name points at. */
  dest: PdfSourceOutlineDest
}

/** Durable ownership information for an imported PDF source.
 *
 * The source bytes stay in memory, but projects remember which PDF owned the
 * recovered layers and which source pages were imported. This keeps a reopened
 * PDF project distinguishable from an ordinary canvas document. */
export interface PdfSourceOwnership {
  /** Identity shared with `Layer.pdfSource.sourcePdfId`. */
  sourcePdfId?: string
  /**
   * True when the serialized container identity was present but malformed.
   *
   * The malformed value is deliberately not retained as an identity. This
   * durable marker keeps export fail-closed instead of silently treating the
   * document as an identity-less legacy import.
   */
  sourcePdfIdMalformed?: true
  /** Zero-based page indices imported from the source PDF. */
  importedPages: number[]
  /**
   * True when the imported-page list was malformed.
   *
   * The valid prefix is retained for diagnosis, but the marker makes export
   * fail closed instead of treating the incomplete list as authoritative.
   */
  importedPagesMalformed?: true
  /**
   * One-based source pages whose annotation recovery exceeded a safe bound.
   * The marker is durable so a reopened project cannot silently lose links or
   * form semantics that were never represented by an editor layer.
   */
  annotationOverflowPages?: number[]
  /**
   * True when the annotation-overflow list was malformed.
   *
   * A missing overflow marker is indistinguishable from complete annotation
   * recovery, so malformed evidence must remain explicit and fail closed.
   */
  annotationOverflowPagesMalformed?: true
  /**
   * True when the navigation of the source could not be recovered completely.
   *
   * Bookmarks and named destinations are document-wide. A failure or a limit
   * during their recovery loses a target that no editor layer represents, so
   * the marker is durable and PDF export fails closed for the whole document.
   */
  navigationIncomplete?: true
  /**
   * True when the navigation marker was malformed.
   *
   * The marker is the only evidence that the navigation of the source is
   * complete, so malformed evidence must remain explicit and fail closed.
   */
  navigationIncompleteMalformed?: true
}

/** The kind of recovered page content that a deletion tombstone represents. */
export type PdfHandledSourceObjectKind = 'text' | 'vector' | 'image' | 'malformed'

/** A recovered PDF object that the user deleted.
 *
 * The tombstone prevents the source index from treating the deleted object as
 * an unrecovered annotation and carrying it back into the next export. */
export interface PdfHandledAnnotation {
  /**
   * One-based source page number, or zero for a document-wide tombstone.
   *
   * A document-wide record is used when malformed provenance cannot prove
   * which source page owned the deleted object. It always makes PDF export
   * fail closed.
   */
  pageNumber: number
  /** True when malformed provenance cannot identify one source page. */
  documentWide?: true
  /** Source annotation subtype, or `Widget` for a form control. */
  subtype: string
  /**
   * Rectangle in the points of the source PDF. For recovered page content it
   * is the rendered-page rectangle of the deleted text, vector or image.
   * An empty array is the fail-closed marker for recovered content whose
   * original rendered-page bounds were unavailable; such a tombstone makes
   * PDF export fail rather than allowing the deleted content to return.
   */
  rect: number[]
  /** True when the object is a form control. */
  form: boolean
  /** Identity of the PDF that owned the recovered object. */
  sourcePdfId?: string
  /** Canonical strength of the source-container identity. */
  sourcePdfIdState?: 'exact' | 'missing' | 'malformed'
  /** Stable identity of the source annotation, when the import retained one. */
  sourceAnnotationId?: string
  /**
   * Stable display ordinal of a direct source annotation within its
   * subtype/rectangle tuple on its source page.
   */
  sourceAnnotationOrdinal?: number
  /** Stable identity of a recovered page-content object. */
  sourceObjectKey?: string
  /** Present when the tombstone represents recovered page content. */
  sourceObjectKind?: PdfHandledSourceObjectKind
  /**
   * How the tombstone identifies its source object.
   *
   * `exact` identities resolve without a geometry fallback. `legacy-geometry`
   * is the one explicitly permitted fallback and must resolve to one unique
   * source object. `missing` and `malformed` are fail-closed states.
   */
  sourceIdentityState?: 'exact' | 'legacy-geometry' | 'missing' | 'malformed'
  /** Rectangle in rendered-page pixels, used to redact baked appearances. */
  canvasRect?: number[]
}

/** Original PDF container retained in memory for lossless page operations.
 *  Deliberately excluded from project serialization: the raster layers remain
 *  the editable source of truth, while this preserves untouched pages. */
export interface PdfSourceFile {
  bytes: Uint8Array
  fileName: string
  pageCount: number
  /**
   * Identity of this retained PDF container. Layer provenance carries the same
   * identity so a layer copied from another PDF is never matched against the
   * destination document's source bytes.
   */
  sourcePdfId?: string
  /** Zero-based page indices rendered into this document. */
  importedPages: number[]
  /**
   * One-based pages whose annotation recovery exceeded a safe bound.
   * PDF export fails closed for these pages instead of dropping unrecovered
   * link targets or form semantics.
   */
  annotationOverflowPages?: number[]
  /**
   * True when the bookmarks or the named destinations of the source could not
   * be recovered completely. The loss is document-wide, so PDF export fails
   * closed for the whole document.
   */
  navigationIncomplete?: true
  /** Bookmarks of the imported PDF, written back by a structured export. */
  outline?: PdfSourceOutline[]
  /** Named destinations of the imported PDF, written back by a structured export. */
  namedDestinations?: PdfSourceNamedDestination[]
}

export interface ImageMetadata {
  fileName: string
  mimeType: string
  fileSize: number
  lastModified?: number
  format: string
  fields: ImageMetadataField[]
  rawXmp?: string
  /** Photoshop-style File Info fields that can be edited and written back to exports. */
  editable?: EditableImageMetadata
  /** True after File Info has been changed inside the editor. */
  edited?: boolean
  warnings?: string[]
}

// ---------- Document ----------
export type ProofProfileId = 'srgb' | 'display-p3' | 'adobe-rgb' | 'cmyk-swop' | 'gray-20' | 'custom-rgb' | 'custom-cmyk'

export interface ProofSettings {
  enabled: boolean
  gamutWarning: boolean
  profile: ProofProfileId
  intent: 'relative' | 'perceptual' | 'saturation' | 'absolute'
  blackPointCompensation: boolean
  simulatePaperColor: boolean
  /** Matrix-shaper RGB ICC primaries, row-major XYZ PCS matrix. */
  customMatrix?: [number, number, number, number, number, number, number, number, number]
  customProfileName?: string
  /** Key into the engine's loaded-ICC registry (registerIccProfile) for
   *  custom-cmyk destinations; keeps ProofSettings serializable. */
  customIccKey?: string
  /** Gamut-warning fill colour as 0-255 RGB (Proof Setup, Photoshop parity);
   *  defaults to 50% gray. Display-only — never touches layer pixels. */
  gamutColor?: [number, number, number]
}

export interface ViewportState {
  zoom: number; panX: number; panY: number; rotation?: number
  /** true/undefined = never explicitly viewed (auto fit on first display);
   *  false = user zoomed/panned/fitted → view is sticky per-document */
  autoFit?: boolean
}

// ---------- Frame Animation ----------
/** One frame of a frame-animation timeline. Each frame stores per-layer
 *  overrides (visibility / opacity / position) that get applied to the real
 *  layers when the frame becomes active. */
export interface AnimFrame {
  id: string
  name: string
  /** frame duration in milliseconds */
  delayMs: number
  /** per-layer overrides for this frame */
  layers: Record<string, { visible?: boolean; opacity?: number; x?: number; y?: number }>
}

export interface PsDocument {
  /** Offline embedded design tokens; kit updates propagate to linked layers. */
  linkedDesignStyles?: import('./linked-design-styles').LinkedDesignStyle[]
  /** Multiple named, document-space export artboards (shared editable layer stack). */
  artboards?: import('./artboards').Artboard[]
  /** Editable Count Tool annotations kept outside document pixels. */
  countMarkers?: import('./count-markers').CountMarker[]
  activeArtboardId?: string | null
  /** Whether non-exporting artboard bounds appear over the main canvas. */
  showArtboardOutlines?: boolean
  /** Editable rectangular slices and hotspots, persisted in .zproj.json. */
  webRegions?: import('./web-assets').WebRegion[]
  /** Currently focused web region for synchronized canvas/inspector selection (view state). */
  activeWebRegionId?: string | null
  id: string
  name: string
  width: number
  height: number
  /** Physical document resolution metadata (Photoshop-style Resolution). */
  resolutionPpi?: number
  /** Raster layer storage currently used by the editor. Kept explicit so the
   * UI/project format never claims a higher working precision than is real. */
  workingBitDepth?: 8 | 16 | 32
  /** Original decoded component depth when known (for example 16-bit TIFF/PSD
   * imported into today's 8-bit working raster). */
  sourceBitDepth?: number
  /** Opaque Photoshop image-resource blocks retained from imported PSD/PSB. */
  psdImageResources?: string[]
  /** IDs of editable Photoshop path resources imported with this document.
   * Used to recognize deleted paths without dropping opaque compound paths. */
  psdEditablePathResourceIds?: number[]
  /** Photoshop global layer-mask payload retained for lossless native project round-trip. */
  psdGlobalLayerMaskData?: string
  /** Document-wide Photoshop linked-object and other tagged layer-info blocks. */
  psdGlobalAdditionalInfo?: string[]
  /** Untagged Photoshop PSB global version-16 descriptor, retained as base64. */
  psdGlobalOpaqueTail?: string
  /** Original Photoshop 32-bit HDR tone-preview settings, base64. */
  psdColorModeData?: string
  /** Original Photoshop color mode for compatible ICC/resource preservation. */
  psdSourceColorMode?: number
  /** Original Photoshop RGB spot/alpha planes in base64, for same-depth same-size export. */
  psdExtraMergedChannels?: string[]
  /** Opaque Photoshop folder delimiters / zero-channel adjustment records.
   * Re-exported only while original source layer ordering remains unchanged. */
  psdSectionMarkers?: Array<{
    kind?: 'group' | 'adjustment'
    beforeLayerIndex: number
    name: string
    opacity: number
    visible: boolean
    blendKey: string
    additionalInfo: string[]
    blendingRanges?: string
  }>
  /** Original drawable-layer IDs in Photoshop storage order. */
  psdSectionLayerOrder?: string[]
  /** Source-file EXIF/XMP/IPTC/ICC/container metadata captured before decoding. */
  metadata?: ImageMetadata
  /** Original PDF bytes for lossless page operations. Not serialized. */
  pdfSource?: PdfSourceFile
  /** Durable ownership of the retained PDF, serialized without its bytes. */
  pdfSourceOwnership?: PdfSourceOwnership
  /** Recovered PDF objects deleted by the user. */
  pdfHandledAnnotations?: PdfHandledAnnotation[]
  /** Working canvas color space. The current default is sRGB; Display-P3 is
   * capability-probed separately before any future wide-gamut migration. */
  workingColorSpace?: 'srgb' | 'display-p3'
  /** View-only soft-proof configuration; never baked into pixels or exports. */
  proof?: ProofSettings
  layers: Layer[]            // index 0 = bottom
  activeLayerId: string | null
  /**
   * Multi-layer selection. `activeLayerId` is the primary/anchor layer.
   * `undefined` is a legacy single-layer selection; `[]` or `null` is an
   * explicitly empty selection.
   */
  selectedLayerIds?: string[] | null
  selection: SelectionState | null
  channelView: ChannelView
  /** Editing target from the Channels panel; 'composite' edits everything. */
  channelTarget: ChannelTarget
  /** When set to a saved channel ID, painting/fill writes into that channel's
   *  mask instead of layer pixels (Photoshop-style channel editing). */
  channelEditingTarget: string | null
  savedChannels: SavedChannel[]
  view: ViewportState
  history: { states: HistoryState[]; index: number }
  /** History/Art History Brush source marker; view/tool state, not itself undoable. */
  historyBrushSourceIndex?: number
  /** Named durable History snapshots. */
  historySnapshots?: HistorySnapshot[]
  /** Per-document override for the global automatic-first-snapshot preferences. */
  historySnapshotAutoPolicy?: HistorySnapshotAutoPolicy
  /** When set, History/Art History Brush marked-source mode reads this snapshot instead of the rolling history index. */
  historyBrushSnapshotId?: string | null
  /** Photoshop-style Layer Comps stored with the document. */
  layerComps?: LayerComp[]
  /** Most recently applied Layer Comp, used by the panel highlight. */
  activeLayerCompId?: string | null
  /** Ephemeral state captured immediately before a Layer Comp is applied. */
  lastLayerCompState?: HistoryState | null
  dirty: boolean
  // live preview (dialog driven)
  previewFilter: { layerId: string; type: FilterType; params: Record<string, any> } | null
  previewAdjustment: { type: AdjustmentType; params: Record<string, any> } | null
  /** document guides (rulers) — view-state, not undo-tracked */
  guides: Guide[]
  /** Persistent numbered Color Sampler points, stored in document coordinates. */
  colorSamplers?: { id: string; x: number; y: number }[]
  /** Canvas annotations (sticky notes / text callouts) created with the Note tool. */
  notes?: Note[]
  /** Saved ruler/measurement sets for inspection/export. */
  measurements?: SavedMeasurement[]
  /** Named editable vector paths, Photoshop Paths-panel style. */
  savedPaths?: SavedPath[]
  /** frame animation — absent/empty = static document */
  frames?: AnimFrame[]
  _epoch: number
  _stroke: HTMLCanvasElement | null
  _strokeLayerId: string | null
  _strokeErase: boolean
  _strokeOpacity: number
  /** Photoshop-style painting blend mode applied when the live stroke is
   * previewed and committed. Erasers still force destination-out. */
  _strokeBlendMode: BlendMode
  _strokeBbox: Rect | null
  /** Toolbox background colour captured when an eraser stroke begins — an
   *  eraser under a colour editing target paints it into the targeted
   *  components instead of subtracting alpha. */
  _strokeBgColor: string | null
  /** stroke content version — bumped per dab so live preview cache keys stay fresh */
  _strokeV: number
  /** LIVE layer-drag state (move tool): while set, compositeDocument renders a
   *  cached below/stack/above split instead of the full pipeline — the drag
   *  stays 60fps smooth. Built by buildLiveDrag() in engine/document.ts. */
  _liveDrag: LiveLayerDrag | null
}

/** cached split used for interactive layer dragging:
 *  below   = exact composite of layers beneath the dragged layer (static)
 *  stack   = prepared pixels of the dragged layer (mask/smart-filters baked, static)
 *  above   = composite of layers above rendered over transparent (static)
 *  clipMask = for a dragged CLIPPED child: the clip-base's prepared canvas —
 *            a doc-space alpha mask that stays FIXED while the content
 *            translates (the mask is applied at draw time in the live path,
 *            matching what the full pipeline renders on commit) */
export interface LiveLayerDrag {
  layerId: string
  dx: number
  dy: number
  below: HTMLCanvasElement
  stack: HTMLCanvasElement
  /** Document-space origin of stack's local (0,0). Normally 0/0 for a
   *  prepared document-sized stack; raster move drags can point directly at
   *  the full un-clipped layer canvas so off-frame pixels survive re-entry. */
  stackX?: number
  stackY?: number
  above: HTMLCanvasElement
  blendMode: string
  opacity: number
  clipMask?: HTMLCanvasElement | null
  /** live SCALE/ROTATE/SHEAR preview (on-canvas free-transform drag): when
   *  set, `stack` is drawn transformed about the doc-space anchor (ax, ay) —
   *  p → a + R·S·K·(p − a), where K is the optional shear matrix — instead of
   *  translated by dx/dy (dx/dy stay 0). Shear values are tangents. */
  liveTransform?: {
    sx: number
    sy: number
    rotation: number
    ax: number
    ay: number
    /** tan(shear angle) applied on X as a function of Y */
    shearX?: number
    /** tan(shear angle) applied on Y as a function of X */
    shearY?: number
  } | null
}

// ---------- Tool architecture ----------
export interface PointerInfo {
  docX: number
  docY: number
  rawX: number
  rawY: number
  shift: boolean
  alt: boolean
  ctrl: boolean
  meta: boolean
  pressure: number
  /** Stylus tilt in degrees (-90..90); zero for mouse/touch. */
  tiltX: number
  tiltY: number
  /** Barrel rotation in degrees when the device/browser reports it. */
  twist: number
  button: number
  pointerType: string
  isStart: boolean
  isEnd: boolean
}

export interface Tool {
  id: ToolId
  /** Human-readable tool name (optional; tool definitions carry the canonical label) */
  label?: string
  onActivate?(): void
  onDeactivate?(): void
  onPointerDown?(p: PointerInfo): void
  onPointerMove?(p: PointerInfo): void
  onPointerUp?(p: PointerInfo): void
  onDoubleClick?(p: PointerInfo): void
  onKeyDown?(e: KeyboardEvent): boolean | void
  /** called every overlay frame; draw in screen space. mouse = last screen pos or null */
  renderOverlay?(ctx: CanvasRenderingContext2D, view: ViewportState, w: number, h: number, mouse: { x: number; y: number } | null): void
  /** drawn on the always-on-top cursor layer at input rate (brush rings, precise crosshairs) */
  renderCursor?(ctx: CanvasRenderingContext2D, view: ViewportState, w: number, h: number, mouse: { x: number; y: number } | null): void
  /** cursor css */
  cursor?: string
  /** needs an active raster-capable layer */
  requiresLayer?: boolean
}

export interface ToolDef {
  id: ToolId
  label: string
  group: number
  shortcut: string
  icon: string  // lucide icon key
  options: ControlDef[]
  defaults: Record<string, any>
  cursor?: string
  requiresLayer?: boolean
}

// ---------- Dialogs ----------
export type DialogType =
  | 'help-guide' | 'new-doc' | 'image-size' | 'canvas-size' | 'export' | 'export-layers' | 'web-assets' | 'artboards' | 'raw-batch-export' | 'prompt' | 'photo-library' | 'design-library' | 'bulk-design' | 'duplicate-layer' | 'stroke-selection' | 'transform' | 'puppet-warp' | 'apply-image' | 'calculations' | 'proof-setup' | 'pdf-pages'
  | 'curves' | 'levels' | 'brightness-contrast' | 'exposure' | 'vibrance'
  | 'hue-saturation' | 'color-balance' | 'black-white' | 'photo-filter'
  | 'channel-mixer' | 'selective-color' | 'gradient-map' | 'posterize'
  | 'threshold' | 'camera-raw' | 'invert' | 'shadow-highlight'
  | 'color-lookup' | 'equalize' | 'desaturate' | 'hdr-toning'
  | 'gaussian-blur' | 'motion-blur' | 'radial-blur' | 'box-blur' | 'smart-sharpen'
  | 'add-noise' | 'median' | 'dust-scratches' | 'mosaic' | 'crystallize'
  | 'find-edges' | 'emboss' | 'wind' | 'oil-paint' | 'high-pass'
  | 'custom-kernel' | 'minimum' | 'maximum' | 'twirl' | 'wave' | 'spherize'
  | 'clouds' | 'lens-flare' | 'newsprint' | 'vignette' | 'bloom'
  | 'chromatic-aberration'
  | 'color-range' | 'select-mask' | 'content-aware-fill' | 'batch' | 'script-console'
  | 'shortcuts' | 'about' | 'vanishing-point' | 'ai-upscale'
  | 'liquify' | 'content-aware-scale' | 'match-color'
  | 'plugin-manager' | 'ai-generate' | 'ai-tools'
  | 'layer-styles'
  | 'detect-objects'
  | 'customize-toolbar' | 'all-tools' | 'recovery'

export interface DialogInstance {
  id: string
  type: DialogType
  props?: Record<string, any>
}

// ---------- Actions (automation) ----------
export interface ActionStep {
  op: string
  args: Record<string, any>
  label: string
}
export interface PsAction {
  id: string
  name: string
  steps: ActionStep[]
  created: number
}

// ---------- misc ----------
export interface BrushSettings {
  size: number
  hardness: number      // 0..100
  opacity: number       // 0..100 per stroke
  flow: number          // 0..100 per dab
  spacing: number       // % of size
  color?: string
}

export interface ExportOptions {
  format: 'png' | 'jpeg' | 'webp' | 'pdf'
  quality: number       // 0..100
  scale: number
  fileName: string
  /** False strips editable File Info fields from the exported raster. */
  includeMetadata?: boolean
  /** PDF only: emit shape layers as native PDF paths instead of flattening. */
  vectorShapes?: boolean
}
