# Canva and adjacent creative-editor parity

**Audit date: 14 October 2026 · Chay's Photo Studio main · documentation-only research, not tested product-equivalence certification.**

This companion to the [Photoshop/GIMP/Fireworks/Illustrator/PhotoCraft matrix](COMPETITOR_PARITY.md) compares **Canva, Adobe Express, Figma, Affinity (current Canva-era unified app), Photopea, Pixlr Editor, Krita, Inkscape, and Clip Studio Paint**. These products overlap with Chay's Photo Studio in very different ways: template-led publishing, UI design, professional photography, vector illustration, and digital painting. The comparison should drive **specific additions**, not an unsupported promise that one editor can replace every product.

**Legend:** ✓ = documented, native workflow for this category; ◐ = only part of that workflow / a different workflow solving some needs; — = no comparable native workflow verified / outside the product's primary purpose; ? = not verified. **An icon does not imply identical fidelity, available subscriptions, runtime speed, complete import/export, or availability offline.** An AI service used through an optional bridge is **not** scored as bundled/offline AI. Competitor statuses are vendor-documentation checks; Studio statuses are based on the linked repository implementation.

## Status update — 2026-12-14

**Re-audit against the current `main` tree after the 2026-12-13/14 wave. Source-verified claims only; still not a product-equivalence certification.**

### Now verified in source

- **Blend modes:** all 25 Photoshop modes exposed via the typed `BlendMode` union (`src/editor/types.ts`) and GPU-computed (`BLEND_ID` table, `src/editor/engine/gl/gl-composite.ts`), with a Fireworks-style label list, a PDF export map that nulls the 7 non-expressible modes (`src/editor/formats/pdf-vector-export.ts`) and PSD blend keys. `dissolve` is deliberately **withheld** (stochastic); Paint.NET variants were not added. The `dissolve` string in `src/editor/plugins/gimp-xcf.ts` is XCF format decoding only, not an exposed mode.
- **Adjustment layers:** 21 types (`AdjustmentLayerType`, `src/editor/plugins/gimp-adjustment-layers.ts`), live, maskable (mask + clipping) and reorderable (`moveLayer`).
- **Layer styles:** all 12 declared fx effects applied by the render pipeline (`applyLayerEffects` render order in `src/editor/plugins/gimp-layer-effects.ts`) — `stroke-gradient`/`stroke-pattern` were fall-through gaps, wired 2026-12-14 (shared stroke geometry + forced fillType via `createGradient`/`createPattern`; tsc + validators + corpus green). Dialog, copy/paste (`copyLayerStyle`/`pasteLayerStyle`) and serialization (`fx` carried in `src/editor/engine/io.ts`) verified.
- **Tools:** 7 new ids live — `note`, `add-point`, `delete-point`, `convert-point`, `star`, `custom-shape`, `adjustment-brush` (ToolId union, tool registry, `TOOL_DEFS`). The point tools edit Bézier anchors on saved paths and compound vector masks. The Shape tool has a 23-shape registry (`SHAPE_PRESETS`, `src/editor/constants/tools.ts`) with a visual `ShapePicker` (canvas previews).
- **Brush engine:** color dynamics, transfer, wet edges, build-up, pulled-string smoothing, brush pose, bounded stroke replay (`replayLastStroke`) and Define Brush from Selection — session-scoped tips capped at 8 (`MAX_SESSION_TIPS`, `src/editor/tools/brush-tips.ts`).
- **Command registry:** 47 seeded commands (`src/editor/commands/commands.ts`) plus the Ctrl+Alt+Shift+P palette.
- **Render corpus:** `npm run test:corpus` — CPU oracle against 34 sha256-pinned fixtures; 34/34 pass recorded 2026-12-14 in `TOOL_PARITY.md`. GPU-vs-CPU cross-test wired 2026-12-15 (`npm run test:corpus:gpu`): 34/34 pass.
- **History:** 256 MiB soft budget (`MAX_HISTORY_BYTES`) + 50-state cap (`MAX_HISTORY`) + per-state view restore (`doc.view` captured and restored with each history state).
- **Transform Again:** full parity — Edit → Transform → Again with Ctrl+Shift+T, command-registry entry and explicit/multi-layer targets.

### Still open / deferred

1. `dissolve` blend mode (withheld as stochastic).

### Doc claims corrected by this audit

- Section 2 “True professional vector/nodes and curve construction” and section 3 “Bézier node/object-focused vector editing”: caveats updated — point-level node tools and the 23-shape registry now exist; ratings stay ◐ because this is still not a full object/node editor.
- Section 3 “Extensible artist brush engines/material packs” and the expanded “Brush engine/resources” row: caveats updated for the new dynamics, smoothing modes and Define Brush from Selection; ratings stay ◐ because Krita/CSP brush ecosystems still exceed Studio.
- Gap table “Pro vector construction” and roadmap P1 “Vector/typography”: node point tools recorded as landed; remaining gaps unchanged.
- No rating upgrades were made in this pass; per this doc's rules a ✓ requires a fixture or repeatable test per row, and none were added for these rows.

