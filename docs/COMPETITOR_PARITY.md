# Cross-application feature parity matrix

**Documentation refresh:** 8 December 2026. The feature inventory reflects repository documentation and implementation notes available for this refresh; it is **not** a fresh line-by-line source audit or a guarantee of runtime parity. The earlier implementation snapshot was dated 14 October 2026. Verify each ✓/◐ against the current build and fixtures before release. A verified **Status update — 2026-12-14** section near the top of this file records what the 2026-12-13/14 change record changed and what remains open. This matrix complements the [85-tool Photoshop-oriented audit](../TOOL_PARITY.md) and the [format-specific limitations](FEATURES_AND_FORMATS.md).

**Compared products:** Adobe Photoshop (desktop), **GIMP 3.2**, **Adobe Fireworks CS6** (legacy/discontinued), Adobe Illustrator (desktop), and **PhotoCraft** (the `storytold/photocraft` open-source Photoshop-targeting editor). See the [companion comparison of Canva, Adobe Express, Figma, Affinity, Photopea, Pixlr, Krita, Inkscape and Clip Studio Paint](CREATIVE_SUITE_PARITY.md) for template, publishing, UI-design and drawing workflows. Fireworks is compared against CS6, not a current Adobe release. Competitor columns identify whether each product has that *kind* of workflow; they do **not** imply compatible file formats or identical semantics.

## Legend

- **✓** = usable native workflow exists for the stated feature (with normal caveats).
- **◐** = a related workflow exists, but it is limited, indirect or does not preserve the same editability.
- **—** = no corresponding native workflow identified, or not a primary capability.
- The **Studio** column rates current behavior; **a feature name, recognized file extension, dialog or optional bridge does not by itself earn ✓**. External installed programs, downloads and optional ComfyUI workflows are not treated as built-in parity.
- The **Other products** columns are reference capability checks, not exhaustive compatibility tests.

## Status update — 2026-12-14

**Scope:** verification of the 2026-12-13/14 change record against the current tree at `12c558a`. Every claim below was re-checked in source or by running the stated test; nothing here is inherited from the change record alone. This section supersedes conflicting statements in the older sections; the historical analysis is retained, not rewritten.

**Now at parity (verified in source or by test):**

- **Blend modes — 25 Photoshop modes, GPU-computed.** Typed `BlendMode` union (`src/editor/types.ts`), 25-entry `BLEND_MODES` list (`src/editor/constants/tools.ts`), GPU shader table (`src/editor/engine/gl/gl-composite.ts`, shader modes 17–24), the Fireworks layer-properties blend list, PDF export null-map (the 8 new modes map to `null`) and PSD export keys (`APP_TO_PSD` in `src/editor/formats/psd.ts`). `dissolve` is **withheld** (stochastic; it appears only in the XCF mode-name table, not as an exposed mode). Paint.NET variants were **not** added.
- **Adjustment layers — 21 types** (`AdjustmentType` union), live, maskable and reorderable.
- **Layer styles — 10 FX effects** (`LayerFX`: drop shadow, inner shadow, outer glow, inner glow, bevel & emboss, satin, color overlay, gradient overlay, pattern overlay, stroke) live with a dialog, Copy/Paste/Clear Layer Style menu items and project serialization.
- **Tools — 7 new ids** (`note`, `add-point`, `delete-point`, `convert-point`, `star`, `custom-shape`, `adjustment-brush`) in the `ToolId` union and `TOOL_DEFS`; the shape tool now has a 23-shape registry (`SHAPE_PRESETS`) and a visual `ShapePicker` with canvas previews.
- **Brush engine** — color dynamics, transfer, wet edges, build-up, pulled-string smoothing, brush pose, bounded stroke replay, and Define Brush from Selection (session-only tips, cap 8).
- **Command registry foundation** — 47 typed commands with a dispatcher and a Ctrl+Alt+Shift+P palette; menus route through the registry.
- **Render corpus** — `npm run test:corpus`: CPU oracle with sha256-pinned fixtures covering the 25 blend modes, opacity, masks, clipped stacks and compositing. Re-run 2026-12-14: **34 passed / 0 failed** (exit 0). GPU-vs-CPU cross-test wired 2026-12-15 (`npm run test:corpus:gpu`): **34/34 pass** with a per-channel tolerance; it caught and fixed a source-alpha bug in the oracle and wrong Color/Luminosity shader branches.
- **History** — 256 MiB byte budget + 50-state cap (`MAX_HISTORY_BYTES`, `MAX_HISTORY`) and per-state canvas-view restore (zoom/pan/rotation), `fdc0910`.
- **P0 audits** — symmetry is axis-based (no delete-guard needed, `SYMMETRY-AUDIT.md`); canvas/layer context menus compliant; sliders release on mouse-up; all 13 formerly-broken tools verified working (`BROKEN-TOOLS-VERIFICATION.md`); transform interpolation and crop/clipping semantics honored.
- **Classic rail** — workflow-grouped tool rail with tooltips, separators and live shortcut badges.
- **Transform Again — full parity** — Edit → Transform → Again with Ctrl+Shift+T, command-registry entry, explicit/multi-layer targets, fresh group pivots and single-step History.
- **GPU corpus cross-test** — `window.__corpusRenderGpu` + `npm run test:corpus:gpu`; 34/34 pass on 2026-12-15.

**Remains open / deferred:** the `dissolve` blend mode (stochastic, deliberately withheld).

**Doc claims disproved by audit:** none found. The conservative ✓/◐/— ratings survived the 2026-12-13/14 work — no row claimed something the code does not support, and no row was found that the change record invalidated. Rows updated in place below are refinements (new evidence for existing ratings), not corrections of false claims. The one stale factual reference found was the "76-tool" audit link count, corrected to 85 per `TOOL_PARITY.md`.


## Additional popular and adjacent editors

The [Canva and creative-suite companion chart](CREATIVE_SUITE_PARITY.md) scores **nine additional competitors** separately so this Photoshop/Fireworks-focused matrix remains readable. Its highest-impact *missing* Studio workflows are **editable design templates, brand kits, component instances, responsive auto-layout and true independent page models**. It also distinguishes Canva/Adobe Express **cloud publishing and collaboration** from local-first image editing, and compares painting/animation gaps with Krita and Clip Studio Paint. No new editor features are implied by this documentation update.

## Missing-first implementation backlog

The following workflows are still **absent** rather than merely incomplete; prioritize these before polishing already working Photoshop-style tools.

| Missing functionality | Reference app | First complete milestone |
|---|---|---|
| **Full multi-artboard/page document architecture** | Illustrator, Fireworks | Artboards now have per-page layer inclusion and Layer-Comp-linked Normal/Hover/Pressed previews with CSS image swaps. **Still missing:** separate layer trees, outside-canvas artboards, native state inheritance and project interchange |
| **Native Fireworks layered PNG import/export** | Fireworks CS6 | Detect Fireworks metadata, preserve editability when supported, and warn before flattening |
| **Full Fireworks states / interactive prototypes** | Fireworks CS6 | Basic Layer-Comp-based Normal/Hover/Pressed exports and CSS rollover previews exist. **Still missing:** native Fireworks States objects, transitions, symbol inheritance, page navigation and editable interchange |
| **Vector Live Paint (remaining gaps)** | Illustrator | The initial editable vector-face fill/recolor workflow is implemented in PR #155. Complete parity still needs gap detection/closure, open paths, nested compounds, direct canvas bucket interaction, richer per-region fills and source-edge editing. |
| **Full gradient mesh editor** | Illustrator | ◐ | Shape objects support editable 2–12 row/column color meshes, per-node color/opacity, normalized positioning, Direct Selection node dragging, midpoint row/column insertion, premultiplied-alpha bicubic Catmull–Rom colour interpolation and vector-shape clipping. **Still missing:** curved mesh patches, tangent handles, arbitrary insertion placement and native AI mesh round-trip fidelity. |
| **Full Illustrator AI round-trip writer** | Illustrator | Loss-aware preservation of editable vector appearance and artboard structure |
| **Native ICC-managed CMYK/spot separations** | Illustrator, Photoshop | Editable press-color documents rather than approximate RGB previews |

