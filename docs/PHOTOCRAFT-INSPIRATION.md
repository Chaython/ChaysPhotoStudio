## PhotoCraft Inspiration & Feature Map

Read-only research report for **ChaysPhotoStudio** (Next.js photo editor).
Prepared by: 'photocraft-research' (delegated by 'lead'). Work scope: this file only
(`docs/PHOTOCRAFT-INSPIRATION.md`). No local source files were modified; no
commits were made.

---

### 1. Source repository

- **Repo:** https://github.com/storytold/photocraft (`storytold` organization)
- **One-line description (from the repo):** 'PhotoCraft: An open-source photo editor written from scratch in pure Rust' — a clean-room reimplementation of Adobe Photoshop (layers, masks, adjustment layers, layer styles, type, vectors, brushes, real PSD files), native app, offline.
- **Status:** early alpha, version 0.6.0 at the time of this research; target is Adobe Photoshop 2026 (27.11.0).
- **Scale:** 1,004 merged PRs (per `ROADMAP.md`), more than 1,700 tests (per `README.md`), 24 crates.
- **Language/layout:** Rust workspace. `apps/` (desktop `photocraft`, CLI `photocraft-cli`, web builds), `crates/` (`ops`, `paint`, `engine-core`, `engine-paint`, `engine-vector`, `format`, `color`, `compose`, `doc`, `geom`, `gpu`, `io`, `raster`, `raw`, `text`, `vector`, `automation`, `plugins`, `algo`, `ipp`, `testkit`, ...).
- **Key docs:** `README.md`, `ROADMAP.md`, `docs/gaps.md` (ranked work list), `docs/target-app-parity.md`, `docs/parity-checklist.md` (menus 628/628 wired), `docs/roadmap.md`, `docs/scorecard.md`, `docs/architecture.md`, `docs/control-protocol.md`, `AGENTS.md`.

All citations below point at `github.com/storytold/photocraft` (blobs on the `main` branch) or at the GitHub API for the repo.

---

### 2. Photocraft feature / tool inventory (with citations)

The inventory below is drawn from the repository README and roadmap (fetched 2026-12-12) and from a quick look at `crates/ops/src/lib.rs` (the command / history core). Photocraft is a Rust desktop app; ChaysPhotoStudio is a Next.js web app, so the mapping is conceptual/UX-level — no code is portable line-for-line, but the tool set, interaction patterns, and bug fixes are directly applicable.

#### 2.1 Tools (71 tools, per README "Everything in the box")

| Group | Photocraft tools (README list) |
|---|---|
| Navigation / arrangement | Move, Artboard, Hand, Rotate View, Zoom |
| Selections | Rectangular/Elliptical/Single Row/Single Column Marquee, Selection Brush, Lasso, Polygonal Lasso, Magnetic Lasso, Object Selection, Quick Selection, Magic Wand |
| Crop / measure | Crop, Perspective Crop, Slice, Slice Select, Frame, Eyedropper, Color Sampler, Ruler, Count |
| Painting / retouching | Remove, Spot Healing Brush, Healing Brush, Patch, Content-Aware Move, Red Eye, Brush, Pencil, Mixer Brush, Color Replacement, Clone Stamp, Pattern Stamp, History Brush, Art History Brush, Eraser, Background Eraser, Magic Eraser, Gradient, Paint Bucket, Blur, Sharpen, Smudge, Adjustment Brush, Dodge, Burn, Sponge |
| Vector / type | Pen, Freeform Pen, Curvature Pen, Add Anchor Point, Delete Anchor Point, Convert Point, Horizontal Type, Vertical Type, Horizontal Type Mask, Vertical Type Mask, Path Selection, Direct Selection, Rectangle, Ellipse, Triangle, Polygon, Star, Line, Custom Shape |

Source: README.md, "Everything in the box" → "71 tools":
https://raw.githubusercontent.com/storytold/photocraft/main/README.md

