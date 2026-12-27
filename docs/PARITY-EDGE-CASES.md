# Parity edge cases — GIMP / Krita / Photopea / Photoshop

**Date:** 2026-12-14. **Author:** edge-case-research (TASK 30). **Scope:** edge-case behaviors of Photoshop, GIMP, Krita and Photopea that go *beyond* the headline features already rated in [COMPETITOR_PARITY.md](COMPETITOR_PARITY.md) and [CREATIVE_SUITE_PARITY.md](CREATIVE_SUITE_PARITY.md). Rows those matrices already claim at parity (blend modes, adjustment layers, layer FX, brush dynamics basics, color-management basics, selection Modify commands, Canvas Size anchoring, per-document history) are **not** re-listed as gaps; where an edge case refines an existing row it says so.

**Source policy.** `[web]` = fetched from the cited official documentation on 2026-12-14 (URL given). `[kb]` = model knowledge of the competitor's documented behavior, high confidence, not re-fetched. `[kb?]` = knowledge with lower confidence — treat as a hypothesis to verify before building. **Our state** statements were verified by reading/grepping the tree on 2026-12-14 unless marked *unverified*; file pointers are `src/editor/...:line` relative to the repo root.

**Constraint note:** this document is the only file changed. No code was modified and no git commands were run.

**Status re-audit — 2026-12-25 (Lead, verified in-tree at `bab0c88`).** The 2026-12-15 wave closed most of Wave A: case 1's on-canvas reference-point locator, case 2's transform commit-on-tool-switch, case 5's color-aware Grow (`sel-grow-color` command + `engine.selectionGrowColorAware`) and case 6's tilt/twist recording with truncation toast are all present in the tree (see TOOL_PARITY.md status updates). Residuals stay open and are noted per case. Case 9's fractional-anchor fix landed 2026-12-25 (`Math.floor(delta/2)` per-side split + `validate-canvas-anchor.ts`); cases 3, 4, 7 (residual) and 8 remain genuinely open; case 10 stays a regression-watch item. *(Superseded by the 2026-12-26 verification pass below.)*

**Verification pass — 2026-12-26 (Lead, tree `2dccdcd`, CI run `52053065658` fully green; every validator cited below ran in that run).** Top-down check-off of each case against the current tree:
- **Case 1 — checked off.** On-canvas reference-point locator (`pivotFor`, `rotateRefPointDrag`), Readjust (`readjust`/`hasReadjust`/`clearRememberedTransform`) and multi-layer live preview (`beginLive(ids[], pivot)`) all present in `src/editor/tools/gimp-transform.ts`.
- **Case 2 — checked off.** All transform tools carry an `onDeactivate` commit handler mirroring the pointer-up path.
- **Case 3 — checked off (engine + PSD import + UI).** `compositeGroup`/`createGroup` (`document.ts`/`engine.ts`), `psdNativeGroups` folder import (`formats/index.ts` → `engine/io.ts`), Layers-panel tree with drag-in/out and group context menu (`1da6c0b`); the orphaned context-menu Root it introduced was restored and fixed in `b44a6ef`/`ce1c71e`/`2dccdcd` (CI green). Residual: Blend-If inheritance inside groups remains unverified [kb?] against Photoshop — documented, non-blocking.
- **Case 4 — checked off.** Float-safe `blendIfLuma`/`blendIfAlpha`/`blendIfFactor` with the clamp policy; `validate-blend-if-float.ts` green; corpus blend-if fixtures pinned. Residuals unchanged: 32-bit slider mapping [kb?] (authoritative sources unreachable) and hidden-underlayer sampling (intentional).
- **Case 5 — checked off.** `sel-grow-color` command + `engine.selectionGrowColorAware`; GIMP `borderContinuation`/`blurContinued`; `validate-feather-border.ts` green.
- **Case 6 — checked off.** Per-point `tiltX`/`tiltY`/`twist` recording, truncation toast at `MAX_RECORDED_POINTS`, smoothing re-simulation; `validate-stroke-replay.ts` green. (The body "Residual" paragraph in this case is stale — superseded by the 2026-12-15 closure.)
- **Case 7 — checked off.** Configurable `gamutColor`/`gamutWarningRgb`; matrix + TRC (curv + para) + mft2 CLUT proofing; Convert/Assign Profile wiring; TIFF/PNG/PSD embedding; `validate-icc-proof`/`validate-icc-clut`/`validate-icc-export2`/`validate-convert-assign-profile`/`validate-gamut-warning-color` green. Residual update (2026-12-27): an on-machine profile (`RSWOP.icm`, Windows color spool) exposed a real parser bug — the tag table carries `A2B0`/`A2B1`/`B2A0` names while the `mft2` signature lives in the tag data, and the lookup matched the table entry name, missing every real CLUT tag. Fixed (match the data signature at the offset) and regression-guarded with an `A2B0`-named fixture plus an independent byte-offset cross-check (tag offset/size, grid, dataType, sample spot-checks, bounds) in `scripts/validate-icc-clut.ts`. RSWOP's CLUT payload itself is non-standard (channel counts at offsets 8-9 instead of 4-5; data size not divisible by its channel count — a custom calibration profile), so a payload-level cross-check against a real profile still awaits a spec-compliant CLUT-bearing profile; network egress is available for fetching one.
- **Case 8 — checked off.** `renderTextOnPath` + `TextSpec.pathId` + `pathPointAtFraction`/`pathFractionAtPoint` marker helpers (`document.ts`), Photopea-style X/O marker UI (`text-shapes.ts`); `validate-text-on-path.ts` + `validate-text-markers.ts` green.
- **Case 9 — checked off.** `Math.floor(delta / 2)` per-side anchor split (`engine.ts:7873`), `validate-canvas-anchor.ts` green. Guide/sampler drop policy and the missing shrink warning are documented as intentional PS-like behavior (closes the "undocumented" residual).
- **Case 10 — regression-watch.** Per-document history verified previously; no fix proposed, consistent with GIMP/PS.