**No longer entirely missing:** basic rectangular **web slices/hotspots** have canvas tools and a File-menu editor, while **artboards/pages** now also have a working main-canvas Artboard tool plus File-menu settings, native persistence and regional raster export. Both remain **partial parity**, not native Illustrator/Fireworks project support.


## PhotoCraft comparison — missing and partial workflow focus

**Reference:** [PhotoCraft](https://github.com/storytold/photocraft) and its published [capability assessment](https://github.com/storytold/photocraft/blob/main/docs/target-app-parity.md), [gaps](https://github.com/storytold/photocraft/blob/main/docs/gaps.md), and [UI audit](https://github.com/storytold/photocraft/blob/main/docs/ui-parity.md), inspected 14 October 2026; this reference was not independently re-audited for this refresh. PhotoCraft's `0.6.0` reference materials describe **alpha**, not complete Photoshop equivalence. Different stacks (PhotoCraft native Rust/egui, Studio web/Electron) mean the same UI name is not proof of identical behavior.

| Workflow / gap | Studio | PhotoCraft | Action to reach parity |
|---|:---:|:---:|---|
| Photoshop-like desktop workspace, tool rail, menus, document tabs | ◐ | ◐ | **Studio:** interactive Essentials inspector and dense toolbar; **still not pixel-identical** to current Photoshop. Verify placements, scaling, keyboard and docking on real desktop displays. |
| Flexible panels: float, dock, tab groups and layout persistence | ◐ | ◐ | **Studio:** eight dock locations, individual floating panels, content-fit sizing and persisted layouts; Photoshop preset has two primary stacks plus an optional independently sized second column that can itself split into separately resizable upper/lower groups. All four tab groups support cross-group drag/drop, saving, export and narrow-window folding, alongside a collapsible icon rail. **Studio now offers separate per-workspace panel and tool layout locks** without blocking normal editing. WorkspaceManager workspace CRUD/selection fixtures landed 2026-12-27 (`77ee402`) via validate-workspace-manager.ts — preset loading, setWorkspace guards, create/update/delete with protected-essentials and current-workspace fallback, and duplicateWorkspace copy semantics. **Missing:** unrestricted arbitrary multi-column/tab-group docking. |
| Color, adjustments, properties, layers and history inspector stacks | ✓ | ◐ | Studio renders real panels in a two-stack Photoshop layout, not placeholders. PhotoCraft documents incomplete Color panel and floating-panel grouping; neither is a Photoshop-equivalent guarantee. |
| 3D LUT interchange formats | ✓ | ✓ | **Studio:** Color Lookup imports Adobe/Resolve `.cube`, Autodesk Lustre/Flame `.3dl` (including the `Mesh <inBits> <outBits>` declaration and the **shaper** input row) and SpeedGrade `.look`, with UTF-16 byte-order-mark decoding and tetrahedral sampling. The `.3dl` shaper curve is kept exact and applied at sample time instead of being baked onto the cube grid. **Missing:** 1-D `.cube` shaper sections, 3D LUT export and per-LUT metadata fields. |
| HDR Toning adjustment layer | ✓ | ✓ | **Studio:** Exposure/Gamma and Local Adaptation (base/detail split in log luminance, re-keyed to the scene's own middle grey), on 8-bit sRGB and 32-bit scene-linear buffers. **Missing:** a user-editable toning curve and a separate edge-glow pass. |
| Desaturate adjustment layer | ✓ | ✓ | **Studio:** available as a destructive adjustment and as an adjustment layer, with two distinct neutral definitions (Rec.709 luminance and HSL lightness). **Missing:** per-channel desaturate weights. |
| Blur throughput on large documents | ✓ | ✓ | **Studio:** the shared blur core was rewritten — an unclamped middle region in the row pass, a transposed cache-resident strip in the column pass and a fused interleaved RGB path — for roughly **2×** the previous throughput at 1024×1024, with byte-identical output. |
| Brush responsiveness / pen pressure and feel | ◐ | ◐ | Studio's brush engine now includes color dynamics, transfer, wet edges, build-up, pulled-string smoothing, brush pose and bounded stroke replay, plus Define Brush from Selection (session tips, cap 8); large-document pressure/tilt, spacing and latency benchmarks are still outstanding. PhotoCraft also documents brush lag and feel gaps. |
| PSD/PSB deep, editable interchange with Photoshop | ◐ | ◐ | Both can open/edit meaningful PSD structures but **neither establishes universal Photoshop round trips**. Add a shared oracle corpus with Photoshop-authored fixtures, Smart Objects, type, CMYK, adjustment and complex masks; never conflate file opening with object fidelity. |
| Artboards within one document | ◐ | ✓ | **Studio:** named artboards on the main canvas (create/move/resize/nudge), per-artboard layer inclusion via `artboardId`, previews and individual raster exports. **Still missing:** independent layer trees/canvases and off-canvas page authoring; PhotoCraft documents working artboards. |
| Native Photoshop Actions `.atn` import/export | ◐ | ◐ | **Closed in Studio:** the Actions panel loads and writes `.atn` — version 16 read/written, the version 12 (Photoshop 5) legacy dialect read — with a full Action Descriptor reader/writer, 33 Photoshop events mapped to studio operations, parameters clamped to the studio's control ranges, and steps the studio cannot play faithfully kept verbatim and preserved on re-export. PhotoCraft also reports mapped `.atn` actions; its mapping is likewise not exhaustive. Remaining for both: conditional steps, plug-in events and full event coverage |
| Camera Raw and lens corrections | ◐ | ◐ | Studio has RAW development and lens work but not verified full camera-model/codec coverage; PhotoCraft also records Camera Raw depth gaps. |
| CMYK/Lab/ICC color-managed editing | ◐ | ◐ | Studio's editing pipeline remains primarily RGB; PhotoCraft has CMYK/Lab infrastructure, but its published Photoshop oracle still identifies color/adjustment discrepancies. |
| Editing selected colour channels (multi-channel editing) | ◐ | ✓ | Studio targets native colour channels (R/G/B subsets) as the editing target so raster tools, bucket, gradient, Fill, adjustments and filters write only the selected planes with the rest byte-exact; clipboard carries component planes; Curves/Levels offer combined entries (RG/RB/GB). Paint into saved channels is supported from the Channels panel. Refusals for transforms/camera-raw/hdr-toning are transactional. RGB-only, 8/16/32-bit. PhotoCraft lets several native colour channels be combined as an editing target across RGB/CMYK/Lab. |
| Select and Mask, Content-Aware Fill and Vanishing Point workspaces | ◐ | ◐ | Studio must distinguish dedicated interactive workspaces from a set of tool dialogs. PhotoCraft likewise records parameter-dialog versus workspace gaps. |
| Photoshop UXP and native binary plug-ins | ◐ | — | Studio's limited compatibility bridge is not full UXP/.8BF. PhotoCraft documents no native .8BF or UXP host. |
| Multi-page Fireworks design / Illustrator Shape Builder / editable vector tracing | — / ◐ | ? | These are **Studio gaps** from the matrix below; PhotoCraft's Photoshop-oriented audit is not evidence of equivalent Fireworks/Illustrator behavior. Test before scoring. |

Here **?** means unverified from PhotoCraft's referenced audit; ratings are qualitative rather than percentages. Items labelled ◐ can be usable, but need representative round-trip or interaction tests. Studio's Photoshop workspace only changes interface organization; it does **not** import Photoshop code or imply feature equivalence.

**Attribution:** PhotoCraft is MIT **or** Apache-2.0 licensed and is credited here as *inspiration*, not as a source of code. The LUT, HDR Toning, blur and Photoshop Actions `.atn` work above was reimplemented in Studio's own code structure from the published file-format specifications and observed behaviour, and Studio ships no PhotoCraft code. See [ATTRIBUTIONS.md](ATTRIBUTIONS.md).

## Implemented, partial and missing compared with other editors

| Workflow | Studio | Photoshop | GIMP | Fireworks CS6 | Illustrator | What Studio has / still lacks |
|---|:---:|:---:|:---:|:---:|:---:|---|
| Raster layers, blending, masks, editable effects | ✓ | ✓ | ✓ | ✓ | ◐ | Native layer stack, masks, 21 adjustment-layer types, 10 live layer-style FX (dialog + copy/paste + serialization), 25 GPU-computed blend modes and Smart Objects/Filters; operation-depth restrictions still apply. |
| Retouch / healing / content-aware operations | ✓ | ✓ | ◐ | ◐ | ◐ | Dedicated painting and selection tools exist; learned model quality, very-high-depth and edge cases differ. |
| Full-fidelity PSD / PSB interoperability | ◐ | ✓ | ◐ | ◐ | ◐ | Studio now includes a PSD Import/Export plugin and reads/writes selected layered PSD/PSB (8-/16-bit RGB, simple 32-bit Float32 RGB with preserved Photoshop-origin `hdrt` color-mode metadata). Native Photoshop text, adjustments, Smart Objects, CMYK and complex HDR are **not** fully interchangeable; native layer groups landed 2026-12-25 (engine + Layers panel UI; PSD folder ancestry decodes to native groups, `a393efa`) and PSD export embeds ICC (`083c189`). |
| GIMP XCF editable round-trip | ◐ | ◐ | ✓ | — | — | Studio's XCF parser reconstructs supported **raster layers**; it does not implement full GIMP live effects, group semantics or XCF export. |
| Fireworks native *layered PNG* (pages/states/objects) | — | ◐ | ◐ | ✓ | ◐ | Standard PNG decoding gets rendered image pixels; it **does not** reconstruct Fireworks editable objects, page/state metadata, symbols or slices. No Fireworks layered-PNG importer/exporter is present. |
| Illustrator AI/EPS/PDF editable round-trip | ◐ | ◐ | ◐ | ◐ | ✓ | Studio's AI/EPS/PDF parser extracts compatible PDF images/text or previews; unsupported PostScript/vector objects and artboard structures are not preserved. **Opening .ai is not Illustrator-native editing.** |
| Editable Bézier paths, simple shapes and text | ✓ | ✓ | ✓ | ✓ | ✓ | Pen/Freeform/Curvature, saved Paths, shape layers and native editable text; not advanced typography or print/vector design parity. |
| Boolean construction across independent vector shapes / Shape Builder | ◐ | ◐ | ◐ | ✓ | ✓ | Studio now combines multiple selected unlocked closed Shape layers in the Layers-panel Pathfinder (Union, Subtract, Intersect, Exclude/XOR), including rectangles, rounded rectangles, ellipses, polygons, stars and closed custom paths. Divide and interactive Shape Builder extract editable regions; Trim assigns atomic faces to the uppermost covering source; Merge unions matching-appearance shapes. Generated results are inserted at the original selection position and originals are retained hidden for recovery. Trim/Merge currently require adjacent selected layers, closed filled shapes and simple operands. **Still missing:** nested compound operands, independent appearance per component, Crop/Outline and Bézier-preserving boolean reconstruction. Live Paint region recoloring is implemented separately; see the Live Paint row below. |
| Advanced vector fills (freeform gradients / gradient mesh) | ◐ | ◐ | ◐ | ◐ | ✓ | Studio now has an initial editable triangular-interpolation gradient mesh with direct node dragging plus row/column insertion/removal; Illustrator-style curved freeform-gradient fields and advanced mesh topology remain incomplete. |
| Live Paint faces / region-based vector recoloring | ◐ | — | — | ◐ | ✓ | Studio can create a Live Paint object from adjacent selected closed filled Shape layers. Bounded faces retain independent editable vector fills, source boundaries remain vector strokes, and each region can be recolored from the Layers panel without rasterizing. Original source layers are retained hidden for recovery. The first implementation conservatively requires fully opaque fills, normal layer blending, no layer effects/masks/clipping, and centered strokes. Remaining gaps: live gap detection/closure, open-path support, nested compound operands, per-region opacity/gradient/pattern fills and robust source-edge editing. |
| Automatic raster-to-*editable-vector* tracing | ◐ | ◐ | ◐ | ◐ | ✓ | Basic monochrome silhouette tracing now creates editable Bézier saved paths from raster input, with Otsu/fixed threshold, dark/light polarity, transparent-pixel exclusion, minimum-area filtering, simplification, disconnected regions and hole contours. **Still missing:** palette/full-colour tracing, richer edge/corner controls and semantic segmentation. The separate Vector Trace Guide remains a raster aid. |
| Multiple artboards / pages in **one document** | ◐ | ✓ | ◐ | ✓ | ✓ | Studio now stores named artboards with a direct canvas Artboard tool, **per-page layer inclusion**, previews and raster exports. A single master canvas and layer stack remain shared; there are no true independent page trees, page-local object positioning or native Illustrator/Fireworks round trips. |
| Reusable linked symbols, shared design components / master pages | ◐ | ◐ | ◐ | ✓ | ✓ | Smart Objects and layer comps are related, but Studio lacks a dedicated linked symbol-instance library and shared master-page inheritance. |
| Interactive UI states / rollover prototype workflow | ◐ | ◐ | ◐ | ✓ | ◐ | Artboards can reference Normal/Hover/Pressed Layer Comps, preview states and export separate images plus a standalone CSS rollover HTML file. No full Fireworks States panel, linked symbols, transitions or page navigation. |
| Web slices / hotspots / image maps | ◐ | ✓ | ◐ | ✓ | ◐ | **Slice and Hotspot canvas tools** draw, select, resize and nudge web regions directly on the image; hotspots support rectangular, circular and click-by-click polygon shapes with draggable polygon vertices, and File → Web Slices & Hotspots edits link metadata and exports slices plus safe HTML image maps with `rect`/`circle`/`poly` areas. Polygon slices landed 2026-12-27 (`3f63cd4`); native Fireworks interchange remains missing. |
| Per-slice web-image optimization and export | ◐ | ✓ | ◐ | ✓ | ◐ | Per-slice format/quality/transparency (`b27cb6f`), deterministic naming (`b03357f`) and export presets (`dc7b5c6`) landed 2026-12-27; Fireworks multi-page/state/slice output remains. |
| Export individual layers/assets | ✓ | ✓ | ◐ | ✓ | ✓ | Export Layers to Files supports selected formats and transparency; not a full UI-asset batch/spec generator or Fireworks state export. |
| Native editable vector/SVG design interchange | ◐ | ◐ | ◐ | ◐ | ✓ | Selected SVG paths/shapes can be parsed; unsupported SVG paint features and AI/EPS/PDF operators may be dropped/approximated. No Illustrator-grade editable AI writer. |
| Color management, CMYK/spot/press workflows | ◐ | ✓ | ◐ | ◐ | ✓ | Studio now ships native color management: sRGB, Adobe RGB, ProPhoto RGB, Rec.2020/709, DCI-P3, Gray, CMYK and Lab; Bradford chromatic adaptation, D50/D65 white-point handling, perceptual/relative/saturation intents, soft proofing and gamut warning, with built-in profiles (sRGB IEC61966-2.1, Adobe RGB 1998, ProPhoto RGB, BT.2020, DCI-P3, Gray Gamma 2.2). Edit > Assign Profile / Convert to Profile wired 2026-12-25 (document-level, rendering intent, 32-bit HDR refused until scene-linear); Export As embeds ICC for TIFF (tag 34675), PNG (iCCP) and PSD (8BIM resource 1037) with an optional convert-to-profile pixel conversion (`083c189`). No full ICC-managed editable CMYK/spot-color separation/overprint workflow. |
| High-depth 16/32-bit raster pipeline | ◐ | ✓ | ✓ | — | ◐ | HDR/Float32/Float16 infrastructure and tested operations exist, but not every retouch tool, importer, compositor combination or export preserves precision. |
| GIMP GEGL / Script-Fu / Python / PDB interoperability | ◐ | — | ✓ | — | — | Studio now ships in-browser GEGL operation compatibility (71 ops), a Script-Fu TinyScheme interpreter with four built-in scripts (Drop Shadow, Inner Glow, Bevel & Emboss, Chrome), and 24 PDB procedures across context, selection, layer, image, filter, color adjustment and transform categories — plus the optional Electron + separately installed GIMP 3 bridge for noninteractive procedures. Not a complete embedded GEGL/GIMP plug-in runtime; Python-Fu is planned, not implemented. |
| GIMP-style interactive transform / selection / paint tools | ◐ | ✓ | ✓ | ◐ | ◐ | Alignment, Rotate, Scale, Shear, Perspective, Unified/Handle/Cage/Warp Transform, Flip, Scissors Select, Foreground Select, Airbrush, Ink and MyPaint Brush are real canvas tools committing through Studio's selection, stroke and transform paths. They are GIMP-familiar, not algorithm-identical: Foreground Select now uses user scribbles, confidence-filtered iterative Lab mixture re-estimation, bounded graph cuts and local colour-line alpha reconstruction, but it is not GIMP's full matting solver; Handle/Cage/Warp edit mesh warps rather than cage or brush-painted deformation, and MyPaint does not run libmypaint brush packs. |
| Native Photoshop UXP and binary plugin ecosystem | ◐ | ✓ | — | — | — | Selected manifest/command/batchPlay compatibility only; neither full UXP runtime nor Photoshop binary filter/plugin compatibility. |

### Highest-value parity gaps (work not yet claimed as implemented)

| Priority | Target | Why it matters | Completion criterion |
|---|---|---|---|
| **High** | **Illustrator: advanced vector construction** | Studio now supports path-level and independent Shape-layer Pathfinder (Union, Subtract, Intersect and Exclude), Direct Selection of compound components, Divide, interactive Shape Builder, Trim and Merge, plus basic monochrome raster-to-editable-path tracing. Trim/Merge require adjacent selected closed filled shapes and simple operands; results preserve stack position while originals remain hidden for recovery. Nested compound operands, per-component appearance, Crop/Outline, live gap detection/closure, open-path support, direct canvas bucket interaction, per-region gradient/pattern fills, single-outline curve reconstruction and full-colour tracing remain missing. | Boolean fixtures for overlaps/holes, primitive and custom paths, editable mask components and source-layer isolation; trace fixtures for disconnected regions, holes, thresholding, transparency, simplification and limits. |
| **High** | **Illustrator: true image-to-vector trace** | The current guide is a raster image and must not be marketed as automatic vectorization. | Trace returns editable Bézier path objects; threshold/color modes, simplification and exports have reference fixtures. |
| **High** | **Fireworks: independent pages, states and design components** | Studio now has page-specific layer inclusion and basic Layer-Comp-driven CSS rollovers, but not separate editable page trees or native states/symbols. | Independent page editing, a dedicated States panel, symbols/master-page inheritance and native Fireworks fixture tests. |
| **High** | **Native format safety and parity** | Flat preview import can look successful while silently discarding editing structure. | Detect Fireworks layered-PNG metadata explicitly and report unsupported structures; preserve supported layers/objects or offer an explicit flatten-only import; AI/EPS/PDF imports accurately report lost vectors. |
| **Medium** | **Fireworks: advanced web assets** | Slices, per-slice optimization, export presets, full layout export and package link validation landed 2026-12-27; native Fireworks layered-PNG metadata interchange is the remaining gap. | Native Fireworks layered-PNG metadata interchange with a genuine CS6 corpus; no silent flattening. |
| **Medium** | **Illustrator: gradients, meshes and typography** | Existing gradients, text and shape layers do not cover Illustrator's vector object/appearance toolchain. | Curved editable gradient meshes/freeform stops, compound paths and per-run typographic styling retained in native project saves. |
| **Medium** | **GIMP: richer XCF and GEGL parity** | Studio now ships 70+ GEGL operations in-browser and an XCF parser (GIMP 2.8–3.0, RGB/grayscale/indexed, 8/16/32-bit, layer hierarchy, masks, guides, parasites). Full XCF export, group/effect/text round-trip fidelity and a complete embedded GIMP runtime remain missing. | Round-trip group/effect/text semantics for supported fixtures; unsupported effects visibly reported; XCF export writer; in-process vs external requirements clear. |
| **Medium** | **Photoshop: PSD/PSB deep interchange** | Studio now includes a PSD Import/Export plugin (layered 8-/16-bit RGB, simple 32-bit Float32 RGB with preserved `hdrt` color-mode metadata). Native Photoshop text, adjustments, groups, Smart Objects, CMYK and complex HDR interchange remain incomplete. | Fixtures for editable type, adjustments, Smart Objects, masks, nested groups and supported high-depth documents with explicit loss reports; Photoshop-authored oracle corpus. |

## Import ≠ editing ≠ export

| Source document | Open/import on Studio | Native editing retained? | Export back to same source document? |
|---|---|---|---|
| Photoshop PSD/PSB | Selected layered files | **Partial:** raster layers and some metadata; original advanced layer descriptors may be opaque | **Partial:** selected layered PSD/PSB; unsupported features warn, rasterize or remain preserved only when unchanged |
| GIMP XCF | Supported XCF variants via dedicated parser | **Partial:** extracted raster layers; original GIMP effects/groups not fully editable | **No native XCF writer** |
| Fireworks layered PNG | PNG pixels via standard image decoder | **No Fireworks object/page/state fidelity** | **Only ordinary raster PNG**, not native Fireworks project metadata |
| Illustrator AI/EPS | Selected PDF-compatible data, extracted assets or fallback preview | **Partial:** some extracted content; most Illustrator objects/artboards/appearances not retained | **No native editable AI/EPS writer** |
| SVG | Dedicated structured SVG parsing for supported elements | **Partial:** supported geometry can become native elements; unsupported effects differ | No guarantee of full editable SVG round-trip |
| Native Studio .zproj.json | Full native project file | **Yes** for supported Studio editing structures | **Yes** in the versioned Studio project format |

**No implied round-trip guarantee:** always retain the original external project file and review import warnings. Embedded previews, document-extension recognition, and optional external applications are distinct from native, lossless editing.

## Evidence / reference points

**Studio source inspected:** [tools and options](../src/editor/constants/tools.ts), [vector-mask operations](../src/editor/engine/vector-mask.ts), [local vector trace guide](../src/editor/ai/local.ts), [AI tools UI](../src/editor/components/dialogs/ai-tools-dialog.tsx), [structured-document dispatch](../src/editor/formats/structured.ts), [AI/EPS/PDF parsing](../src/editor/formats/pdf-family.ts), [XCF decoding](../src/editor/formats/xcf.ts), [SVG document parsing](../src/editor/formats/svg-document.ts), [GIMP bridge](../electron/gimp-runtime.cjs), [LUT core](../src/editor/image-ops/lut-core.ts), [LUT format readers](../src/editor/image-ops/lut-formats.ts), [HDR tone mapping](../src/editor/image-ops/hdr-toning.ts), [blur core](../src/editor/image-ops/blur.ts), [format limits](FEATURES_AND_FORMATS.md), [Photoshop tool audit](../TOOL_PARITY.md), and the GIMP plugin modules: [color management](../src/editor/plugins/gimp-color-management.ts), [color profiles](../src/editor/plugins/gimp-color-profiles.ts), [color picker](../src/editor/plugins/gimp-color-picker.ts), [measurement tools](../src/editor/plugins/gimp-measurement-tools.ts), [vanishing point](../src/editor/plugins/gimp-vanishing-point.ts), [perspective clone](../src/editor/plugins/gimp-perspective-clone.ts), [picture package](../src/editor/plugins/gimp-picture-package.ts), [align/distribute](../src/editor/plugins/gimp-align-distribute.ts), [gradient editor](../src/editor/plugins/gimp-gradient-editor.ts), [camera raw](../src/editor/plugins/gimp-camera-raw.ts), [dehaze](../src/editor/plugins/gimp-dehaze.ts), [texture/grain](../src/editor/plugins/gimp-texture-grain.ts), [lens flare](../src/editor/plugins/gimp-lens-flare.ts), [lighting effects](../src/editor/plugins/gimp-lighting-effects.ts), [clouds/fibers](../src/editor/plugins/gimp-clouds-fibers.ts), [pattern maker](../src/editor/plugins/gimp-pattern-maker.ts), [contact sheet](../src/editor/plugins/gimp-contact-sheet.ts), [panorama](../src/editor/plugins/gimp-panorama.ts), [focus stacking](../src/editor/plugins/gimp-focus-stacking.ts), [HDR merge](../src/editor/plugins/gimp-hdr-merge.ts), [sky replacement](../src/editor/plugins/gimp-sky-replacement.ts), [neural filters](../src/editor/plugins/gimp-neural-filters.ts), [PSD](../src/editor/plugins/gimp-psd.ts), [smart objects](../src/editor/plugins/gimp-smart-objects.ts), [layer effects](../src/editor/plugins/gimp-layer-effects.ts), [actions](../src/editor/plugins/gimp-actions.ts), [workspace](../src/editor/plugins/gimp-workspace.ts), [filter gallery](../src/editor/plugins/gimp-filter-gallery.ts), [export personas](../src/editor/plugins/gimp-export-personas.ts), [file formats](../src/editor/plugins/gimp-formats.ts), [GPU acceleration](../src/editor/plugins/gimp-gpu.ts), [adjustment layers](../src/editor/plugins/gimp-adjustment-layers.ts), [content-aware tools](../src/editor/plugins/gimp-content-aware.ts), [liquify](../src/editor/plugins/gimp-liquify.ts), [3D LUT](../src/editor/plugins/gimp-lut.ts), [advanced selection](../src/editor/plugins/gimp-advanced-selection.ts), [batch processing](../src/editor/plugins/gimp-batch.ts), [paint dynamics](../src/editor/plugins/gimp-paint-dynamics.ts), [text tools](../src/editor/plugins/gimp-text-tools.ts), [analysis tools](../src/editor/plugins/gimp-analysis-tools.ts), [guides/grid](../src/editor/plugins/gimp-guides-grid.ts), [paths/vectors](../src/editor/plugins/gimp-paths.ts), [filter pipelines](../src/editor/plugins/gimp-filter-pipeline.ts), [animation](../src/editor/plugins/gimp-animation.ts), [patterns/gradients/palettes](../src/editor/plugins/gimp-patterns.ts), [Script-Fu](../src/editor/plugins/gimp-script-fu.ts), [metadata](../src/editor/plugins/gimp-metadata.ts), [procedural tools](../src/editor/plugins/gimp-procedural.ts), [expressionist brushes](../src/editor/plugins/gimp-expressionist.ts), [GEGL ops](../src/editor/plugins/gegl-ops.ts), [brush import](../src/editor/plugins/gimp-brush-import.ts), and [XCF import](../src/editor/plugins/gimp-xcf.ts).

**Vendor documentation:** [Adobe Fireworks Pages / Master Pages / States / slice export](https://helpx.adobe.com/fireworks/using/prototyping-websites-interfaces-fireworks-pages.html), [Adobe Fireworks product end-of-support](https://helpx.adobe.com/support/programs/eol-matrix.html), [Illustrator artboards](https://helpx.adobe.com/ca/illustrator/desktop/create-manage-artboards/add-edit-artboards/introduction-to-artboards.html), [Illustrator Shape Builder](https://helpx.adobe.com/ca/illustrator/using/creating-shapes-shape-builder-tool.html), [Illustrator Image Trace](https://helpx.adobe.com/illustrator/desktop/manage-objects/traces-mockups-symbols/trace-images-to-convert-raster-into-vector-artwork.html), [Illustrator mesh tool](https://helpx.adobe.com/illustrator/using/tool-techniques/mesh-tool.html), [Illustrator Live Paint](https://helpx-origin-uw2.aws116.adobeitc.com/illustrator/desktop/paint-and-fill/learn-painting-basics/about-live-paint.html), and [GIMP 3.2 release notes](https://www.gimp.org/release-notes/gimp-3.2.html).

This matrix is deliberately conservative; upgrade ✓/◐/— ratings **only after implementing and validating** the underlying behavior, not simply adding a tool name or recognized extension.


---

## December 2026 competitor refresh — version checkpoints and expanded gaps

**Research cutoff: 7 December 2026.** This section supplements the historical matrix. Vendor release notes establish that a capability was announced, not that Studio has equivalent behavior. New rows are gap candidates and acceptance tests, not claims of Studio implementation. Product access may depend on edition, subscription, region, platform or beta status.

### Current competitor checkpoints

| Product | Version / checkpoint | Capabilities to track | Parity impact |
|---|---|---|---|
| Adobe Photoshop | 28.0, November 2026 | Relight with multiple editable light sources; Quick Compare; Generative Restyle; Dynamic Text; Remove/reflection improvements; gradient improvements; large PSD/PSB open/save improvements | Add editable relighting and synchronized compare workflows; distinguish AI/cloud features from local editing; benchmark large-file performance and fidelity separately. |
| Adobe Illustrator | 31.0, November 2026 | AI Assistant beta; Blend improvements including spine options and on-canvas easing; brushes, graphic styles, patterns and gradients; guided learning | Track editable blend geometry, spine/easing, reusable appearance libraries and AI beta separately. |
| GIMP | 3.2.8, 2 November 2026 | Non-destructive vector and linked layers; rasterize/revert rasterize; non-destructive channel filters; overwrite paint mode; PSB export; SVG/PDF vector-layer workflows; improved Photoshop layer-style import; ACV/ALV presets; PAT patterns; total-ink-coverage controls; RAW-editor integration | The earlier XCF raster-layer comparison is incomplete against GIMP 3.2. Add vector/link/filter/PSB and color-output fixtures. |
| Fireworks | CS6, legacy/discontinued | Pages, states, symbols, slices, optimization previews and layered PNG remain distinctive historical workflows | Keep as a legacy workflow benchmark, not a current supported competitor. Validate with genuine CS6 files when available. |
| PhotoCraft | Previously referenced 0.6.0 alpha materials | Open-source Photoshop-targeted workflow reference | Keep separate from vendor parity; recheck upstream commit and docs before changing ratings. |

**Primary references:** [Photoshop release notes](https://helpx.adobe.com/photoshop/using/whats-new.html) · [Illustrator release notes](https://helpx.adobe.com/illustrator/using/whats-new.html) · [GIMP 3.2 release notes](https://www.gimp.org/release-notes/gimp-3.2.html) · [GIMP downloads](https://www.gimp.org/downloads/) · [Fireworks help archive](https://helpx.adobe.com/fireworks.html) · [PhotoCraft repository](https://github.com/storytold/photocraft).

### Expanded Photoshop parity matrix

| Workflow | Studio | Photoshop | Remaining gap / implementation detail | Acceptance evidence |
|---|:---:|:---:|---|---|
| Relight / editable light sources | — | ✓ | No documented multi-light scene model. Pixel filters are not equivalent to independently editable lights, masks, falloff, color and intensity. | Reopen project; edit each light independently; compare renders, masks and undo. |
| Quick Compare / alternate-result review | ◐ | ✓ | History snapshots and Layer Comps are related, but a synchronized A/B split/wipe view and non-destructive candidate comparison are not established. | Compare two states at identical zoom/pan; toggle/wipe without changing pixels; persist candidates. |
| Generative Restyle | ◐ | ✓ | Optional AI integrations are not a bundled equivalent. Add selection-aware output, provider abstraction, provenance, reproducibility, consent, credit and privacy controls. | Offline/provider-disabled behavior; explicit consent; masked result; reproducible settings; no hidden upload. |
| Dynamic Text and text flow | ◐ | ✓ | Editable text exists; linked text frames, auto-sizing, flow/reflow, overflow and responsive layout need deeper support. | Multilingual copy, font fallback, resizing, overflow and editable round-trip fixtures. |
| Semantic Remove / reflection cleanup | ◐ | ✓ | Healing/content-aware tools do not prove semantic object removal or related shadow/reflection cleanup. | Fixed image corpus, masks, edge cases, repeatability and non-destructive source preservation. |
| Advanced gradients | ◐ | ✓ | Interpolation, alpha/opacity stops, color-space behavior (rgb/hsl/lab/oklab), endpoint/clamp and smoothness easing (`2dcbe6b`) plus the five fill-mode transforms (linear/radial/angle/reflected/diamond) via the extracted gradientParametricT (`91abb2b`) landed via validate-gradient-interpolation.ts / validate-gradient-transforms.ts. Dithering and editable-transform fixtures remain. | Editable-transform and dithering fixture pack. |
| Large PSD/PSB performance | ◐ | ✓ | Format support does not prove throughput, memory, crash recovery or fidelity on very large layered documents. | Multiple canvas/layer sizes; cold/warm open, save, peak memory and structure-retention metrics. |
| Smart Object relinking | ◐ | ✓ | SmartObjectManager embedded-vs-linked semantics (externalize/embed guards), smart-filter stack (add/update/toggle/reorder/remove), layer-group children and transform/opacity/blend/clip setters fixture-tested 2026-12-27 (`66dfe78`) via validate-smart-object-manager.ts. Missing-source resolution, source update propagation (fetch/render path) and dependency reporting remain. | Move project/source folders, resolve missing links and verify all instances/filters. |
| Embedded Smart Object comps | — | ✓ | No documented equivalent for selecting embedded source comps and propagating variants to instances. | Change source comp; switch instance variant; save/reopen with masks/transforms intact. |
| Vector masks and shape semantics | ◐ | ✓ | Improve editable paths, multiple subpaths, fill rules, transforms, feathering and PSD round trips. | Holes, self-intersections, compound paths and transformed-mask fixtures. |
| Nested groups and group compositing | ◐ | ✓ | Native layer groups landed 2026-12-25 (engine slice + Layers-panel UI: expandable group rows, drag-in/out, New Group/Group Layers/Ungroup; group opacity/blend/mask applied to composited children once; io persistence; scripts/validate-layer-groups.ts). Remaining: PSD folder → native group mapping (in flight) and native state inheritance verification. | Deep PSD with pass-through, clipping, blend modes, masks and adjustments. |
| Multiple layer effects | ◐ | ✓ | The 10 core FX are now live (one instance each) with dialog, copy/paste and serialization. LayerEffectsManager effect-stack fixtures landed 2026-12-27 (`951914c`) via validate-layer-effects-manager.ts — per-type upsert, stack order, enabled flag, remove, shared global light, subscribe/notify and wholesale replacement; also fixed the manager aliasing/mutating the module-level DEFAULT_LAYER_EFFECTS. Multiple instances per effect, contours, texture and style import/export remain. | Import-edit-export-reopen multi-effect styles and compare bounds/pixels. |
| Puppet Warp depth | ◐ | ✓ | Tool exists; verify pins, constraints, mesh density, overlap, distortion modes and high-resolution stability. | Known pin/mesh fixtures, deformation tolerance, undo and reopen. |
| Camera Raw / lens profiles | ◐ | ✓ | RAW and lens paths do not prove camera, codec, profile, masking or parameter parity. | Versioned camera/lens corpus and redevelopable settings round trips. |
| Face-aware Liquify | ◐ | ✓ | Liquify exists; face landmarks and constrained facial feature editing are not established. | Synthetic portrait fixtures, landmark stability, manual override and undo. |
| Brush engine and tablet feel | ◐ | ✓ | Wet-media and color-dynamics brush features (wet edges, transfer, color dynamics, build-up, pulled-string, brush pose) and bounded stroke replay are implemented; pressure/tilt latency, spacing, rotation, scatter, texture and stabilization benchmarks remain. | Synthetic replay and real tablet tests; report latency percentiles and stroke diffs. |
| Conditional Actions | ◐ | ✓ | ATN reader/writer and mapped events are not full playback; conditional steps, plug-in events, modal steps and error handling remain. | Action corpus with conditionals, missing plug-ins, unsupported descriptors and round trips. |
| Libraries and collaboration | — | ✓ | Local templates/brand kits are not shared asset libraries, permissions, review comments or cloud collaboration. | Optional service, access control, conflict handling, audit and offline behavior. |

### Expanded Illustrator parity matrix

| Workflow | Studio | Illustrator | Remaining gap / implementation detail | Acceptance evidence |
|---|:---:|:---:|---|---|
| Pathfinder / Shape Builder | ◐ | ✓ | Layer Pathfinder supports Unite, Minus Front, Intersect and Exclude; Divide and interactive Shape Builder face selection create editable paths; Trim assigns atomic regions to the uppermost source; Merge unions matching-appearance shapes. Remaining gaps: Crop, Outline, nested compound operands, Bézier-preserving boolean reconstruction and complete per-object appearance stacks. | Regression fixtures cover overlap ownership, adjacent/identical fills, nested holes, self-intersections, mixed appearances, invalid/open paths, source preservation, undo and editable output. |
| Image Trace to paths | — | ✓ | Vector Trace Guide is a raster guide, not vectorization. | Monochrome, palette and full-color trace; editable paths; threshold/noise/corner/color/simplification controls. |
| Gradient mesh / freeform gradient | — | ✓ | Initial mesh-point network with per-point color/opacity, piecewise-linear cell geometry with bicubic Catmull–Rom colour interpolation, direct node dragging plus row/column insertion/removal; curved patch interpolation and mesh interchange are still missing. | Editable mesh import/edit/export and interpolation fixtures. |
| Blend tool and spine | ◐ | ✓ | Add object blends, step/spacing control, orientation, editable/reversible spine and easing. | Editable blend updates when endpoints/spine change. |
| Variable-width strokes | ◐ | ✓ | Width points/profiles, pressure, caps/joins, alignment and expand-to-shape. | Width-profile round trip and vector/raster comparison. |
| Brushes, graphic styles and patterns | ◐ | ✓ | Reusable editable definitions, appearance stacks, library import/export and linked updates. | Reopen library, update linked style and verify consumers. |
| OpenType and advanced typography | ◐ | ✓ | Glyph alternates, ligatures, kerning, baseline, text-on-path, area text, variable fonts, paragraph/character styles and shaping. | Multilingual font corpus and editable export; text-on-path landed 2026-12-25 (TextSpec pathId/side/flip/trim, arc-length glyph placement over saved paths `b079c3e`; on-curve X/O markers with drag retiming and 'f' side flip `cd8d257`). |
| Live appearance/effects | ◐ | ✓ | Non-destructive appearance stacks, offset path, transform effects and effect ordering. | Edit after reopen; verify identity and export. |
| Symbols and linked instances | ◐ | ✓ | Cross-document symbols, nested instances, scoped overrides and update propagation. | Master update preserves local overrides. |
| Artboards and print | ◐ | ✓ | Independent page-local objects, bleed/slug, guides, presets and multi-artboard PDF. | Mixed-size artboard and PDF proof fixtures. |
| Spot colors and overprint | ◐ | ✓ | Editable spot swatches/tints, overprint preview, separations and PDF/X. Spot swatch library (open, non-Pantone; CMYK build values as source of truth) and editable C/M/Y/K sliders landed 2026-12-25 (`31d4c26`) — editing approximation only. | ICC/spot fixtures, separations, overprint and preflight. |
| AI/EPS/PDF interchange | ◐ | ✓ | Preview/extraction is not native AI object preservation or editable round trip. | Vendor-authored object-tree, clipping, gradient, text and artboard round trips. |

### Expanded GIMP 3.2 parity matrix

| Workflow | Studio | GIMP 3.2 | Remaining gap / implementation detail | Acceptance evidence |
|---|:---:|:---:|---|---|
| XCF import/export | ◐ | ✓ | Supported raster-layer parsing; a minimal writeXcf writer (v0, RGB+alpha, NONE compression, 64px tiles, layer props) landed 2026-12-27 (`b8b92d5`) with byte-level and real-parser round-trip validation. Not a complete writer: groups, masks, paths, channels, text, filters, metadata. | Groups, masks, paths, channels, text, filters, metadata and round-trip fixtures. |
| Non-destructive vector layers | — | ✓ | Editable vector layers, paths, stroke/fill, rasterize and revert-rasterize. | SVG/PDF-backed vector layers and non-destructive rasterization tests. |
| Linked layers | — | ✓ | Shared source references, update propagation, link state and missing-link resolution. | Linked duplicate update and relink tests. |
| Non-destructive channel filters | ◐ | ✓ | Editable channel filter stacks persisted across save/reopen; AdjustmentLayerManager order (moveLayer clamping), visibility/enabled projection, opacity clamp, params merge, clip, duplicate and delete fixtures landed 2026-12-27 (`b39eda3`) via validate-adjustment-layer-stack.ts. The FilterGallery filter-browser/preset state manager (built-in GEGL-op catalog, search/category/favorites filtering, favorites-first sort, recent-filter dedup+cap, preset create/list/delete) is fixture-tested 2026-12-27 (`d4212bc`) via validate-filter-gallery.ts. Undo fixtures remain. | Per-channel undo fixtures. |
| Overwrite paint mode | — | ✓ | Paint/composite mode with documented overwrite semantics. | Alpha-edge and partial-transparency pixel tests. |
| PSB export | ◐ | ✓ | Large-document (30001 px-wide) PSB round-trip landed 2026-12-27 (`abd0b47`); GIMP interoperability and cross-app reopen remain. | Large dimensions, layers/masks and cross-app reopen. |
| SVG/PDF vector layers | ◐ | ✓ | PathManager (src/editor/plugins/gimp-paths.ts) SVG export/import round trip, path CRUD, active-path selection, point insert/remove/move/type/handle editing, closed toggle and duplicate copy are fixture-tested 2026-12-27 (`6a636eb`) via validate-path-manager.ts (Path2D shimmed; importSVG parses the path-`d` data). PDF raster pages and full editable vector-layer interchange remain. | Import/edit/export/reopen vector fixtures. |
| Photoshop layer-style import | ◐ | ✓ | Improve effect parsing and preserve unsupported records; preview alone is not fidelity. | ASL/PSD corpus with per-effect parameter and pixel checks. |
| ACV/ALV curves and PAT patterns | ◐ | ✓ | Verify preset import/export, metadata and color-space semantics. | Deterministic preset previews and reopen. |
| GEGL graph/runtime | ◐ | ✓ | 71-operation compatibility is not full GEGL graph semantics, node editor or plugin ABI. | Per-operation parameters, precision, graph serialization and output fixtures. |
| Python-Fu / Script-Fu / PDB | ◐ | ✓ | Embedded Scheme and selected PDB/installed-GIMP bridge are partial; full Python-Fu/PDB compatibility is not present. | Script corpus, API tests, sandbox and headless execution. |
| Total ink coverage / CMYK | ◐ | ✓ | Editable ink limits, separations, proofing and output-profile validation. Editable C/M/Y/K sliders in the color panel landed 2026-12-25 (`31d4c26`); the editable total-ink cap (default 300%, clamped 10-400%, over-limit label) landed 2026-12-27 (`6a790dd`). | CMYK charts, ink limits and profile round trips. |
| RAW integration | ◐ | ✓ | Optional RAW paths do not prove equivalent external-editor handoff and sidecar preservation. | Camera corpus, handoff/return and metadata tests. |

### Expanded Fireworks CS6 parity matrix

Fireworks is a **legacy benchmark**. Its distinctive value is the integration of web graphics, pages, states, symbols, slices and optimization in one document.

| Workflow | Studio | Fireworks CS6 | Remaining gap / implementation detail | Acceptance evidence |
|---|:---:|:---:|---|---|
| Native Fireworks PNG | — | ✓ | Detect private chunks/metadata; preserve editable object tree or explicitly offer flattened import with a loss report. | Genuine CS6 corpus; no silent flattening; reopen in CS6 where possible. |
| Pages and master pages | ◐ | ✓ | Independent page-local layers/dimensions, shared master elements and overrides. | Multi-page project with local edits and master propagation. |
| States and inheritance | ◐ | ✓ | Dedicated state model, shared object identity, rollover inheritance and state-aware export. | Normal/Over/Down/Disabled state fixtures. |
| Symbols and nested instances | ◐ | ✓ | Reusable symbols, nested instances, scoped overrides and library persistence. | Edit master and verify instances/overrides. |
| Slices and optimization | ◐ | ✓ | Polygon slices (`3f63cd4`), per-slice format/quality/transparency (`b27cb6f`), deterministic naming (`b03357f`) and export presets (`dc7b5c6`) landed 2026-12-27; Fireworks-class optimization metadata interchange remains. | Exact bounds and per-slice output settings. |
| Hotspots and image maps | ◐ | ✓ | Named targets and accessibility labels are editable; navigation/prototype context and native interchange remain. | Validate coordinates, targets, alt text and browser behavior. |
| 2-Up / 4-Up preview | ◐ | ✓ | Live 2-Up/4-Up views caption preview panes and round-trip JPEG/WebP panes through the selected quality via the pure `fireworks-optimize` helpers (`previewPaneEncoding`, landed 2026-12-27); PNG/GIF panes keep the lossless snapshot; the 4-up comparison export writes a static two-by-two page (`buildComparisonHtml`). | Two/four synchronized panes with size/format/quality; GIF live panes remain still-frame. |
| Web export package | ◐ | ✓ | Bundle slices, responsive HTML layout with companion CSS, image maps and stable paths; deterministic rebuild (`b03357f`), link validation (`3c1a903`), CSS bundle and clean-folder export landed 2026-12-27; page/state variants remain. | Clean-folder export, link validation and deterministic rebuild. |
| Shared libraries | ◐ | ✓ | Central symbols, styles, colors and assets. | Library update propagates to consumers. |

### Cross-cutting professional workflow matrix

| Domain | Existing Studio foundation | Missing or risky areas | Minimum milestone |
|---|---|---|---|
| Color management | Profiles, soft proof and gamut warning documented | Profile assignment vs conversion, embedded-profile policy, CMYK editing, spot inks, overprint, total ink and PDF/X | Colorimetric fixtures with ΔE tolerances and profile checks. |
| HDR/high bit depth | Float16/Float32 and selected HDR operations; bracket-merge tone mapping now applies real linear/Reinhard/Drago/ACES curves (`toneMapPixels`, landed 2026-12-27) and rejects Fattal/Mantiuk/filmic as unrepresentable in the 8-bit pipeline | Per-tool precision, scene/display-referred boundaries, HDR output, EXR/PSD interchange and gamut | Tool/format precision matrix; refuse silent quantization. |
| Typography | Editable text | Shaping, variable fonts, OpenType, text flow, styles, embedding/licensing and substitution | Multilingual shaping corpus and deterministic exports. |
| Brush/tablet | Pressure/tilt and painting tools; brush color dynamics, transfer, wet edges, build-up, pulled-string smoothing, brush pose, bounded stroke replay and Define Brush from Selection | Latency, stabilization, rotation, texture and device compatibility; wet-media dynamics await tablet validation; symmetry risk resolved by the axis-based P0 audit | Input replay plus Windows Ink/tablet smoke tests. |
| Printing/prepress | Partial CMYK/proofing | Bleed, trim, slug, imposition, separations, spot colors, overprint, PDF/X and preflight | Print-ready export and preflight corpus. |
| Asset management | Local templates, brand kits and Smart Objects | Linked assets, relinking, dependency graph, metadata search, stock/licensing and shared libraries | Portable local asset manager and dependency report. |
| Animation | APNG timeline, onion skin and sprite-sheet export landed 2026-12-27; GIF export wired through the octree/dither encoder; WebP animation encoder is unimplemented and rejects loudly (no silent single-frame flattening) | Audio/video tracks, keyframes, easing, codecs, scene management and color | Explicit 2D motion-editor milestone; do not equate GIF with video editing. |
| Automation | Actions, scripting, plugins, selected UXP/GIMP bridges; 46-command typed registry with Ctrl+Alt+Shift+P palette | Conditional actions, API stability, permissions, headless batch and event coverage | Versioned API, sandbox tests and deterministic batch corpus. |
| GPU acceleration | Some accelerated paths may exist | Per-operation coverage, transfer overhead, memory pressure, fallback and determinism | CPU/GPU benchmark per operation with correctness diff. |
| Accessibility | Shortcuts and touch mode | Screen reader, focus order, contrast, scalable UI and keyboard-only operation | Keyboard-only workflow and accessibility audit. |
| Localization | Partial UI localization | RTL, complex scripts, locale units/numbers and translated help | RTL, pseudo-localization and locale-input tests. |
| Reliability | Undo, snapshots, recovery exports; history byte budget (256 MiB), 50-state cap and per-state view restore | Huge-document stability, autosave corruption, crash recovery and atomic save | Fault injection and recovery corpus. |
| Privacy/offline | Local-first processing with optional remote AI | Network boundaries, provider consent, retention and offline capability | Network-observed tests with remote services disabled. |

### Parity scoring and evidence policy

Do not publish a single percentage based on feature-name counts. If an internal score is useful, rate **workflow groups**:

| Score | Meaning | Required evidence |
|---:|---|---|
| 0 | Absent | No native workflow. |
| 1 | Nominal | Menu/dialog/import preview exists, but no end-to-end workflow. |
| 2 | Partial | Useful workflow exists with significant limitations or loss of editability. |
| 3 | Functional | Common cases work end-to-end with documented limits and regression tests. |
| 4 | Verified target | Representative edge cases, interoperability and performance tests pass against a named competitor version. |

Record competitor version, Studio build, platform/runtime, date, test corpus, evidence link, limitations and reviewer. Never infer a 4 from file-extension recognition.

### Required regression corpus

| Corpus | Cases | Assertions |
|---|---|---|
| PSD/PSB | Nested groups, clipping, masks, text, vector masks, Smart Objects/Filters, multiple effects, blend modes, 8/16/32-bit, CMYK/Lab, spot/alpha channels, large canvas | Object tree, pixels, metadata, editability, warnings and round trip. |
| XCF | Groups, linked/vector layers, paths, channels, filters, text, masks, layer modes and high depth | Structure, filter persistence, export and rasterize/revert. |
| AI/EPS/PDF/SVG | Clipping, compound paths, gradients/mesh, text-on-path, linked images, multiple pages/artboards and fonts | Vector preservation, editability, bounds and loss report. |
| Fireworks PNG | Pages, states, symbols, slices, hotspots and optimization settings | Metadata detection, object preservation and explicit flatten warning. |
| RAW/photo | Camera/lens matrix, compressed variants, orientation, profiles, highlights/shadows | Sensor decode, preview fallback, metadata and redevelopability. |
| Color/HDR | ICC, D50/D65, CMYK/Lab, spot, HDR transfer functions, Float16/32 | Color tolerance, no silent precision loss and profile retention. |
| Brush/tablet | Pressure, tilt, rotation, spacing, speed, jitter, stabilization and long strokes | Latency percentiles, replay determinism and quality. |
| Automation | Actions, scripts, plugin permissions, missing dependencies, cancellation and failure | Deterministic output, safe failure and no partial corruption. |
| Web assets | Polygon slices, maps, responsive layouts, retina variants and mixed formats | Bounds, links, accessibility labels and clean package. |

**First corpus landed (2026-12-14):** `npm run test:corpus` runs a CPU-oracle render corpus (`scripts/run-render-corpus.mjs`, fixtures under `scripts/render-corpus/fixtures/`) — 34 sha256-pinned fixtures covering the 25 blend modes, opacity, masks, clipped stacks and compositing; re-run 2026-12-14: 34 passed / 0 failed. The GPU-vs-CPU cross-test was wired on 2026-12-15 (`npm run test:corpus:gpu`) and passes 34/34. The rows above remain the full requirement set.

### Revised implementation order

| Priority | Workstream | Why | Definition of done |
|---|---|---|---|
| **P0** | Format fidelity and loss reporting | Protects user documents and prevents misleading support claims | Precise warnings; preserve or reject unsupported structures; fixture tests in CI. |
| **P0** | Independent pages and components | Unlocks Illustrator, Fireworks, Figma and Canva workflows | Page-local trees, masters, symbols, instances, overrides, reorder and export. |
| **P0** | Vector construction and tracing | Major gap across Illustrator, Inkscape and Affinity | Object-level booleans, face extraction, vector trace and editable SVG output. |
| **P1** | Typography and text flow | Required for professional layout and templates | Paragraph/character styles, linked frames, reflow, shaping and fallback tests. |
| **P1** | Color and print correctness | High consequence for professional output | ICC, CMYK/spot, proofing, bleed and PDF/X preflight. |
| **P1** | GIMP 3.2 interoperability | Current GIMP has vector/link/filter/PSB workflows | XCF writer and vector/link/filter support with round-trip fixtures. |
| **P1** | Photoshop deep interchange | Important migration and installed-user workflow | Nested groups, relinking, editable styles, expanded Actions and PSD/PSB fixtures. |
| **P2** | Fireworks web-production completion | Distinctive and bounded workflow | Layered PNG metadata, states/symbols, polygon slices, per-slice optimization and 2-Up/4-Up. |
| **P2** | Brush engine and performance | Essential for illustration and large documents | Tablet latency suite and CPU/GPU benchmarks remain; brush presets are partially covered by Define Brush from Selection (session tips, cap 8) and the 34-fixture CPU render corpus. |
| **P2** | Automation/plugin ecosystem | Multiplies power-user productivity | Stable API, conditional Actions, permission controls and headless batch. |
| **P3** | Collaboration, publishing, video and 3D | Separate product/service expansions | Opt-in modules with security, privacy, storage and support plans. |

### Maintenance rules

1. Name the competitor and exact version/edition for every new row.
2. Prefer primary vendor release notes; tutorials/community posts are supporting evidence.
3. Keep Studio implementation status separate from competitor reference status.
4. Link each Studio ✓ to implementation and a test; otherwise mark it unverified.
5. Record platform/runtime dependencies: browser, Electron, Tauri, installed GIMP, remote provider, GPU or tablet.
6. Score import, edit, save, export, reopen and cross-app round trip separately.
7. Describe loss behavior: preserved, rasterized, approximated, ignored with warning or rejected.
8. Update the matrix in the same PR as the feature; do not leave shipped features marked missing.
9. Run relevant validation/CI; a documentation-only change does not imply runtime tests.
10. Refresh vendor checkpoints quarterly and before major Studio releases.