## 1. Canva, Adobe Express and Figma — design and publishing workflows

| Capability / workflow | Studio | Canva | Adobe Express | Figma ecosystem | Studio gap / caveat |
|---|:---:|:---:|:---:|:---:|---|
| Advanced raster photo correction and manual retouch | ✓ | ◐ | ◐ | ◐ | Studio has a tool-rich photo editor; some HDR/depth combinations remain guarded |
| Editable raster layers, masks and blend effects | ✓ | ◐ | ◐ | ◐ | Comparable layered composition does not mean identical adjustment/mask models |
| Editable shape, path and typographic content | ✓ | ✓ | ✓ | ✓ | Studio's sophisticated vector/layout typography and SVG fidelity remain incomplete |
| Curated *design templates* (poster, social, presentation) | ◐ | ✓ | ✓ | ◐ | **Studio now supports user-created editable project templates** with local gallery, thumbnails, categories, import/export and new-from-template. Dynamic fillable layouts (`fillLayout`, named-region filling with per-region fallbacks and missing reporting) landed 2026-12-27 (`30251d1`) via validate-fillable-layout.ts; template gallery filtering (`filterTemplates`, category/query filtering with updated/created/name sorts, source-immutable) landed 2026-12-27 (`32411f2`) via validate-template-filter.ts. Missing: curated prebuilt design packs and licensed assets. |
| Searchable *stock* graphics/icons/photos/fonts catalog | — | ✓ | ✓ | ◐ | Studio has an individual local-photo catalog and asset import; not a licensed stock marketplace |
| Reusable brand kit (logos, fonts, palettes, guidelines) | ◐ | ✓ | ✓ | ◐ | **Studio now has local brand kits** with swatches, system-font references and bounded logo images; direct apply to text/shapes and Smart Object logo placement. Studio now supports embedded linked color/font IDs and propagates saved-kit edits across **currently open** linked documents. Missing closed-file synchronization, shared team token servers and governance. |
| Brand template locks, approvals and governance | — | ✓ | ◐ | ◐ | No controlled templates, reviewer permissions or approval model |
| Linked reusable *design components* | ◐ | ✓ | ◐ | ✓ | Smart Objects/Layer Comps overlap but not a cross-document component-instance library |
| Responsive auto-layout with constraints and reflow | — | ◐ | ◐ | ✓ | Artboard rectangles/grid generation do **not** reflow elements when text or bounds change |
| Multiple page types in one editable project | ◐ | ✓ | ✓ | ✓ | Studio artboards share a master canvas; Canva multi-design projects can mix design formats |
| Presentation authoring and playback | — | ✓ | ✓ | ✓ | Exporting an artboard set is not a presentation timeline or slideshow editor |
| Timeline-based *video* editing | — | ✓ | ✓ | ◐ | Studio can import **one still frame** from video and has a **GIF/APNG frame-animation** timeline; it is not a video editor |
| Website building and *hosting/publishing* | — | ✓ | ✓ | ✓ | Studio's exported HTML hotspot/rollover assets are not a page builder or hosting backend |
| Simultaneous remote editing/comments | — | ✓ | ✓ | ✓ | No networked multiplayer document engine; local workspace persistence is unrelated |
| Spreadsheet/CSV-driven mass template generation | ◐ | ✓ | ◐ | ◐ | **Studio now supports CSV-driven editable text placeholder substitution** and up to 100 flattened design exports without mutating source layers. Image/style slot mappings (`resolveSlotMappings`, column→slot resolution with duplicate/unknown-column guards and per-row values) landed 2026-12-27 (`6d7c13b`) via validate-merge-mappings.ts. Automatic page-variant generation (`generatePageVariants`, one substituted+named variant per CSV row, source-immutable) landed 2026-12-27 (`65ce155`) via validate-page-variants.ts. Missing: layered output and Canva connector publishing. |
| Direct social-media scheduling/publishing | — | ✓ | ✓ | — | External account integration, background scheduling and upload API are not part of Studio |
| Bundled generative design tools | ◐ | ✓ | ✓ | ◐ | Studio exposes optional/local/external AI workflows, not every competitor's cloud models or credit system |
| Independent local/offline photo editing | ✓ | ◐ | ◐ | ◐ | Studio prioritizes local processing; web/cloud products generally require accounts or connectivity for significant features |