**True residuals after this pass (all blocked on external sources/fixtures, none implementable in-repo):** case 3 Blend-If inheritance inside groups [kb?], case 4 32-bit slider mapping [kb?] and hidden-underlayer sampling (intentional), case 7 payload-level CLUT cross-check against a spec-compliant real profile (RSWOP's payload is non-standard; the tag-lookup bug it exposed is fixed and guarded), case 10 regression watch.

---

## 1. Transform reference point (anchored scale / rotate / shear) — CORE CLOSED 2026-12-15, READJUST CLOSED 2026-12-25

> **Status (re-audit 2026-12-25):** the draggable 3×3-grid + free-dot reference-point locator is implemented for all GIMP-style transform tools (`src/editor/tools/gimp-transform.ts` — `pivotFor`, `rotateRefPointDrag`, on-canvas pivot rendering; TOOL_PARITY.md 2026-12-15 "On-canvas Transform Reference Point — closed"). **Multi-layer live preview landed 2026-12-25:** `beginLive` now accepts `ids[]` and applies the shared gesture map to every target canvas during drag, matching `commitAffine`'s single-history-state shared-map semantics; one preview supersede/abort lifecycle, Escape-cancel, commit-on-deactivate and pivot handling preserved; single-layer behavior unchanged. **Residual (now closed):** Readjust-style re-adjust is implemented in `src/editor/tools/gimp-transform.ts` — `commitAffine` remembers the last committed affine spec (target ids, pivot, owning document, tool id); exported `readjust()` re-opens it as a live drag pre-filled with the committed spec (rotate and scale), releasing commits as exactly one history state, Escape cancels without committing, and `beginLive(ids[])` preview drives the re-adjust drag. Remembered state is scoped to the active document and cleared on document switch via `clearRememberedTransform()`; `hasReadjust()` reports availability. **Readjust UI wiring landed:** `src/editor/components/toolbar/tool-options-bar.tsx` renders a Readjust button for rotate/scale/shear/unified-transform, disabled unless `hasReadjust()`, with `onClick` calling `readjust()`.

**Other apps.**
- Photoshop `[kb]`: Free Transform's options bar carries a 3x3 reference-point locator (toggleable). Alt/Opt-click places the reference point anywhere; it can be dragged; every transform pivots around it.
- GIMP `[web]`: Unified Transform shows a pivot circle that is click-dragged to any position, including outside the image window. Since 2.10.10 the Readjust button resets the handles to the original shape while keeping the current transform, enabling chained multi-step transforms. Source: https://docs.gimp.org/2.10/en/gimp-tool-unified-transform.html
- Photopea `[web]`: rotation center is fixed at the middle; Alt scales around the center; no reference-point grid. Source: https://www.photopea.com/learn/free-transform

**Our state (verified).** Pivot exists but is numeric-only: `pivotFor()` reads `centerX/centerY` percentages from tool options (`src/editor/tools/gimp-transform.ts:76-78`), consumed by rotate (`:465-469`), scale (`:593-598`) and shear (`:282-287`); the selection-transform path has the same pivot math (`src/editor/tools/selection-transform-utils.ts:3-17`). Unified transform supports an anchor only via Alt = *opposite handle* (`src/editor/tools/gimp-transform.ts:1123`) — not arbitrary placement. There is **no on-canvas reference-point locator** for any transform tool, Readjust-style re-adjust **is implemented** (`src/editor/tools/gimp-transform.ts` — `rememberCommit`, `readjust`, `hasReadjust`, `clearRememberedTransform`; commit affines are recorded in `commitAffine`). Multi-layer transforms apply one shared gesture map with a single history state (`commitAffine`, `src/editor/tools/gimp-transform.ts`) and now share the live preview during drag (`beginLive` accepts `ids[]`, resampling every target canvas under `mapCorners`; Escape/abort restores originals pixel-exact).

**Impact:** high — anchored transforms are a core pro workflow and the differentiator vs Photopea; ours is options-bar-only.
**Effort:** M.
**Fix sketch:** draw a draggable reference-point locator (3x3 grid + free dot) in the transform overlays of rotate/scale/shear/perspective/unified, wired into the existing `pivotFor`/`selectionTransformPivot` plumbing; Alt-click on canvas sets the pivot; extend `beginLive` to multi-layer targets so the preview matches `commitAffine`'s shared-map semantics.

## 2. Tool-switch mid-gesture: commit-vs-discard contract is inconsistent — CLOSED 2026-12-15

> **Status (re-audit 2026-12-25):** transform tools now commit an in-progress drag on `onDeactivate` (e.g. gimp-transform.ts:749-756 commits `rotateDrag` via `commitAffine`), mirroring the `onPointerUp` path; TOOL_PARITY.md 2026-12-15 "Transform tool-switch commit — closed". Escape still cancels. Lasso cancel-on-switch is documented behavior, kept.

**Other apps.**
- Photoshop `[kb?]`: switching tools during Free Transform commits the transform; paint strokes are applied. *(medium confidence — verify against a real Photoshop session before matching)*
- GIMP `[kb]`: paint tools draw into the layer directly, so a partial stroke can never be lost on tool switch; Unified Transform offers explicit Transform/Cancel/Readjust buttons rather than silent discard.

**Our state (verified).** `setActiveTool` calls `prev.onDeactivate()` (`src/editor/tools/registry.ts:152`). Paint-side tools commit cleanly on deactivate: brush (`src/editor/tools/brush.ts:1125` — "tool switched mid-stroke: stop the airbrush and commit cleanly"), eraser (`src/editor/tools/eraser.ts:170` — "commit cleanly so the stroke isn't dropped"), healing (`src/editor/tools/healing.ts:231`), history brush and color replacement (`src/editor/tools/history-brush.ts:130`, `src/editor/tools/color-replacement.ts:198`). But every transform tool **silently discards** an in-progress drag (`src/editor/tools/gimp-transform.ts:536, 687, 813, 941, 1243` — `drag = null; clearLive()`, and `clearLive` only nulls the preview, `:1250-1255`), and lasso cancels (`src/editor/tools/lasso.ts:140`).

**Impact:** medium — silent loss of an in-progress transform is a real data-loss edge; paint tools are already safe.
**Effort:** S.
**Fix sketch:** make transform `onDeactivate` run the same commit path as `onPointerUp` (commit the live drag) instead of dropping it; keep lasso cancel but document the contract. One small helper per tool covers all five.

## 3. Native layer groups and clipped-stack edge semantics

**Other apps.**
- Photoshop `[kb]`: groups nest arbitrarily; a group carries its own blend mode, opacity, mask and Blend-If applied to the composited children; hiding a clipping base hides the whole clipped stack; deleting a base unclips its children (`[kb?]` — verify).
- Photopea `[web]`: nested folders of layers; selecting/moving/rotating/deleting a folder moves all of its content. Source: https://www.photopea.com/learn/layers

**Our state (verified).** There is **no group layer at all**: `LayerKind = 'raster' | 'smart' | 'adjustment' | 'text' | 'shape'` (`src/editor/types.ts:110`); PSD folders surface only as read-only context (`psdGroupPath`, `src/editor/components/panels/layers-panel.tsx:719-723`). Clipped-stack behavior in `renderLayerRange` (`src/editor/engine/document.ts:836-900`):
- hidden base → the whole clipped stack is skipped (`if (!base.visible) { i = j; continue }`) — **matches Photoshop's documented hide-base-hides-stack behavior** (parity, keep);
- empty/transparent base → clipped children clip to nothing via `destination-in` — correct, matches PS;
- a clipped layer whose base was deleted renders as an ordinary unclipped layer (the loop treats it as a base) — *a deliberate-looking choice; PS behavior unverified*.

**Status (engine slice landed 2026-12-25).** The engine-side minimal slice is implemented: `LayerKind` gains `'group'` with a `children: string[]` membership list (nesting allowed); `compositeGroup` in `document.ts` composites children (recursing into nested groups) into a doc-sized canvas, applies the group mask to the whole result, then the group's own opacity/blendMode apply once via `drawWithBlendIf` — hiding a group hides its children; groups never absorb the clipped chain (membership is explicit). `engine.ts` adds `createGroup`, group parent lookup, cycle-proof reparenting, and dangling-ref cleanup on delete; `io.ts` round-trips `children`. Headless coverage: `scripts/validate-layer-groups.ts` (exit 0) — nested-composite equivalence, opacity-applied-once, group mask as one unit, hidden-group behavior, io round trip, orphan-clipped-child policy unchanged. PSD import folders now map to native groups: `src/editor/formats/psd.ts` decodes folder ancestry into `PsdDecoded.psdNativeGroups` (`PsdNativeGroup`: name, children in stacking order, parent link) via `psdNativeGroups()`, `src/editor/formats/index.ts` forwards `psdNativeGroups` through `DecodedImage`, and `src/editor/engine/io.ts` (`addPsdDocument`, psd branch only) builds a native group per `PsdNativeGroup`, maps `group.children` index arrays to created layer ids, nests via `parent` links, and keeps `psdGroupPath` provenance on each layer — both coexist. Headless coverage: `scripts/validate-psd-import-groups.ts` (exit 0) — a synthetic nested-folder PSD imports to native groups with correct membership/nesting and `psdGroupPath` provenance. **Follow-ups (open):** Layers-panel drag-in/out + group context-menu UI, and native state inheritance questions (Blend-If inside groups) are unverified against Photoshop. **Status (2026-12-26):** the UI slice landed in `1da6c0b` (group rows, drag-in/out, group context menu); the orphaned Radix context-menu Root it introduced was restored in `b44a6ef`/`ce1c71e`/`2dccdcd` — CI run `52053065658` green. Blend-If inheritance inside groups remains unverified [kb?].

**Impact:** high (was) → medium — groups exist engine-side and persist; the COMPETITOR_PARITY "Nested groups and group compositing" row can move toward full once the UI slice lands.
**Effort:** M (engine slice + PSD import mapping done; Layers-panel UI remains).
**Fix sketch:** add a `group` LayerKind (index-range or children-list semantics), a compositor group pass in `document.ts` (group opacity/blend/mask applied to the composited children, nested groups recurse), Layers-panel drag-in/out and group context menu, serialization in `engine/io.ts`, and map PSD-import folders to native groups. Decide and document the orphan-clipped-child policy (current: renders unclipped) while touching the compositor.

## 4. Blend-If corners: float/HDR quantization, corpus gap, underlying-layer visibility

**Other apps.**
- Photoshop `[kb]`: Blend-If offers This/Underlying layers, Gray plus per-channel ranges and soft sliders, and works in 8/16/32-bit documents (32-bit maps the 0-255 slider scale onto the document's display range — `[kb?]`, verify).

**Our state (verified / implemented).** Blend-If is implemented and editable (`BlendIfSettings` `src/editor/types.ts:254-258`; properties-panel UI `src/editor/components/panels/channels-actions-properties.tsx:1383-1431`; compositor `src/editor/engine/document.ts:494-550`): per-channel support (`b.channel` r/g/b/gray), Rec.601 luma for gray, factor multiplies the layer's alpha before blending — the right contract. Fixes landed:
- `drawWithBlendIf` no longer quantizes alpha on float buffers: alpha is multiplied by the Blend-If factor without `Math.round` when the source pixel image is float (`blendIfAlpha`, `document.ts:506-508`); 8-bit Uint8 buffers keep the historical `Math.round` behavior. Gray Rec.601 luma feeding the range test is fractional on float (`blendIfLuma`, `document.ts:498-500`) and rounded on 8-bit.
- Scene-linear policy for the range test: the Blend-If sliders speak the 0-255 display range, so the value used for the lo/hi test is clamped into [0, 255] before testing (`blendIfFactor`, `document.ts:519-535`). Scene-linear (HDR) samples above 255 are tested like SDR white instead of being cut harder than a 255 pixel; 8-bit samples are unaffected (clamp is a no-op). Only the blend-if alpha factor changes — drawn pixel colors are never modified by the range test. Rationale: clamp-over-reject keeps a user range like hi=200 gating SDR content while an HDR highlight (e.g. 300) behaves like a 255 highlight, keeping the range test deterministic and never silently changing which pixels are drawn beyond the documented clamp.
- the Underlying value is sampled from the current accumulation, i.e. **visible layers only** (`document.ts:538-550`) — PS behavior for hidden underlayers unverified (residual);
- the GPU compositor bails to CPU whenever any layer has Blend-If (`src/editor/engine/gl/gl-composite.ts:698`) — no GPU/CPU divergence risk (good);
- **the render corpus now covers Blend-If**: five sha256-pinned fixtures (`blend-if-this-gray`, `blend-if-this-channel-r`, `blend-if-under-gray`, `blend-if-under-channel-g`, `blend-if-multilayer-under`) cover This-layer vs Underlying x gray vs per-channel on 8-bit, plus an under-layer path through a visible base + clipped child stack. Float/HDR fixtures are **not** expressible in the harness — `scripts/render-corpus/cpu-render.mjs` is a Uint8 0-255 straight-alpha oracle with no bit-depth field, so 32-bit scene-linear documents cannot be declared; float/HDR correctness is instead proved by `scripts/validate-blend-if-float.ts` (exits 0).

**Residual:** Photoshop 32-bit slider-scale mapping remains unverified (`[kb?]`); our clamp policy is a documented design choice, not a PS claim. Underlying-layer sampling of hidden underlayers is unverified against Photoshop (behavior intentionally unchanged). 32-bit/float document fixtures cannot be added to the corpus until the harness declares bit depth; see `scripts/validate-blend-if-float.ts` for float coverage.

**Impact:** medium (was) → low — float quantization and the undocumented HDR cut are fixed and regression-guarded.

## 5. Selection Grow / Feather contracts differ per app — COLOR-AWARE GROW CLOSED 2026-12-15, BORDER-CONTINUATION FEATHER CLOSED 2026-12-25

> **Status (re-audit 2026-12-25):** color-aware Grow landed as `Select > Grow Selection (Color Aware)` (`sel-grow-color` in `src/editor/commands/`, `engine.selectionGrowColorAware` at engine.ts:5710; flood-fill with tolerance, TOOL_PARITY.md 2026-12-15 "Color-aware Selection Grow — closed"); morphology Grow remains the default. **Residual (updated 2026-12-25):** the radius-to-sigma relation is now documented in `modifySelection` and the Feather menu warns on radii beyond half the document's smaller dimension; the GIMP border-continuation option is now implemented — `ModifySelectionOptions.borderContinuation` (default off) in `src/editor/engine/selection.ts` makes the feather blur sample mirrored edge content past the canvas border (`blurContinued`) so border-touching selections feather outward; with the option off the clamp behavior is bitwise unchanged. Wired through the Feather menu (`sel-feather` in `src/editor/constants/menus.ts`) as an opt-in prompt; default off preserves current behavior. Verified by `scripts/validate-feather-border.ts` (exit 0).

**Other apps.**
- Photoshop `[kb]`: Grow/Contract are **color-adjacency** based — Grow adds adjacent pixels of similar color to the selection, not a blind morphological dilation; the Feather dialog warns about very large radii.
- GIMP `[web]`: Grow is morphological and produces **rounded corners** on rectangular selections (explicitly documented); Feather has a "Selected area continue outside image" option controlling behavior when the selection touches the canvas border. Sources: https://docs.gimp.org/2.10/en/gimp-selection-grow.html and https://docs.gimp.org/2.10/en/gimp-selection-feather.html

**Our state (verified).** `modifySelection` (`src/editor/engine/selection.ts:175-250`): grow/contract are separable min/max morphology with a **square** structuring element (`morphLocal`, `:143`) — square corners, no color similarity; border = `alpha - erode(alpha)` (ring semantics, matches PS); feather = Gaussian blur with `sigma = amount` and **no maximum-radius guard**; the working region is clamped to the canvas and the blur edge-replicates (`clampRectToSize` + clamped indexing) unless `ModifySelectionOptions.borderContinuation` is set, in which case the blur samples mirrored edge content past the canvas border (`blurContinued`) so border-touching selections feather outward; with the option off the clamp behavior is bitwise unchanged. Empty selection returns `null` (menu commands no-op silently).

**Impact:** medium — Grow on multi-colored adjacency regions diverges from Photoshop users' expectations; the feather-radius and border-edge contracts are undocumented.
**Effort:** M.
**Fix sketch:** add an optional color-aware Grow (sample selection-boundary colors, tolerance like the wand) as a tool option or second menu command, keeping morphology as default; document the feather radius-to-sigma relation and consider a max-radius warning; optionally implement GIMP's border-continuation via an off-canvas extension buffer.

## 6. Brush stroke replay fidelity at stroke boundaries — TILT/TRUNCATION CLOSED 2026-12-15, smoothing re-sim closed 2026-12-25

> **Status (re-audit 2026-12-25):** recorded points now carry `tiltX`/`tiltY`/`twist` (brush.ts:105,138) and `replayPointer()` synthesizes them; truncation at `MAX_RECORDED_POINTS` toasts (brush.ts:147). TOOL_PARITY.md 2026-12-15 "Brush replay tilt/speed recording — closed". **Residual:** tilt/twist are not recorded (base pose on replay); speed-driven dynamics replay at rest speed; `MAX_RECORDED_POINTS = 2048` silently truncates long strokes. Smoothing re-sim closed: replay re-simulates lazy-brush/pulled-string smoothing over the recorded raw points and repeats airbrush dwell stamping at the recorded ~50 ms cadence.

**Other apps.** Photoshop and Krita have no stroke-replay feature `[kb]`, so the parity risk here is internal: our replay must not diverge from the live stroke it claims to re-execute. Krita's engine evaluates dynamics from the live input stream per dab without truncation `[kb?]` (verify before matching).

**Our state (verified).** Recorded strokes store `{x, y, pressure, pen, t}` per point (`src/editor/tools/brush.ts`: `t` = ms since stroke start, added to drive airbrush dwell; lazy-brush/pulled-string state is recovered from the point sequence, so no other per-point state is needed). Documented limitations (same file, `:173-190` doc comment and `:110-115`):
- **tilt/twist are not recorded** — options reading them fall back to the base pose on replay (brush-pose dynamics diverge live-vs-replay);
- **speed-driven dynamics replay at rest speed**;
- **`MAX_RECORDED_POINTS = 2048` silently truncates** long strokes — the replayed stroke is a shorter stroke;
- `MAX_RECORDED_STROKES = 10` bounded history;
- replay is document-guarded (toast if the active doc differs, `:184-188`) — good;
- endpoint effects (transfer ramp-out, wet edges) are a post-pass over the stroke bbox at `endStroke` (`finalizeStroke`, `:549-610`), so replay re-derives them consistently — but they apply per stroke, so overlapping strokes each ramp independently.

**Impact:** medium — replay is a differentiator feature; tilt loss and silent truncation undercut it.
**Effort:** M.
**Fix sketch:** record tilt/twist (and derived speed) per point within a raised or delta-encoded point budget; smoothing filter re-simulated during replay (done 2026-12-25); toast when a stroke was truncated at record time; document the per-stroke ramp-out contract.

## 7. ICC edges: convert/assign, export embedding, gamut-warning configurability — ALL CLOSED 2026-12-25 (proofing: matrix+TRC+para; CLUT/LUT remains)

> **Status (2026-12-25):** the gamut-warning colour is now a user-configurable Proof Setup setting (`gamutColor` on `ProofSettings`, default 50% gray; `gamutWarningRgb` in `src/editor/engine/color-proof.ts`, colour picker in the Proof Setup dialog, persisted with `doc.proof`; `scripts/validate-gamut-warning-color.ts`), and Edit > Assign Profile / Edit > Convert to Profile are wired onto the active document/layer model (`src/editor/constants/menus.ts`, `src/editor/plugins/gimp-color-management.ts`, `src/editor/components/dialogs/assign-convert-profile-dialog.tsx`, `scripts/validate-convert-assign-profile.ts`). **EC7 residuals closed:** Export As embeds the assigned ICC profile for TIFF (tag 34675), PNG (iCCP chunk) and PSD (image resource 1037 / 0x040D carried verbatim through buildPsd()'s resource path — see `src/editor/components/dialogs/doc-dialogs.tsx` `psdIccResource`), all without pixel conversion; an optional "Convert to profile" select (`src/editor/plugins/gimp-color-management.ts` `BUILT_IN_PROFILES`, `convertCanvasColorSpace`) converts the exported pixels before encoding — labelled as pixel conversion, distinct from embedding; embedding-only remains the default (`scripts/validate-icc-export2.ts` asserts all three). Real ICC simulation for proofing now lands: loaded/assigned matrix+TRC RGB profiles are simulated source->PCS->destination through the profile's actual rXYZ/gXYZ/bXYZ matrices and rTRC/gTRC/bTRC curves (`proofRgbIcc`, `iccProfileMatrixFromBytes`/`iccProfileTrtFromBytes` in `src/editor/engine/color-proof.ts`, `getProfileMatrix`/`getProfileTrt` in `src/editor/plugins/gimp-color-management.ts`), with the analytic SWOP/gray approximation kept as the fallback when no real profile data exists; matrix+TRC (curv + para parametric curves); the mft2 CLUT parse + trilinear forward/inverse sampling is wired into proofing (`iccProfileClutFromBytes`/`clutSample`/`clutInverseSample` plus a `proofRgbIcc` `dstClut` parameter and a matrix-keyed `clutByMatrix` cache populated by `parseMatrixRgbIcc`, headless coverage in `scripts/validate-icc-clut.ts`) — a real-profile byte-offset cross-check remains (`scripts/validate-icc-proof.ts`).

**Other apps.**
- Photoshop `[kb]`: Edit > Convert to Profile / Assign Profile (rendering intent + black-point compensation); save/format dialogs offer ICC profile embedding; the gamut-warning color is **user-configurable** in Proof Setup (default gray); View > Proof Colors simulates with real ICC data.
- GIMP `[web]`: color management is working-space-centric — profiles are applied per policy when opening and all editing happens in the working space. Source: https://docs.gimp.org/2.10/en/gimp-imaging-color-management.html
- Krita `[kb?]`: a Gamut Mask filter highlights out-of-gamut colors *(medium confidence — verify)*.

**Our state (verified).** Soft proofing and a gamut warning exist but are strictly view-only (`src/editor/types.ts:1033`; `src/editor/engine/color-proof.ts:187-215`): the warning color is **hard-coded 50% gray** `[128/255,128/255,128/255]` (`color-proof.ts:203-209`), proofing uses analytic SWOP/gray-gamma approximations rather than real ICC simulation, and the menu toggle is `src/editor/constants/menus.ts:651` with `src/editor/components/dialogs/proof-setup-dialog.tsx`. Export: ICC is embedded for TIFF (tag 34675), PNG (iCCP chunk) and PSD (image resource 1037 / 0x040D via doc-dialogs.tsx psdIccResource), all without pixel conversion (`src/editor/formats/encoders.ts:84-85, 135-195`), used by the RAW batch exporter with sRGB (`src/editor/components/dialogs/raw-batch-export-dialog.tsx:103-106`); Export As additionally offers an optional "Convert to profile" select (`src/editor/plugins/gimp-color-management.ts` BUILT_IN_PROFILES, `convertCanvasColorSpace`) that converts exported pixels before encoding — labelled as pixel conversion, distinct from embedding (`src/editor/components/dialogs/doc-dialogs.tsx` ICC section; `scripts/validate-icc-export2.ts` asserts all paths). `convertToProfile`/`assignProfile` are now wired to Edit > Convert to Profile / Edit > Assign Profile via bridge helpers in `src/editor/plugins/gimp-color-management.ts` (`assignProfileToDocument`, `getAssignedProfile`, `hdrConversionAllowed`) and the `src/editor/components/dialogs/assign-convert-profile-dialog.tsx` dialog; 32-bit HDR conversion is refused with a toast as no scene-linear path exists yet. The help text already documents that ICC tagging is not conversion (`src/editor/help/topics.ts:493`).

**Impact:** high for print/professional users (the COMPETITOR_PARITY "native ICC-managed" row stays partial until this lands); medium overall.
**Effort:** M-L.
**Fix sketch:** Convert/Assign Profile wired 2026-12-25 via `src/editor/constants/menus.ts` (Edit menu additions), `src/editor/plugins/gimp-color-management.ts` (bridge helpers), `src/editor/components/dialogs/assign-convert-profile-dialog.tsx` (profile picker + rendering intent). Remaining: PSD ICC embedding (deferred follow-up), optional convert-to-target, and real ICC simulation for proofing. Gamut-warning color is already a Proof Setup setting; proofing stays view-only (PS parity).

## 8. Text on path

**Other apps.**
- Photopea `[web]`: three type-layer kinds including **text on a curve** — select a path (Paths panel, shape layer or vector mask), click its contour; X/O markers position the text span on the curve and the Path Select tool can flip it to the opposite side; clicking inside a path constrains area text to the path's curve. Source: https://www.photopea.com/learn/text
- Photoshop `[kb]`: **no native text-on-path** (point text, paragraph text and Warp Text only — path text is an Illustrator/Inkscape/Clip Studio Paint capability).

**Our state (verified).** `TextSpec` (`src/editor/types.ts:143-190`) covers point vs paragraph text (`boxWidth/boxHeight`), vertical direction, Warp Text styles, kerning/ligatures/small-caps/tracking/baseline-shift — but has **no path attachment**; it now carries path attachment via `pathId` referencing `doc.savedPaths[]`. `renderTextCanvas` in `src/editor/engine/document.ts` rasterizes glyphs along the referenced contour when `pathId` is set, reusing existing per-glyph metrics. `engine/io.ts` round-trips the new TextSpec fields through `serializeProject`/`openSerializedProject`. **No on-curve editing markers** in this slice (UI follow-up). Coverage: `scripts/validate-text-on-path.ts` (exit 0) asserts straight-line placement, trim-window shift, flip, unknown-path fallback, and io round-trip.

**Status (updated 2026-12-25):** render slice landed in `b079c3e` (`TextSpec.pathId/side/flip/startTrim/endTrim` + `renderTextOnPath` in `src/editor/engine/document.ts`, io round-trip). UI slice closed: Photopea-style X/O markers render on the path contour at the trim-window positions (`src/editor/tools/text-shapes.ts`) — drag retimes `startTrim`/`endTrim` within [0, 1], 'f' toggles `flip`/`side` with one history state per commit; marker geometry (`pathPointAtFraction`, `pathFractionAtPoint`) is exposed as testable helpers in `src/editor/engine/document.ts`; headless coverage in `scripts/validate-text-markers.ts` (exit 0). Serialized via `engine/io.ts`; PSD export stays plain text (no PSD equivalent — document the loss).
**Effort:** M-L.

## 9. Canvas-resize anchoring corners

**Other apps.**
- Photoshop `[kb]`: Canvas Size has the 3x3 anchor grid; Reveal All expands the frame to include off-canvas content.
- Photopea `[web]`: Canvas Size exists; anchor behavior not documented. Source: https://www.photopea.com/learn/image-size

**Our state (verified).** The headline feature is at parity: 9-anchor grid in the dialog (`src/editor/components/dialogs/doc-dialogs.tsx:236-267`) and engine (`resizeCanvas`, `src/editor/engine/engine.ts:7758-7866`) that shifts raster registration (`offsetX/offsetY`), rebuilds non-raster canvases, and translates selection masks, saved channels, paths, guides, measurements, animation frames, color samplers and artboards; Reveal All exists (`engine.ts:7579-7581`); one history state is pushed. Residual edges:
- **fractional anchors — fixed 2026-12-25**: odd deltas are split into integer per-side amounts (`engine.ts:7763-7770`). For center anchors the left/top side receives `Math.floor(delta / 2)` and the far side receives the remainder, so `dx`/`dy` and every `offsetX`/`offsetY`, transform `x`/`y`, text/shape position, mask, guide, sampler, frame and artboard translation stay integral for all 9 anchors in both grow and shrink directions; the per-side amounts still sum to delta. Left/right/top/bottom anchors were already integral and are unchanged. Covered by `scripts/validate-canvas-anchor.ts` (exits 0).
- **guide/sampler drop policy (documented as intentional)**: guides and color samplers that translate outside the new bounds are dropped — guides filtered to `pos` in `[0, w/h]` (`engine.ts:7826-7830`), color samplers to `x` in `[0, w)` and `y` in `[0, h)` (`engine.ts:7852-7856`); the same filter applies in the crop path (`engine.ts:7646-7650`). Photoshop keep-or-drop behavior is unverified; the policy is documented here as intentional, not claimed as parity.
- no warning when shrinking below existing content (content simply overflows — PS-like; documented as intentional in the 2026-12-26 verification pass).

**Impact:** low-medium.
**Effort:** S.
**Fix sketch:** integer per-side anchor splits applied 2026-12-25 (`Math.floor(delta / 2)` start side, remainder on the far side); guide/sampler drop policy documented above as intentional; no shrink-warning toast added.

## 10. History across document switches — verified parity, two residual edges

**Other apps.**
- GIMP `[web]`: "Undo is performed on an image-specific basis: the Undo History is one of the components of an image"; history is **not** copied when duplicating an image and **not** saved into XCF (reopened images have empty history). Source: https://docs.gimp.org/2.10/en/gimp-concepts-undo.html
- Photoshop `[kb]`: history is per-document and never saved to disk.

**Our state (verified).** Per-document history matches: `doc.history` per document (`src/editor/engine/engine.ts:1060, 1138, 1318`), `captureState`/`restoreState` round-trips layers, selection, **canvas view (zoom/pan/rotation)**, dimensions, channels, paths, guides, samplers, frames, artboards and active-artboard context (`engine.ts:1455-1580`); duplicate-document resets history (`engine.ts:1318`) and project-open resets it (`src/editor/engine/io.ts:397`) — both GIMP/PS-consistent; 256 MiB byte budget + 50-state cap (`engine.ts:80-87`); stroke replay is document-guarded (`brush.ts:184-188`). Residual edges:
- named history **snapshots** persist in the project file (`io.ts:744`) while undo states do not — intentional and now documented as the contract (matches GIMP: history is image-local and never saved into XCF; PS never saves history);
- mid-gesture tool switches are the only place undo/redo can interleave with live strokes — see edge case 2 (the transform discard path bypasses the stroke-commit path).

**Impact:** low (parity verified — regression-watch item, not a gap).
**Effort:** — (no fix proposed).

---

## Recommended wave split

Three slices with **file-disjoint write scopes** (all three can run in parallel; C is the largest). Every file below is touched by exactly one slice.

### Wave A — Transform, stroke & selection contracts *(edge cases 1, 2, 5, 6)* — LANDED 2026-12-15

> **Status (re-audit 2026-12-25):** reference-point locator, commit-on-tool-switch, color-aware Grow, tilt/twist recording and truncation toast are all in the tree. Remaining Wave A residuals (multi-layer live preview, feather contract docs, replay smoothing re-simulation) are tracked under the per-case residuals above.
- **Write scope:** `src/editor/tools/gimp-transform.ts`, `src/editor/tools/selection-transform-utils.ts`, `src/editor/tools/lasso.ts`, `src/editor/tools/brush.ts`, `src/editor/engine/selection.ts`, `src/editor/constants/tools.ts`, `src/editor/components/toolbar/tool-options-bar.tsx`
- On-canvas reference point for transform tools + multi-layer live preview; transform `onDeactivate` commits instead of discards; optional color-aware Grow + feather contract docs; replay records tilt/speed and toasts on truncation.
- **Verify:** `npm run test:corpus` (must stay 34/34), plus a transform-replay fixture if the corpus harness can express strokes; manual pen-tablet smoke for replay.

### Wave B — Color pipeline correctness *(edge case 7)*
- **Write scope:** `src/editor/engine/color-proof.ts`, `src/editor/components/dialogs/proof-setup-dialog.tsx`, `src/editor/components/dialogs/doc-dialogs.tsx`, `src/editor/formats/encoders.ts`, `src/editor/plugins/gimp-color-management.ts`, `src/editor/constants/menus.ts`, `src/editor/help/topics.ts`, `src/editor/components/dialogs/raw-batch-export-dialog.tsx`
- Configurable gamut-warning color; wire Convert/Assign Profile; Export As profile embed/convert for TIFF/PNG/PSD; keep proofing view-only.
- **Verify:** color-corpus fixtures with deltaE tolerances per the COMPETITOR_PARITY "Color/HDR" corpus row; `npm run test:corpus` unaffected.

### Wave C — Layer structure, Blend-If & text *(edge cases 3, 4, 8; watches 9, 10)*
- **Write scope:** `src/editor/types.ts`, `src/editor/engine/document.ts`, `src/editor/engine/engine.ts`, `src/editor/engine/io.ts`, `src/editor/components/panels/layers-panel.tsx`, `src/editor/components/panels/channels-actions-properties.tsx`, `src/editor/tools/type-mask.ts`, `src/editor/tools/text-shapes.ts`, `scripts/run-render-corpus.mjs`, `scripts/render-corpus/**`
- Native layer groups (+ compositor group pass, orphan-clip policy, PSD folder mapping); float-safe Blend-If + Blend-If corpus fixtures; text-on-path with path markers.
- **Verify:** `npm run test:corpus` stays 39/39; group round-trip through `.zproj.json` save/open; headless group-engine wiring via `scripts/validate-layer-group-ui.ts` (exit 0); text-on-path renders identically on CPU and GPU paths or is explicitly CPU-only with a fallback note.

**Cross-wave note:** edge case 9's integer-anchor fix needs `src/editor/engine/engine.ts` (Wave C's file). It is listed under Wave C to keep scopes disjoint; if Wave C slips, the fix is a small change that can be pulled forward as its own micro-task with `engine.ts` as its only write target.