Notable Photocraft-only capabilities called out in the README:
- **Brush engine:** Shape Dynamics, Scattering, Texture, Dual Brush, Color Dynamics, Transfer, Brush Pose, Wet Edges, Build-up, Smoothing including "Pulled String"; driven by pen pressure/tilt/rotation/direction; brush presets, 'Define Brush from Selection', deterministic replayable strokes.
- **Selections that run locally:** Smart selection / Select Subject with no cloud and no account; feather, expand, contract, smooth, grow, reselect; turn any selection into a layer mask, vector path, or shape.
- **Type:** point and paragraph text edited on canvas, Character and Paragraph controls, full Type Color Picker with screen sampling and a pixel loupe, editable type layers that take layer styles and round-trip through PSD; OpenType stylistic sets (Set 1–20) and Txt2 flags preserved in native PSDs (roadmap/gaps.md entries #10285, #10308).
- **Vectors:** resolution-independent shape layers, gradient fills, dashed and aligned strokes; combine shapes (unite, subtract, intersect, exclude); paths panel; vector masks; 116/116 shape layers in the PSD corpus match Photoshop's pixels.
- **Filters:** blurs (Gaussian, Box, Motion, Radial, Surface, Smart, Lens, Shape, Blur Gallery: Tilt-Shift, Iris, Field, Spin, Path), sharpening, Reduce Noise, distortions, Pixelate, Stylize (Oil Paint, Wind, Extrude), Render (Clouds, Fibers, Lens Flare, Lighting Effects); every filter dialog previews live on canvas through the selection; smart filters stay editable (change, hide, reorder, mask); large-radius blurs use running-sum box passes across all cores (radius-180 Gaussian on 3.6 MP in under a second).
- **Transform:** Free Transform (scale, rotate, skew, distort, perspective), exact 90°/180° rotations and flips, Transform Again; layers, type, shapes, masks and selections transform together.

#### 2.2 Layers, color, formats, history, automation

- **Adjustment layers:** 16 adjustment layers that also apply directly to pixels: Curves (per-channel editing), Levels (live histogram), Black & White, Channel Mixer, Gradient Map, Photo Filter, Selective Color, Color Lookup (.cube, .3dl, .look), Shadows/Highlights, Replace Color, Match Color, HDR Toning, Desaturate, Equalize, Vibrance. Adjustment layers keep every edit live: stack, mask to an area, reorder, toggle off; original pixels never change.
- **Layer styles:** Drop Shadow, Inner Shadow, Outer and Inner Glow, Bevel & Emboss, Satin, Stroke, Color/Gradient/Pattern Overlay — live on any layer including type; copy/paste styles between layers; styles open from PSDs.
- **Blend modes:** 27 Photoshop blend modes plus six Paint.NET variants.
- **Color depth & management:** RGB, Grayscale, CMYK and Lab documents at 8, 16 and 32 bits per channel; bit depth and color model are runtime data so every tool works at every depth; real ICC color management in pure Rust (embedded profiles, Assign/Convert to Profile with all four rendering intents and black point compensation, soft proofing ⌘Y, Gamut Warning ⇧⌘Y on the GPU).
- **Formats:** PSD and PSB; layered TIFF; Paint.NET PDN3; OpenRaster; GIMP XCF; Krita .kra; SVG; flat PNG, JPEG, TIFF, WebP (lossy/lossless), GIF, BMP, TGA, ICO, QOI, PNM, OpenEXR, Radiance HDR, FITS; native `.pcraft`; HEIC read-only; AVIF write-only; Affinity read-only.
- **PSD fidelity:** standalone `craft-psd` crate parsed from Adobe's public spec; re-save renders match for 307 of 309 psd-tools test files and 169 of 170 in a mixed ag-psd/psd-tools set (`crates/io/tests/it/corpus.rs`); unmodeled blocks (raw blocks, descriptors, extras) are carried over instead of dropped; a composite oracle compares renders against Photoshop's own merged image (gradient interpolation, layer effects, shape strokes, clipping, fill opacity).
- **History:** full history, Toggle Last State, and the History Brush; every step undoable, even one brush stroke at a time. Implementation pattern in `crates/ops/src/lib.rs`: whole-document snapshots per transaction (one state per step like Photoshop's History panel), `Arc`-shared copy-on-write tiles so a document clone is O(layers + tiles) pointer copies; history bounded by `max_states` plus an approximate byte budget; per-state layer targets (`HistoryState.layers`, `LayerTarget`) restored on undo/redo (referenced with #1356).
- **Automation / commands:** one registry of 500+ commands; every menu item, tool and dialog runs a command; the UI, CLI, JSON control channel and MCP server call the same commands (`photocraft-cli run ... --cmd ... --params ...`, `photocraft-cli batch`, `photocraft-cli mcp`; authenticated loopback control channel `photocraft --control`). See `docs/control-protocol.md` and `apps/photocraft-cli`.
- **Architecture:** pure-data document model + command engine + thin egui UI; layering enforced at build time across 24 crates; two compositors — a CPU reference compositor and a wgpu GPU compositor, tested against each other; copy-on-write 256² sparse tiles; effect maps cached per layer state; whole engine+UI compiles to WebAssembly; `#![forbid(unsafe_code)]` and dense clippy denies in `crates/ops/src/lib.rs`.
- **Testing:** >1,700 tests including PSD round trips, synthetic generators, compositor oracles, multi-depth checks; pinned, sha256-verified corpora (photocraft-corpus, psd-tools, ag-psd, PngSuite) fetched via `cargo xtask corpus` and run via `cargo xtask test-corpus` (`docs/development.md`).
- **Roadmap parity model:** `docs/gaps.md` (ranked work list, last updated 2026-11-10), `docs/target-app-parity.md` (methodology, weights, evidence; calibration from 1,004 merged PRs), `docs/parity-checklist.md` (generated and measured menu checklist — 628/628 menus wired), `docs/roadmap.md` (milestones, current focus), `docs/scorecard.md`. Tools measured at 56/68 vs Photoshop (12 missing); ~76% feature breadth overall; ~45% "ready for real work".

Source: README.md, ROADMAP.md, docs/gaps.md, crates/ops/src/lib.rs:
https://raw.githubusercontent.com/storytold/photocraft/main/ROADMAP.md
https://raw.githubusercontent.com/storytold/photocraft/main/docs/gaps.md
https://raw.githubusercontent.com/storytold/photocraft/main/crates/ops/src/lib.rs

---

### 3. Gap analysis vs ChaysPhotoStudio

ChaysPhotoStudio baseline (read locally, not modified):
- Tool UI definitions: `src/editor/constants/tools.ts` (`TOOL_DEFS`, ~576 lines, groups 0–5: navigation, selections, color pickers, crop/measure, painting, retouching, plus transform/brush families across the file).
- Tool implementations: `src/editor/tools/*.ts` (64 files, e.g. `brush.ts`, `healing.ts`, `retouch.ts`, `mixer-brush.ts`, `gimp-paint.ts`, `gimp-transform.ts`, `gimp-selection.ts`, `content-aware-move.ts`, `remove.ts`, `retouch-stroke-guards.ts`, `selection-transform-utils.ts`, ...).
- Tool registry: `src/editor/tools/registry.ts` (`TOOLS` record — 78 tool ids wired: move, 4 marquees, 3 lassos, selection-brush, quick-mask, measure, object-select, quick-select, magic-wand, crop, perspective-crop, slice, slice-select, hotspot, artboard, frame, count, brush, pencil, mixer-brush, color-replacement, history-brush, art-history-brush, clone-stamp, pattern-stamp, healing-brush, spot-healing, remove, patch, content-aware-move, red-eye, eraser, background-eraser, magic-eraser, gradient, paint-bucket, blur, sharpen, smudge, dodge, burn, sponge, text, type-mask-horizontal/vertical, pen, pen-freeform, pen-curvature, path-select, direct-select, shape-builder, live-paint-bucket, shape, hand, zoom, rotate-view, plus the GIMP transform/selection/paint families).
- Local brush controls already include symmetry (off/mirror-x/mirror-y/point/mandala), jitter, scatter, texture, dual brush, pressure/tilt/twist mapping, smoothing — close to Photocraft's brush-engine list.

#### 3.1 Tool-by-tool comparison (Photocraft's 71 vs local registry)

| Photocraft tool | Local equivalent | Status |
|---|---|---|
| Move, Artboard, Hand, Zoom, Rotate View | move, artboard, hand, zoom, rotate-view | ✅ present |
| 4 Marquees | marquee-rect/ellipse/row/column | ✅ present |
| Selection Brush, Quick Mask | selection-brush, quick-mask | ✅ present |
| Lasso, Polygonal Lasso, Magnetic Lasso | lasso, polygon-lasso, magnetic-lasso (+ scissors-select, foreground-select) | ✅ present |
| Object Selection, Quick Selection, Magic Wand | object-select (builtin + ComfyUI detector), quick-select, magic-wand | ✅ present (local even offers a ComfyUI segmentation fallback) |
| Crop, Perspective Crop, Frame | crop, perspective-crop, frame | ✅ present |
| Slice, Slice Select | slice, slice-select (+ hotspot web regions) | ✅ present |
| Eyedropper, Color Sampler, Ruler/Measure, Count | eyedropper, color-sampler, measure, count | ✅ present |
| Remove, Spot Healing, Healing Brush, Patch, Content-Aware Move, Red Eye | remove, spot-healing, healing-brush, patch, content-aware-move, red-eye | ✅ present |
| Brush, Pencil, Mixer Brush, Color Replacement | brush, pencil, mixer-brush, color-replacement | ✅ present |
| History Brush, Art History Brush | history-brush, art-history-brush (incl. erase-to-history toggle) | ✅ present |
| Clone Stamp, Pattern Stamp | clone-stamp, pattern-stamp | ✅ present |
| Eraser, Background Eraser, Magic Eraser | eraser, background-eraser, magic-eraser | ✅ present |
| Gradient, Paint Bucket, Blur, Sharpen, Smudge, Dodge, Burn, Sponge | gradient, paint-bucket, blur, sharpen, smudge, dodge, burn, sponge | ✅ present |
| Text, Type Mask (H/V) | text, type-mask-horizontal/vertical | ✅ present |
| Pen, Freeform Pen, Curvature Pen | pen, pen-freeform, pen-curvature | ✅ present |
| Path Selection, Direct Selection | path-select, direct-select | ✅ present |
| Shape layers (Rect/Ellipse/Triangle/Polygon/Line) | shape (+ shape-builder, live-paint-bucket) | ⚠️ partial — local `shape` tool appears to consolidate these |
| **Note** | — | ❌ missing |
| **Add / Delete / Convert Point** | — | ❌ missing (no anchor-point editor tools) |
| **Star, Custom Shape** | — | ❌ missing as named tools |
| **Adjustment Brush** | — | ❌ missing |

Tool coverage is roughly 64/71 (~90%) by name; the clear gaps are the Note tool, anchor-point editing tools (Add/Delete/Convert Point), Star and Custom Shape as distinct tools, and the Adjustment Brush. Local tool count (78 ids) actually exceeds Photocraft's named 71 because of GIMP-family tools and type-mask/slice variants Photocraft doesn't enumerate.

#### 3.2 Feature-level gaps (where Photocraft goes beyond the local app)

| Photocraft capability | Local status | Local files most relevant |
|---|---|---|
| 16 live, maskable, reorderable adjustment layers (Curves per-channel, Levels with histogram, Color Lookup .cube/.3dl/.look, Match Color, HDR Toning, …) | not evident in tools.ts | `src/editor/constants/tools.ts`, adjustment pipeline (not in write scope) |
| 8 live layer styles (Drop/Inner/Outer Glow, Bevel & Emboss, Satin, Stroke, Color/Gradient/Pattern Overlay), copy/paste between layers | not evident | UI panels layer-style area (out of write scope) |
| 27 Photoshop blend modes (+6 Paint.NET) | 16 blend modes in `paintBlendOptions` | `src/editor/constants/tools.ts` |
| 8/16/32 bpc, RGB/Grayscale/CMYK/Lab; ICC management; soft proofing; gamut warning | not evident | document/color pipeline (out of write scope) |
| Format breadth: PDN, ORA, XCF, KRA, EXR, HDR, FITS, `.pcraft`, layered TIFF/PSB | not evident | format/io layer (out of write scope) |
| Select Subject running fully local (no cloud/account) | builtin detector + ComfyUI fallback | `object-select` definition in `tools.ts` — good parity already |
| Deterministic, replayable strokes; "Define Brush from Selection" | brush has smoothing/jitter/scatter but no stroke replay | `src/editor/tools/brush.ts`, `brush-tips.ts` |
| Dual-brush, color dynamics, transfer, brush pose, wet edges, build-up, Pulled String smoothing | partial (dual brush present) | `src/editor/tools/brush.ts` |
| History model: whole-document snapshots per transaction, Arc-shared COW tiles, max_states + byte budget, per-state layer targets restored on undo/redo | local history handling not reviewed in this task | editor history/state layer (out of write scope) |
| Command registry (500+ commands) driving UI, CLI, JSON control channel and MCP server from one set of commands | Next.js app; no CLI/MCP evident | app shell / command dispatch (out of write scope) |
| PSD round-trip oracle (307/309 psd-tools files) + compositor oracles (CPU reference vs GPU wgpu, tested against each other) | not evident | test suite (out of write scope) |

---

### 4. Adoptable bug fixes and improvements (with citations)

All citations are real GitHub artifacts fetched from the Photocraft repository (2026-12-12). None were applied to ChaysPhotoStudio — this is read-only research.

**4.1 PR #17561 — "Painting symmetry turns off when its path is deleted, and undo restores it" (fixes #17384)**
- https://github.com/storytold/photocraft/pull/17561
- Author: kubuntugamer; merged into `main`.
- What the user saw: after `path.set 'Path 1'`, `paint.symmetryFromPath {'name':'Path 1'}`, then `path.delete 'Path 1'`, `document.inspect.symmetry` still reported the deleted path as the symmetry source and strokes were still mirrored.
- Cause: `SymmetryAxis::from_path` samples its own copy of the source path, and `path.delete` never touched it — nothing tied symmetry to the path still existing.
- Fix: `path_delete` in `vector_cmds/paths.rs` now asks `symmetry_cmds::symmetry_before_path_delete` (before the edit) whether the name being deleted is the active path symmetry's source (saved paths and `work`), and undo of the delete restores both path and symmetry.
- Relevance to ChaysPhotoStudio: `tools.ts` defines symmetry modes (mirror-x/mirror-y/point/mandala) used by brush/pencil/eraser. If local code ever binds symmetry to a path/shape object that can be deleted, apply the same guard: validate the symmetry source still exists on delete, and restore it on undo. Candidate local files: `src/editor/tools/*.ts` symmetry handling, `src/editor/constants/tools.ts`.

**4.2 PR #23850 — "Options bar: a drag on the percent fields' popup slider runs to the release" (fixes #23847)**
- https://github.com/storytold/photocraft/pull/23850
- Author: davidmann4; merged 2026-12-12 via commit `d26138e5a011f74b6e6b028d2fcdbe508be014df`.
- Bug: dragging a percent field's popup slider in the options bar did not stop at mouse release (the drag "ran to the release").
- Fix shipped as a dependency bump (`craft-libs` rev `894604f2…` → `796cefc2…` in `Cargo.lock`) — the actual interaction fix lives in the shared `craft-libs` UI layer.
- Relevance to ChaysPhotoStudio: `tools.ts` defines many slider options (brush size/hardness/opacity/flow/spacing, retouch tip ctls, `featherCtl`, `mandalaCtl`, transform sliders, etc.). Review slider drag `mouseup`/`pointerup` end handling so a drag always commits or cancels at release. Candidate local files: `src/editor/constants/tools.ts` (slider control defs) and the option control components consuming them.

**4.3 PR #23504 — "Layers panel: a moved right-click no longer opens the previous row's menu" (fixes #23501)**
- https://github.com/storytold/photocraft/pull/23504
- Author: davidmann4; merged into `main`.
- Bug: a right-click that moved between rows opened the context menu for the previous (stale) row instead of the row under the cursor.
- Relevance to ChaysPhotoStudio: any context menus on layer/tool rows must capture row identity at menu-open time, not at a later event. Local analog area: layer panel / toolbar row context menus (app shell, out of write scope; worth a check).

**4.4 Commit f58d30c — "Merge main and preserve document sizing at first floating placement" (Dan, 2026-12-12)**
- https://github.com/storytold/photocraft/commit/f58d30c04719237d61e2cfd0c93938de957e1221
- Relevance: default sizing/placement behavior for newly placed floating content (frames/artboards). Local analog: `frame`, `artboard`, `crop` tool defaults in `src/editor/constants/tools.ts`.

**4.5 Structural improvements worth adopting (pattern-level, no direct code port possible since Photocraft is Rust)**

- **History model** (`crates/ops/src/lib.rs`): whole-document snapshot per transaction, O(layers + tiles) clones via `Arc`-shared copy-on-write tiles, bounded by `max_states` + byte budget, per-state layer targets restored on undo/redo (#1356). If ChaysPhotoStudio's history/undo is reworked, this is the reference model.
- **Dual-compositor oracle testing**: CPU reference compositor vs GPU compositor tested against each other. For a web app, this means comparing canvas output against a reference renderer in tests.
- **PSD round-trip oracle**: pinned corpus (psd-tools, ag-psd, PngSuite, photocraft-corpus), sha256-verified, fetched via `cargo xtask corpus` and tested via `cargo xtask test-corpus` — a model for ChaysPhotoStudio's own fixture-based render tests.
- **Command palette / command registry** (500+ commands; `docs/control-protocol.md`, `apps/photocraft-cli`): one command set served by UI, CLI, JSON control channel and MCP server — the pattern behind Photocraft's agent-readiness and `⌘F` command palette.

---

### 5. Prioritized recommendations for ChaysPhotoStudio

Read-only suggestions only; implementation is out of this task's write scope (`docs/PHOTOCRAFT-INSPIRATION.md` only). Local file targets are given for when the team decides to act.

**P0 — fix-class bugs (pattern adoption from §4):**
1. Slider drag end: verify every slider option in `tools.ts` commits/cancels on pointer release (pattern from PR #23850 / #23847).
2. Symmetry-source validity: if symmetry is ever bound to deletable objects, guard delete/undo like PR #17561 / #17384.
3. Context-menu row identity: capture row identity at menu open (PR #23504 / #23501).

**P1 — tool coverage (close the 64/71 gap):**
4. Add missing tools as new files in `src/editor/tools/` (`note.ts`, `adjustment-brush.ts`, anchor-point tools `add-anchor-point.ts`, `delete-anchor-point.ts`, `convert-point.ts`, `star.ts`, `custom-shape.ts`), define them in `src/editor/constants/tools.ts` (`TOOL_DEFS`), and register in `src/editor/tools/registry.ts`.

**P2 — feature depth:**
5. Live adjustment-layer stack (16 types from Photocraft's list) with masks and reordering; layer styles panel (8 styles) with copy/paste between layers.
6. Extend `paintBlendOptions` in `tools.ts` from 16 to 27 Photoshop blend modes (+ Paint.NET variants).
7. Brush-engine additions from Photocraft's list: Dual Brush (present), Color Dynamics, Transfer, Brush Pose, Wet Edges, Build-up, Pulled String smoothing, stroke replay, 'Define Brush from Selection'.

**P3 — architecture & testing:**
8. Command-registry pattern (one command set for UI + scriptability/CLI/MCP; `docs/control-protocol.md`).
9. Round-trip render test corpus + compositor oracle (CPU vs GPU reference), modeled on `crates/io/tests/it/corpus.rs` and `cargo xtask test-corpus`.
10. History rework on the `crates/ops/src/lib.rs` model (snapshots per transaction, bounded byte budget, per-state layer targets).

---

### 6. Evidence index

| # | Artifact | URL |
|---|---|---|
| 1 | Photocraft repo (Rust photo editor description) | https://github.com/storytold/photocraft |
| 2 | README (71 tools, adjustment layers, styles, formats, commands, tests) | https://raw.githubusercontent.com/storytold/photocraft/main/README.md |
| 3 | ROADMAP.md (56/68 tools, 1,004 merged PRs, docs index) | https://raw.githubusercontent.com/storytold/photocraft/main/ROADMAP.md |
| 4 | docs/gaps.md (ranked work list) | https://raw.githubusercontent.com/storytold/photocraft/main/docs/gaps.md |
| 5 | crates/ops/src/lib.rs (history/transaction model) | https://raw.githubusercontent.com/storytold/photocraft/main/crates/ops/src/lib.rs |
| 6 | PR #17561 (symmetry/path-delete bug fix, fixes #17384) | https://github.com/storytold/photocraft/pull/17561 |
| 7 | PR #23850 (options-bar slider drag fix, fixes #23847; merged d26138e5a0) | https://github.com/storytold/photocraft/pull/23850 |
| 8 | Commit d26138e5a0 (merge of #23850, 2026-12-12) | https://github.com/storytold/photocraft/commit/d26138e5a011f74b6e6b028d2fcdbe508be014df |
| 9 | PR #23504 (layers panel right-click stale row, fixes #23501) | https://github.com/storytold/photocraft/pull/23504 |
| 10 | Commit f58d30c (document sizing at first floating placement, 2026-12-12) | https://github.com/storytold/photocraft/commit/f58d30c04719237d61e2cfd0c93938de957e1221 |
| 11 | Local baseline read: `src/editor/constants/tools.ts` | repo-local (read only) |
| 12 | Local baseline read: `src/editor/tools/registry.ts` (78 tool ids) | repo-local (read only) |

**done_when:** report file written with feature map + adoptable fixes; verified that `docs/PHOTOCRAFT-INSPIRATION.md` exists and cites specific files/PRs. No local source files were modified and no git commands were run, per the teammate contract.

---

### 7. Implementation status (added 2026-12-14, post-parity goal)

Every §5 recommendation has since been acted on. Corrections to §3.2/§4 claims are noted where audits disproved them.

| Item | Status | Evidence |
|---|---|---|
| P0-1 slider drag end | DONE | ReleasableSlider in tool-options-bar.tsx (window pointerup/mouseup; commits + clears on release) |
| P0-2 symmetry-source validity | DONE (no guard needed) | docs/SYMMETRY-AUDIT.md — symmetry is document-axis-based only; no deletable source exists |
| P0-3 context-menu row identity | DONE (already compliant) | task-11 audit: menus snapshot identity at open |
| P1 tool coverage | DONE | note, add/delete/convert-point, star, custom-shape, adjustment-brush (7 ids) |
| P2-5 adjustment layers + layer styles | DONE (already complete locally) | audits: 21 adjustment types live/maskable/reorderable; 10 fx styles live with copy/paste |
| P2-6 blend modes | DONE (25 of 27; dissolve withheld as stochastic) | typed union, GPU-computed, UI/PDF/PSD consistent |
| P2-7 brush engine | DONE | color dynamics, transfer, wet edges, build-up, pulled-string, brush pose, bounded stroke replay, Define Brush from Selection (session tips) |
| P3-8 command registry | DONE (foundation) | typed registry + dispatcher + 44+ commands + Ctrl+Alt+Shift+P palette (runtime-verified); CLI/MCP not in scope for a browser app |
| P3-9 render corpus + oracle | DONE (phase 1) | scripts/render-corpus: CPU oracle (25 modes, W3C math), 34 sha256-pinned fixtures, npm run test:corpus; GPU/CDP phase-2 scaffold documented (README, gpu-cdp.mjs) |
| P3-10 history rework | DONE (audit + one gap fixed) | docs/HISTORY-AUDIT.md; byte budget + cap landed earlier; per-state canvas view restore implemented |

Deferred (documented): Transform Again (new feature, needs transform-spec recording); dissolve blend mode; GPU-vs-CPU corpus cross-test (phase 2, requires a `window.__corpusRenderGpu` hook in src).