**Canva-specific distinctions:** Current Canva supports [multi-design projects with different page types](https://www.canva.com/help/multi-design/), [brand kits and brand templates](https://www.canva.com/help/brand-kit/), [data-driven Bulk Create](https://www.canva.com/help/bulk-create/) and [website publishing](https://www.canva.com/help/publishing-canva-websites/). Canva also offers [Content Planner](https://www.canva.com/en_gb/help/content-planner/), which is subscription/role/connector dependent and is **not** inherently part of photo editing. Figma's [auto layout](https://help.figma.com/hc/en-us/articles/360040451373-Guide-to-auto-layout-in-Figma) and [components/variables](https://www.figma.com/design/) are distinct from Photo Studio's static align/distribute controls; [Figma Sites](https://help.figma.com/hc/en-us/articles/31230436657815-Explore-Figma-Sites) and [Figma Slides](https://help.figma.com/hc/en-us/articles/24170630629911-Explore-Figma-Slides) are separate products, included here as a *suite*, not the base Design editor. Adobe Express has [real-time file collaboration](https://helpx.adobe.com/uk/express/web/invite-collaborate/invite-collaborator.html) and [content scheduling](https://helpx.adobe.com/uk/express/web/publish-and-share/schedule-manage-posts/content-scheduler-overview.html); premium resources and features depend on plan.

## 2. Affinity, Photopea and Pixlr — advanced image editors

**Affinity means the present unified Canva-era Affinity with Vector, Pixel and Layout Studios**, not simply the old Photo/Designer/Publisher product division. Its core professional vector/pixel/layout tools are accessible with a free Canva account; Canva AI integration has different entitlement rules. See [Affinity's current Studio reference](https://www.affinity.studio/help/workspace-about-studios/) and [access conditions](https://www.affinity.studio/help/free-affinity-access/).

| Capability / workflow | Studio | Affinity | Photopea | Pixlr Editor | Studio gap / caveat |
|---|:---:|:---:|:---:|:---:|---|
| Core layered raster photo editor | ✓ | ✓ | ✓ | ✓ | Studio implements compositing, masks, adjustments, retouch and history |
| Advanced retouch, cloning and masking | ✓ | ✓ | ✓ | ✓ | Performance, quality and specialized algorithms still differ |
| Photoshop PSD/PSB *editable round-trip fidelity* | ◐ | ◐ | ◐ | ◐ | Third-party PSD handling must be judged by fixtures, not extension recognition |
| Non-destructive smart-source and live-filter workflow | ◐ | ✓ | ✓ | ◐ | Studio has Smart Objects/Filters, but complex foreign smart sources are not fully round-tripped |
| True professional vector/nodes and curve construction | ◐ | ✓ | ✓ | ◐ | Studio now has point-level node tools (add/delete/convert-point on saved paths and vector masks) and a 23-shape registry with a visual picker; still lacks a comprehensive vector appearance, boolean-on-node and typography editor |
| Print page layout, facing spreads and master pages | — | ✓ | — | — | Studio's artboard-export rectangles are not publication pages or linked masters |
| CMYK/ICC-managed pro-print editing | ◐ | ✓ | ◐ | — | RGB-centric processing; CMYK/Lab previews are not native separations. ICC assign/convert + TIFF/PNG export embedding landed 2026-12-25 (docs/PARITY-EDGE-CASES.md §7) |
| Broad camera RAW develop and lens pipelines | ◐ | ✓ | ◐ | ? | Studio proprietary RAW/lens matrix remains incomplete; check sample cameras/codecs |
| Frame-by-frame animated image output | ◐ | ◐ | ✓ | ◐ | Studio GIF/APNG timeline exists but not a full video/motion editor |
| Exact editable SVG/AI design interchange | ◐ | ◐ | ◐ | ◐ | Source-object preservation and gradient/vector operators are incomplete |
| Local professional photo workflows | ✓ | ✓ | ◐ | ◐ | Studio and Affinity support local document processing; Photopea/Pixlr are browser-first |
| AI-assisted image manipulation | ◐ | ◐ | ◐ | ✓ | Separate local/remote AI dependencies and entitlement must remain explicit |

**Evidence:** [Affinity pixel/vector/layout Studios](https://www.affinity.studio/help/workspace-about-studios/), [Affinity pages/master pages](https://www.affinity.studio/help/panels-pages-panel/), [Photopea smart objects](https://www.photopea.com/learn/smart-objects), [Photopea masks](https://www.photopea.com/learn/masks), [Photopea animation](https://www.photopea.com/learn/animations), and [Pixlr Editor's current layer/retouch toolset](https://pixlr.com/editor/). The published documentation does not prove a PSD compatibility *percentage* for any editor, so there is no numeric parity score.

## 3. Krita, Inkscape and Clip Studio Paint — painting, vector and comics

Clip Studio Paint's professional multi-page comic and full animation features are **edition dependent** (especially EX). Inkscape is a vector SVG editor, not a bitmap photo editor.

| Capability / workflow | Studio | Krita | Inkscape | Clip Studio Paint | Studio gap / caveat |
|---|:---:|:---:|:---:|:---:|---|
| Precision raster brushes/pressure/symmetry | ✓ | ✓ | ◐ | ✓ | Studio supports pressure/tilt/dynamics; real-pen performance still needs benchmarks |
| Extensible artist brush engines/material packs | ◐ | ✓ | ◐ | ✓ | Brush engine now adds color dynamics, transfer, wet edges, build-up, pulled-string smoothing, brush pose, bounded stroke replay and Define Brush from Selection (session-only tips, cap 8); Krita/CSP brush behavior and material ecosystems still exceed it |
| Layers, masks, blending for illustration | ✓ | ✓ | ◐ | ✓ | Different underlying document color and vector models |
| Bézier node/object-focused vector editing | ◐ | ◐ | ✓ | ✓ | Add/delete/convert-point tools now edit anchors on saved paths and compound vector masks; still not a full object/node editor with per-node appearance |
| SVG structure and detailed vector round trip | ◐ | ◐ | ✓ | ◐ | Missing SVG paint semantics, text-path fidelity and complete object preservation |
| Stroke/line art and coloring assistants | ◐ | ✓ | ◐ | ✓ | Studio has guides/symmetry and color tools, not all artist-specific perspective/gap-fill behavior |
| Onion-skin **frame** animation | ◐ | ✓ | — | ✓ | Studio has frame timeline/onion skin/GIF-APNG export but no full audio/video animation workflow |
| Audio tracks and full animation scene production | — | ✓ | — | ✓ | Do not equate GIF/APNG export with an animation studio |
| Comic panels, gutters, balloons and screentones | — | ◐ | ◐ | ✓ | No semantic panel/balloon/tone toolchain |
| Poseable 3D human/hand reference models | — | — | — | ✓ | Optional generative image tools do not replace interactive 3D reference objects |
| Full multi-page comics/book projects | ◐ | — | ◐ | ✓ | Studio artboards lack page-local editable layers and native comic export models |

**Evidence:** [Krita official features](https://krita.org/en/features/) (brush resources and animation), [Inkscape overview](https://inkscape.org/acerca-de/) (native SVG and vector editing), [Clip Studio painting and animation](https://www.clipstudio.net/en/), [Clip Studio comics](https://www.clipstudio.net/en/comics-manga/), and [3D pose reference](https://www.clipstudio.net/en/animation/tool/3d/).


**Implementation evidence:** [native template and brand kit persistence](../src/editor/library/design-library.ts), [gallery and brand-kit application dialog](../src/editor/components/dialogs/design-library-dialog.tsx), and [import validation tests](../scripts/validate-design-library.ts). Imported design templates are **native Studio project snapshots**, not Canva or Express document importers; linked brand colors/fonts work locally on open projects; centrally managed shared tokens and publishing remain missing.

## 4. Gap prioritization for Chay's Photo Studio

These **are development targets, not implemented features**. Rank by usefulness to a **local-first image editor** and by overlap with more than one competitor; scope external services separately.

| Priority | Missing / incomplete feature | Nearest references | Meaningful first milestone and verification |
|---|---|---|---|
| **High** | **Template gallery depth** — partial | Canva, Adobe Express, Clip Studio | Implement preset template packs, configurable placeholders, editable category layouts, thumbnail maintenance and a fixtures-based template import/open/export suite; basic saved editable templates are implemented. |
| **High** | **Advanced brand governance / shared tokens** — partial | Canva, Adobe Express, Figma | Linked document-embedded color/font tokens and undoable propagation into open projects are implemented. Still missing server-synced cross-device tokens, closed-project propagation, global rules/roles, and linked paragraph/character styles. |
| **High** | **True component symbols and instances** | Figma, Canva, Illustrator, Fireworks | Link reusable components across multiple artboards; update original without flattening, scoped instance overrides, Undo, persistence and cycle checks |
| **High** | **Responsive frames and auto-layout** | Figma, Canva (adaptive layout) | Parent constraints, padding/gap/alignment/wrap, intrinsic text measurement and non-destructive reflow when width changes; benchmark complex nested frames |
| **High** | **Editable page models** | Canva, Affinity, Clip Studio EX | Page-local layer trees and independent page size/background, duplication/reorder, export selected/all while preserving the current canvas legacy path |
| **Medium** | **Advanced CSV Bulk Create** — partial | Canva Bulk Create, Adobe Express | Basic CSV text placeholders and detached PNG/JPEG/WebP exports now exist. Extend to image slots, smart-object replacements, conditional text, scalable job queues and new-layered-document output with fixture tests. |
| **Medium** | **Comics and line-art productivity** | Clip Studio, Krita | Editable panels/balloons/screentones, gaps-aware fill and assistants integrated into existing layer/undo model |
| **Medium** | **Pro vector construction** | Affinity, Inkscape, Figma | Studio has path-level and independent Shape-layer Pathfinder (Union/Subtract/Intersect/Exclude), Direct Selection editing of compound Bézier components, basic monochrome raster-to-editable-path tracing, add/delete/convert-point node tools and a 23-shape registry with visual picker (2026-12-13/14 wave). Planar face extraction (`extractFaces`, edge splitting at pairwise intersections + CCW face traversal of the arrangement, bounded faces only) landed 2026-12-27 (`d0e7fc5`) via validate-path-face-extract.ts; even-odd compound-path rasterization (`rasterizeCompoundPath`, XOR parity over per-sub-path masks so inner sub-paths punch holes) landed 2026-12-27 (`aabd836`) via validate-compound-path-raster.ts; palette-trace control resolution (`resolvePaletteTraceControls`, every trace option clamped to range with safe defaults for missing/invalid input) landed 2026-12-27 (`ab03dbe`) via validate-trace-controls.ts; per-component appearance compositing (`renderCompoundComponents`, source-over alpha blending of per-component colour/opacity polygons in draw order) landed 2026-12-27 (`71a490e`) via validate-compound-component-render.ts; symbol lifecycle (`removeInstance`/`removeSymbol`/`renameSymbol` with instance repointing and collision guards) landed 2026-12-27 (`9167bbc`) via validate-symbol-lifecycle.ts. Still missing: advanced SVG appearance |
| **Medium** | **Professional print layouts** | Affinity Layout | Editable page masters, margins/bleed and color-managed PDF/X proof/export with ICC regression corpus |
| **Exploratory** | **Real-time collaboration/comments** | Canva, Adobe Express, Figma | Optional opt-in sync service with CRDT/conflict resolution, authorization, private-by-default storage and no leakage of locally opened images |
| **Exploratory** | **Video/presentation/web/social publishing** | Canva, Adobe Express, Figma Sites/Slides | Separate product modules/services; do **not** treat importing video frames, GIF output or HTML image maps as implementation |
| **Exploratory** | **3D posing and full animation** | Clip Studio, Krita | Separate reference/animation workspaces with explicit performance and asset lifecycle boundaries |

### What *not* to count as parity

- A workspace preset is not a Canva design template; **Studio now offers an editable local template gallery**, but does not include Canva's stock marketplace or curated template packs. A local photo catalog is not a licensed stock-asset library.
- Static positioned artboards are not Figma **auto-layout**, nor are multiple artboard crops equivalent to Canva's mixed-format multi-page projects.
- Smart Objects are not always Figma/Canva **cross-document linked components**.
- Single-video-frame extraction and GIF/APNG frame export are not **multi-track video editing**.
- Exporting HTML image maps/rollover buttons is not **website building, publishing or hosting**.
- An installed optional AI backend, service token, model download or separately paid cloud entitlement is **not** a bundled free/offline generative suite.
- An extension/codec being recognized is not lossless editable document import/export.
- Percentages such as “90% Canva parity” are meaningless without a versioned test corpus, weighted user workflows, and clear platform/plan constraints.

## Source and validation notes

**Studio source:** [feature inventory](FEATURES_AND_FORMATS.md), [tool audit](../TOOL_PARITY.md), [artboards](../src/editor/artboards.ts), [artboard UI](../src/editor/components/dialogs/artboards-dialog.tsx), [animation timeline](../src/editor/components/panels/timeline-panel.tsx), [video still-frame import](../src/editor/formats/video-frame-picker.ts), [native project serialization](../src/editor/engine/io.ts), and [other competitor matrix](COMPETITOR_PARITY.md).

**Competitor source-of-truth:** linked vendor/help pages above, consulted October 2026, with the dated December 2026 vendor-release refresh below. Current feature access may depend on paid subscription, account, product edition, geography, connected services and beta availability. Status is **best-effort reference research**, not an instrumented comparison of competing binaries or a source-code audit of closed-source editors. Update rows when a reproducible feature test changes their classification.


---

## December 2026 creative-suite refresh

**Research cutoff: 7 December 2026.** This refresh adds product-version context and deeper acceptance criteria. The Studio column remains a documentation-based best-effort assessment, not a fresh end-to-end test of every workflow. Keep ✓ / ◐ / — / ? consistent with the companion matrix and do not upgrade ratings without reproducible tests.

### Current product scope and version checkpoints

| Product | Current checkpoint | Include in parity assessment | Scope boundary |
|---|---|---|---|
| Canva | Ongoing cloud design suite | Brand kits/templates, multi-design projects, bulk create, asset library, collaboration, comments, approvals, content planning, websites/social publishing and AI design | Plan, team role, region and connected-account entitlements vary; cloud publishing is not local raster editing. |
| Adobe Express | Ongoing cloud content suite | Templates, brand controls, quick actions, social scheduling, collaboration, media and generative workflows | Separate Express capabilities from Photoshop/Creative Cloud desktop features; premium access varies. |
| Figma Design / FigJam / Slides / Sites | Distinct products in one suite | Components/variants, variables, auto layout, constraints, prototyping, comments, multiplayer, slides and sites | Sites, Slides and FigJam are separate product surfaces; do not attribute all features to Design. |
| Affinity (Canva-era unified app) | Vector, Pixel and Layout Studios | Shared assets, vector/pixel editing, pages, master pages, spreads, typography and print output | Compare the unified product, not only the former Photo/Designer/Publisher split. AI entitlements are separate. |
| Photopea | Browser-based advanced editor | PSD/PSB, Smart Objects, masks, vector objects, actions, scripts, animation, RAW and browser-local workflows | Verify features with fixtures; UI resemblance is not Photoshop semantic equivalence. |
| Pixlr | Browser-first editor family | Layered editing, retouching, quick design, AI tools, batch and cloud workflows | Distinguish Pixlr Editor from other Pixlr products and plan-dependent AI. |
| Krita | 5.3 / 6.0 release family; 6.0.4 checkpoint September 2026 | Brush engines/resources, animation, assistants, color management, HDR and painting | Painting/animation benchmark, not primarily a Photoshop-format benchmark. |
| Inkscape | Current stable vector editor | SVG object model, nodes, path effects, text, filters, clipping, markers, pages and PDF output | SVG fidelity is central; raster photo editing is not its primary purpose. |
| Clip Studio Paint | Current product; PRO/EX distinction | Brushes/materials, comic pages, panels, balloons, screentones, 3D pose references, animation and story management | Multi-page comic and advanced animation features are edition-dependent; score PRO and EX separately. |

**Primary reference pages:** [Affinity Studios](https://www.affinity.studio/help/workspace-about-studios/) · [Affinity free access](https://www.affinity.studio/help/free-affinity-access/) · [Krita features](https://krita.org/en/features/) · [Inkscape overview](https://inkscape.org/acerca-de/) · [Clip Studio Paint](https://www.clipstudio.net/en/) · [Clip Studio comics](https://www.clipstudio.net/en/comics-manga/) · [Figma auto layout](https://help.figma.com/hc/en-us/articles/360040451373-Guide-to-auto-layout-in-Figma) · [Canva multi-design projects](https://www.canva.com/help/multi-design/).

### Expanded suite workflow matrix

| Capability | Studio | Canva | Adobe Express | Figma | Affinity | Photopea / Pixlr | Remaining Studio gap / verification |
|---|:---:|:---:|:---:|:---:|:---:|:---:|---|
| Editable local templates | ✓ | ✓ | ✓ | ◐ | ✓ | ◐ | Add starter packs, placeholder schemas, version migration, missing-font/image warnings and compatibility tests. |
| Shared cloud templates and governance | — | ✓ | ✓ | ◐ | ◐ | ◐ | Team roles, locked brand controls, approvals, shared asset permissions and audit. |
| Linked brand tokens | ◐ | ✓ | ◐ | ✓ | ◐ | ◐ | Open-project color/font propagation exists; verify closed-project updates, typography styles, conflicts and cross-device sync. |
| Reusable components and variants | ◐ | ✓ | ✓ | ✓ | ✓ | ◐ | Smart Objects/Layer Comps are not cross-document components with nesting, scoped overrides and propagation. |
| Responsive auto-layout | — | ◐ | ◐ | ✓ | ◐ | — | Parent constraints, intrinsic text measurement, padding/gap, wrap, min/max sizing, reflow and breakpoints. |
| Prototype graph and navigation | ◐ | ◐ | ◐ | ✓ | ◐ | ◐ | Layer-comp rollover is not triggers, transitions, overlays, variables and navigation. |
| Real-time co-editing/comments | — | ✓ | ✓ | ✓ | ◐ | ◐ | Identity, authorization, presence, conflict resolution, comments, version history and opt-in sync. |
| Approval and review | — | ✓ | ✓ | ✓ | ◐ | — | Review states, annotations, version comparison, approvals and audit history. |
| AI-assisted layout/content | ◐ | ✓ | ✓ | ◐ | ◐ | ✓ | Track provider, plan, credit, local/cloud, retention, prompt/image transfer and deterministic fallback. |
| Bulk create with image mapping | ◐ | ✓ | ✓ | ◐ | ◐ | ◐ | CSV text merge exists; image slots, conditional rules, variable layouts, layered output, resumable jobs and row errors remain. |
| Social publishing/scheduling | — | ✓ | ✓ | — | — | ◐ | Connected accounts, consent, scheduling, destination validation and publishing APIs are separate services. |
| Website authoring/hosting | — | ✓ | ◐ | ✓ | ◐ | — | Image maps/rollovers are not responsive site building, CMS, hosting or analytics. |
| Presentation authoring | — | ✓ | ◐ | ✓ | ◐ | — | Slide/page model, notes, transitions, presenter view, playback and PDF/video export. |
| Multi-format page projects | ◐ | ✓ | ◐ | ◐ | ✓ | ◐ | Studio artboards share a master canvas; independent page dimensions, local layers and per-page export are missing. |
| Print publication/master pages | — | ◐ | ◐ | ◐ | ✓ | — | Spreads, masters, bleed, slug, margins, preflight, CMYK/spot and PDF/X. |

### Affinity / Photopea / Pixlr deeper checks

| Workflow | Studio | Affinity | Photopea | Pixlr | Required test |
|---|:---:|:---:|:---:|:---:|---|
| Vector/pixel/layout studio workflow | ◐ | ✓ | ◐ | — | Move editable content between raster, vector and layout contexts without flattening. |
| Pages, spreads and masters | — | ✓ | — | — | Independent pages, facing spreads, master inheritance, numbering, bleed and export. |
| Advanced vector appearance | ◐ | ✓ | ◐ | ◐ | Multiple fills/strokes, live effects, pressure profiles, booleans and editable gradients. |
| PSD Smart Objects/Filters | ◐ | ◐ | ✓ | ◐ | Embedded/linked semantics, filters, masks, relink and cross-app round trip. |
| Actions and scripting | ◐ | ◐ | ✓ | ◐ | Import/export, script APIs, batch, failure handling and deterministic results. |
| RAW and lens workflow | ◐ | ✓ | ◐ | ? | Camera/codec matrix, sidecars, lens database, profiles, color and sensor precision. |
| Animated image output | ◐ | ◐ | ✓ | ◐ | Timeline, delays, disposal/blend, onion skin, video/audio and export. |
| Local/offline editing | ✓ | ✓ | ◐ | ◐ | Cold-start offline, external fonts/resources, local privacy and remote-service opt-in. |

### Expanded Krita / Inkscape / Clip Studio Paint matrix

| Workflow | Studio | Krita | Inkscape | Clip Studio | Gap and acceptance criteria |
|---|:---:|:---:|:---:|:---:|---|
| Brush engine/resources | ◐ | ✓ | ◐ | ✓ | Dynamics, texture, rotation, scatter, wet media, stabilization and resource packs; color dynamics, transfer, wet edges, build-up, pulled-string smoothing, pose and Define Brush from Selection (session tips, cap 8) landed 2026-12-13/14; benchmark pressure/tilt latency. |
| Painting assistants/perspective | ◐ | ✓ | ◐ | ✓ | Perspective rulers, vanishing points, ellipse assistants, symmetry and constrained strokes. |
| Vector objects/nodes | ◐ | ◐ | ✓ | ✓ | Point-level add/delete/convert-point tools landed 2026-12-13/14; path marker geometry (`markerPolygon`, arrow/diamond/circle endpoint polygons from direction and size) landed 2026-12-27 (`901f6af`) via validate-path-markers.ts; vector-object appearance rendering (`renderVectorObject`, fill+stroke source-over compositing with per-object colour/opacity) landed 2026-12-27 (`747789b`) via validate-vector-object-render.ts; SVG semantics still missing. |
| SVG filters/paint servers | ◐ | ◐ | ✓ | ◐ | Filter primitives, masks, patterns, gradients, markers, text paths and CSS styling without silent rasterization. |
| Comic panels/gutters | — | — | — | ✓ | Semantic panel objects, gutters, splitting, clipping and page export. |
| Speech balloons/lettering | — | — | — | ✓ | Editable balloons/tails, attached text, styles, font fallback and multilingual lettering. |
| Screentones/halftone | ◐ | ◐ | ◐ | ✓ | Editable tone layers, frequency/angle/dot shape, moiré-safe preview and print output. |
| Story manager/multi-page comics | ◐ | — | ◐ | ✓ | Page-local trees, page order, story metadata and print/web export. |
| 3D pose references | — | — | — | ✓ | Interactive model import, posing, lighting, camera and overlay; separate from generative image tools. |
| Animation with audio/scenes | — | ✓ | — | ✓ | Timeline tracks, keyframes, interpolation, audio sync, scene management and codecs; pure keyframe-track sampling (`sampleKeyframeTrack`, endpoint-clamped linear/eased interpolation of numeric value tracks) landed 2026-12-27 (`8bef750`) via validate-keyframe-track.ts; scene-timeline management (`buildSceneTimeline`/`activeSceneIndex`/`sceneProgress`, cumulative-start timeline with clamped active-scene resolution) landed 2026-12-27 (`07b363a`) via validate-scene-timeline.ts; audio-envelope analysis (`computeRmsEnvelope`/`detectOnsetPeaks`, per-window RMS with min-distance onset dedupe) landed 2026-12-27 (`83cf965`) via validate-audio-envelope.ts; pure GIF LZW codec (`lzwEncodeGif`/`lzwDecodeGif`, round-trip-stable GIF-flavour compression with clear-code resets) landed 2026-12-27 (`4ca9221`) via validate-gif-lzw.ts; pure GIF89a container assembly/parse (`encodeGifContainer`/`decodeGifContainer`, header/LSD/GCT/NETSCAPE loop/GCE/image-descriptor blocks with LZW image data, round-trip stable) landed 2026-12-27 (`cea743d`) via validate-gif-container.ts; pure APNG container assembly/parse (`encodeApngContainer`/`decodeApngContainer`, PNG signature/IHDR/PLTE/acTL/fcTL/IDAT/fdAT/IEND with CRC32 and zlib stored-block payloads, round-trip stable) landed 2026-12-27 (`f0b8ca7`) via validate-apng-container.ts; pure animated WebP ANMF container (`encodeAnimatedWebP`/`decodeAnimatedWebP`, RIFF/WEBP with ANIM loop+background, per-frame ANMF control and VP8L/VP8/ALPH image chunks, even-size padding, round-trip stable) landed 2026-12-27 (`c79b7b6`) via validate-webp-anmf.ts; audio waveform peaks (`computeWaveformPeaks`/`waveformPolygonPoints`, per-bucket min/max reduction and filled-waveform polygon mapping) landed 2026-12-27 (`b18a731`) via validate-audio-waveform.ts; audio crossfade (`crossfadeSamples`, linear/equal-power overlap mixing with length and clamp guards) landed 2026-12-27 (`658e59e`) via validate-audio-crossfade.ts; animation duration retiming (`retimeDurations`, proportional hold-time scaling to a target total with exact integer rounding) landed 2026-12-27 (`a716a06`) via validate-animation-retime.ts; GIF frame compositing (`compositeGifFrames`, palette-index to RGBA with transparency and none/background/previous disposal) landed 2026-12-27 (`fe384d5`) via validate-gif-composite.ts; audio sample-rate resampling (`resampleAudio`, linear interpolation between rates with tail clamp) landed 2026-12-27 (`cab2480`) via validate-audio-resample.ts; audio level normalisation (`normalizeAudioPeak`/`applyAudioGainDb`, peak scaling to target and decibel gain) landed 2026-12-27 (`b191a16`) via validate-audio-normalize.ts. |

### Product boundaries — do not count these as core editor parity

- Cloud publishing: social scheduling, hosting, analytics, account management and CDN delivery.
- Collaboration: identity, permissions, presence, multiplayer editing, comments, review and audit logs.
- Template marketplace: licensed stock, fonts, photos, video, music, usage rights and attribution.
- AI services: model hosting, subscription credits, provider terms, prompt/image retention and regional availability.
- Presentation/video products: playback, presenter tools, timelines, audio, transitions, codecs and export.
- 3D reference/animation: model libraries, rigging, posing, scene management and rendering.

These may be optional Studio modules, but exporting a PNG or connecting an external service does not earn ✓. Local-first editing should remain usable without an account or remote provider.

### Suite-specific acceptance criteria

| Domain | Minimum acceptance criteria |
|---|---|
| Templates | Schema versions, migrations, missing-font/image warnings, editable placeholders, portable import/export and deterministic snapshots. |
| Brand kits | Stable token IDs, linked references, scoped overrides, conflict resolution, undoable updates and cross-document persistence. |
| Components | Stable IDs, nested instances, overrides, detach/relink, cycle prevention, version migration and update preview. |
| Auto-layout | Deterministic measurement, min/max constraints, wrap, padding/gap, nested frames, text overflow and resize stress tests. |
| Multi-page | Page-local dimensions/background/layers, masters, order, guides, export presets and legacy migration. |
| Bulk create | CSV validation, image mapping, missing-field policy, conditional rules, cancellation/resume, row errors and source immutability. |
| Collaboration | Explicit opt-in, authenticated access, least privilege, encryption, conflict resolution, audit trail, export/delete and offline mode. |
| Publishing | Account consent, preview, destination validation, retries, revocation and clear failure reporting. |
| Painting | Pressure/tilt/rotation replay, latency percentiles, brush import, long-stroke memory and pixel regression. |
| Animation | Frame timing/disposal, onion-skin accuracy, keyframe interpolation, audio sync where supported and decode validation. |
| Accessibility | Keyboard-only completion, screen-reader labels, focus order, contrast, zoom/reflow, reduced motion and accessible errors. |
| Internationalization | RTL, complex scripts, font fallback, localized units/numbers, text shaping and filename normalization. |

### Updated suite roadmap

| Priority | Workstream | First deliverable | Verification |
|---|---|---|---|
| **P0** | Independent page model | Page-local dimensions and layer trees while preserving legacy artboards | Migration, duplicate/reorder, undo, save/reopen and export. |
| **P0** | Components/linked instances | Reusable definitions with nested instances and safe overrides | Master update, override retention, detach/relink and cycle tests. |
| **P0** | Responsive auto-layout | Constraints, padding/gap, wrap and intrinsic text reflow | Nested resize and multilingual text fixtures. |
| **P1** | Advanced Bulk Create | Image placeholders, conditional mapping, layered output and resumable jobs | 100+ rows, row errors, cancellation and source immutability. |
| **P1** | Vector/typography | Node point tools (add/delete/convert-point) landed; remaining: object booleans, live appearance and text styles | SVG/AI/PDF corpus and multilingual shaping tests. |
| **P1** | Painting/comics | Brush engine, perspective assistants, panels/balloons/tones | Tablet replay, comic export and print proof. |
| **P1** | Print/color | CMYK/spot, bleed, master pages and PDF/X preflight (spot swatch library + CMYK sliders landed 2026-12-25, `31d4c26`) | ICC/spot-color and print corpus. |
| **P2** | Prototyping | Trigger/transition graph and state-aware components | Browser playback and interactive export. |
| **P2** | Collaboration | Optional private sync, comments and review | Security, conflict, offline and revocation tests. |
| **P3** | Publishing/video/3D | Separate opt-in modules | Privacy, performance, codec and service-level tests. |

### Freshness and verification rules

- Recheck official release notes quarterly and before major Studio releases.
- Record exact product edition, version, subscription tier and beta status.
- Keep Studio status separate from competitor reference status.
- Add rows for materially different workflows instead of hiding semantic differences in a broad row.
- Require a fixture or repeatable manual test for every Studio ✓.
- State Electron, installed GIMP, browser API, remote AI, GPU and tablet dependencies.
- Test import, edit, save, export, reopen and cross-application round trip separately.
- Track visual quality, editability, metadata, performance, accessibility and privacy as separate dimensions.
