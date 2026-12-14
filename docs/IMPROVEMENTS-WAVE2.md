# Improvement Sweep — Wave 2 (Task 14)

Read-only audit of the ChaysPhotoStudio editor for concrete bugs, UX rough edges, and quick parity wins.
Prepared by: 'improvement-sweep' (delegated by 'lead'). Work scope: this file only (`docs/IMPROVEMENTS-WAVE2.md`).
No source files were modified; no commits were made; no builds or tests were run (static audit only — every
claim below is from source reading and scripted AST/text cross-checks, never from a runtime check).

- Base ref: `0363e2c` (working tree had pre-existing sibling edits in several files — e.g.
  `src/editor/constants/tools.ts`, `src/editor/types.ts` — blend-mode/adjustment-layer siblings were
  active during the audit, so line numbers are against the working tree as read on 2026-12-14). Only
  `docs/IMPROVEMENTS-WAVE2.md` was created by this task; nothing else was modified.
- Excluded per task instruction: blend modes and adjustment layers (siblings own those).
- Method: TypeScript-AST parse of `TOOL_DEFS` (85 tool defs) and `registry.ts` (85 mappings), corpus-wide
  option-key consumption scan over 391 files in `src/editor`, hardcoded-key diff of the GIMP tool-options
  panel, dialog/type registry diffs, and targeted reads of toolbar/panel/dialog sources.

---

## Items (ordered by user impact)

### 1. Transform tools advertise 4 clipping modes; only 2 exist — `crop` and `crop-aspect` are silently ignored

- **Evidence:** `src/editor/constants/tools.ts:212,220,227,232,247,253,266,272` declare
  `clipping` options `Adjust / Clip / Crop to Result / Crop with Aspect` for rotate, scale, shear,
  perspective, unified-transform, handle-transform, cage-transform and warp-transform.
  `src/editor/tools/gimp-transform.ts:174-178` (`readTransformOptions`) collapses the choice to a boolean:
  `clip: getOptions(id).clipping === 'clip'`. The resamplers only accept that boolean:
  `src/editor/image-ops/transform.ts:30-31` and `:39-41` (`clip?: boolean`), consumed at `:103,112` and
  `:492,500`. `'crop'`/`'crop-aspect'` therefore behave exactly like `'adjust'` in every tool.
- **Why it matters:** two of four advertised modes produce no difference and no feedback — the same
  declared-but-unconsumed class as the cage-transform interpolation/clipping precedent (which was fixed by
  adding `readTransformOptions`; the value-level gap remains). Users doing precision work pick 'Crop to
  Result' expecting bounds-trimmed output and silently get unclipped growth.
- **Effort:** M — either implement GIMP crop/crop-aspect semantics in `warpCanvasToQuad`/`warpCanvasToMesh`
  (trim result to layer bounds, aspect-locked crop), or until then collapse the select to 2 real options +
  a hint so the UI stops promising behavior that does not exist.
- **Slice:** W3-A.

### 2. ~25 native `prompt()` calls for names, numbers and note text — blocking, unstyled, silently no-op on bad input

- **Evidence (call sites):** `src/editor/constants/menus.ts:562,606,609,612-616,658` (defringe, grow,
  select-similar, border/smooth/expand/contract/feather, new guide),
  `src/editor/components/workspace/canvas-context-menu.tsx:103,165` (rename layer, defringe),
  `src/editor/tools/note.ts:115` (edit note text — multi-line content in a single-line prompt),
  `src/editor/components/panels/history-navigator-histogram.tsx:51,58,64` (snapshot name/rename/note),
  `src/editor/components/panels/paths-panel.tsx:33`, `tool-presets-panel.tsx:72,93`,
  `layer-comps-panel.tsx:39`, `info-panel.tsx:89,291,364`, and
  `src/editor/plugins/gimp-color-picker.ts:1125` (export format). No shared prompt/input dialog exists
  anywhere in `src` (grep for PromptDialog/InputDialog: zero hits), while the app otherwise has a full
  shadcn dialog system (`src/editor/components/dialogs/dialog-manager.tsx`).
- **Why it matters:** `prompt()` blocks the main thread, cannot be themed (breaks dark/light/OLED presets),
  offers no validation or clamping, and gives no feedback on bad input — e.g. `selectionModify` silently
  returns with no toast when the entered width is not a finite positive number
  (`src/editor/engine/engine.ts:5631`), so a typo in 'Border…' looks like a dead menu item. The note tool
  forces multi-line text through a single-line field.
- **Effort:** M — one small themed `PromptDialog` (text/number variants, min/max, multiline flag) registered
  in `dialog-registry.ts`, then migrate the call sites; keep `null`-on-cancel semantics.
- **Slice:** W3-C.

### 3. Patch tool's selection `mode` (New/Add/Subtract/Intersect) is declared but never read

- **Evidence:** `src/editor/constants/tools.ts:450` — the `patch` def includes `selMode` (mode:
  new/add/subtract/intersect). The implementation in `src/editor/tools/healing.ts` never reads it:
  the lasso always restarts (`healing.ts:943-948`: `// (re)start freehand lasso` → `lassoPts = [...]`),
  and the shared combine helper `combineMode` (`src/editor/tools/shared.ts:16`) has zero call sites in
  healing.ts (grep: none). `patchTool` reads `heal`, `direction`, `pattern*`, `structure`, `color`,
  `diffusion`, `sampleAllLayers` (`healing.ts:888-895,1038,1085-1092,1133-1151`) but not `mode`.
- **Why it matters:** the options bar shows a Mode select that does nothing — shift/alt-style accumulation
  of patch areas is advertised and impossible. Same defect class as item 1.
- **Effort:** S — either wire `combineMode(p, getOptions('patch').mode)` into the lasso commit (and support
  modifier-key overrides like the other lasso tools), or drop `selMode` from the patch def.
- **Slice:** W3-A.

### 4. 'Transform Again' does not exist

- **Evidence:** grep for `Transform Again|transformAgain|transform_again` across `src`: zero hits.
  The transform primitives it would re-run already exist: `engine.directTransformLayer` /
  `engine.transformLayer` called from `src/editor/tools/gimp-transform.ts:246,260,309,331`.
  `docs/PHOTOCRAFT-INSPIRATION.md:46` lists Transform Again among Photocraft's transform features
  (and it is not in the doc's already-scheduled sibling work).
- **Why it matters:** re-applying the last transform (to another layer, or after undo/redo) is a core
  Photoshop/GIMP expectation (Ctrl+Shift+T / Shift+Ctrl+T). Users currently must re-drag or re-type values.
- **Effort:** M — record the last committed transform spec (ids-agnostic: sx/sy/rotation/pivot/shear or
  warp mesh + target kind) in the engine, add menu item + shortcut + history label.
- **Slice:** W3-C.

### 5. Dead GIMP Tool Options panel: 154-line component never rendered, and its hardcoded key allow-list has drifted (90 controls hidden if revived)

- **Evidence:** `src/editor/components/panels/gimp-tool-options.tsx:71` exports `GimpToolOptionsPanel`,
  but the only reference in all of `src` is its own definition (grep `GimpToolOptions`: 1 hit). The
  registered `tool-options` panel renders `ToolOptionsBar` instead (`src/editor/components/panels/panel-registry.ts:73,180`).
  The component filters options through hardcoded per-tool key lists (`gimp-tool-options.tsx:14-69`,
  filter at `:84-86`; the 'Advanced' fallback at `:127-149` only covers the already-filtered set).
  AST diff of those lists vs `TOOL_DEFS`: 90 declared controls are not in any list — brush hides 29
  (the entire jitter/scatter/texture/dual-brush subsystem), eraser 12, mixer-brush 9, plus smaller gaps
  (e.g. magic-wand `edgeDetection`), and 31 tools have no section entry at all (inconsistent behavior).
- **Why it matters:** either dead code that will keep drifting (it already has), or — if someone wires it
  up expecting parity with the GIMP dock — it silently hides most brush-engine controls. Two option UIs
  with different visibility rules is also a maintenance trap.
- **Effort:** S to delete; M to keep (derive section membership from `TOOL_DEFS` groups/hints instead of a
  hardcoded list, register it as an alternative panel, or delete the file).
- **Slice:** W3-B.

### 6. Interpolation options LoHalo/NoHalo silently behave as Cubic with no disclosure

- **Evidence:** 8 transform tools offer `none/linear/cubic/lohalo/nohalo`
  (`src/editor/constants/tools.ts:211,219,226,231,246,252,265,271`).
  `src/editor/tools/gimp-transform.ts:159-172` (`normalizeInterp`) maps `lohalo`/`nohalo` (and anything
  unrecognized) to `'cubic'` — the comment documents the fallback, but the UI never tells the user.
- **Why it matters:** users choosing a halo-aware resampler for upscale/downscale get cubic with no
  indication; 'unrecognized → cubic' also masks future key typos. Minimum fix is honesty in the UI
  (hint on the option or a toast at commit); full fix is implementing the two modes.
- **Effort:** S (disclose) / L (implement LoHalo/NoHalo in `image-ops/transform.ts`).
- **Slice:** W3-A.

### 7. Select & Mask pointer handler dereferences `engine.activeDoc!` and `previewRef.current!` without guards

- **Evidence:** `src/editor/components/dialogs/advanced-dialogs.tsx:611-619` — `pointerDoc` does
  `const d = engine.activeDoc!` and `const canvas = previewRef.current!` then reads `d.width`; the sibling
  `applyBrushPoint` (`:627-629`) correctly guards `if (!d || !alpha) return`. Closing the document (or
  recovery flow) while Select & Mask is open makes any pointer move throw a TypeError.
- **Why it matters:** a crash-class null deref in a dialog users keep open for long refine sessions;
  trivial to hit via File > Close while the dialog stays mounted.
- **Effort:** S — early-return (or auto-close the dialog) when `activeDoc`/ref is missing.
- **Slice:** W3-C.

### 8. History is capped at a fixed 50 states with no byte budget

- **Evidence:** `src/editor/engine/engine.ts:78` (`export const MAX_HISTORY = 50`) and the count-only trim
  at `:1344-1347`. Per-layer copy-on-write pixel snapshots already mitigate cost
  (`:1339-1341`, `cloneHistoryLayer` at `:1362+`), but each state still pins every changed layer's pixels.
  `docs/PHOTOCRAFT-INSPIRATION.md:56,155` describes Photocraft's model: `max_states` plus an approximate
  byte budget, with per-state layer targets restored on undo/redo.
- **Why it matters:** on large 16/32-bit or HDR documents, 50 changed-layer snapshots can exhaust browser
  memory and kill the tab; a byte budget degrades depth instead of crashing. Not scheduled by siblings.
- **Effort:** M — accumulate estimated snapshot bytes per state, evict oldest beyond a configurable budget
  (keep the 50-state cap as the upper bound).
- **Slice:** W3-C.

### 9. Gradient editor in the options bar uses native `<select>` elements — inconsistent theming

- **Evidence:** `src/editor/components/toolbar/tool-options-bar.tsx:214-235` — the 'Imported gradient…'
  picker (and the preset-import flow around `:236-245`) uses raw `<select>`/`<option>` markup, while every
  other select in the same file uses shadcn `Select` (`:474-490`) with the documented h-6 sizing fix.
  Native selects render with OS chrome and ignore the app's dark/light/OLED/Photoshop/Fireworks themes.
- **Why it matters:** visible theming break in a core paint-tool surface; also misses the keyboard/
  a11y behavior the shadcn components provide.
- **Effort:** S — swap to the existing `Select` components with the same `className` conventions.
- **Slice:** W3-B.

### 10. `ReleasableSlider` attaches its window release-listener only after a value change (ref read in effect deps)

- **Evidence:** `src/editor/components/toolbar/tool-options-bar.tsx:351-394` — `useEffect(..., [dragging.current, commit])`
  at `:369-378`. `dragging.current = true` is set in `onPointerDown` (`:388-391`) but a ref write causes no
  re-render, so the effect does not re-run; the window `pointerup/mouseup` listeners are only attached on
  the render triggered by the first `onValueChange`. A grab-and-release without movement leaves the flag
  stuck until the next drag, producing one redundant `onChange(value)` write on the following release.
  (The main photocraft #23850 pattern is correctly implemented here — see `docs/PHOTOCRAFT-INSPIRATION.md:136-141`
  — this is the residual edge.)
- **Why it matters:** low direct impact (a harmless duplicate store write, e.g. an extra clone-stamp
  `sourceTransforms` update), but the ref-in-deps pattern is fragile and will bite the next editor of this
  component.
- **Effort:** S — track dragging in state (or attach listeners unconditionally with a flag check inside
  `onUp`) instead of reading the ref in the dependency array.
- **Slice:** W3-B.

### 11. Dead export `useToolOptions` returns the shared mutable defaults object

- **Evidence:** `src/editor/store.ts:2050-2051` — `return useEditorStore(s => s.toolOptions[tool]) ?? TOOL_MAP[tool].defaults`.
  Zero consumers in `src` (grep `useToolOptions`: only the definition). The fallback hands out the
  `TOOL_DEFS` defaults object itself, not a copy — the first consumer that mutates it pollutes defaults
  app-wide; `TOOL_MAP[tool]` is also unguarded for unknown ids.
- **Why it matters:** no current user impact, but it is a loaded gun for the next feature that reaches for
  the 'convenience hook' (every real consumer inlines `s.toolOptions[x] ?? def.defaults[x]` instead,
  e.g. `tool-options-bar.tsx:89`, `gimp-tool-options.tsx:117`).
- **Effort:** S — delete it, or return `{ ...defaults }` and guard the lookup.
- **Slice:** W3-B.

### 12. `(engine as any)._activeToolId` — ad-hoc undeclared engine field written from 5 sites

- **Evidence:** writes at `src/editor/keyboard-shortcuts.ts:32`,
  `src/editor/components/workspace/canvas-workspace.tsx:102`,
  `src/editor/components/shell/editor-app.tsx:809`, `src/editor/components/shell/welcome-screen.tsx:58`,
  `src/editor/components/dialogs/all-tools-dialog.tsx:32`; reads at
  `src/editor/engine/render.ts:407,533` (`(engine as any)._activeToolId ?? currentToolId()`).
  `src/editor/engine/engine.ts` contains no `_activeToolId` declaration (grep: zero hits) — the property
  is bolted onto the instance at runtime, duplicating the registry's `activeToolId`/`getActiveToolId()`
  (`src/editor/tools/registry.ts:146-156`).
- **Why it matters:** two sources of truth for the active tool with no compile-time link; a rename in the
  registry silently diverges the render path (which would then always fall back). All 5 writers also call
  `setActiveTool`, so today the field is redundant — removing it (or adding a proper engine getter) is cheap.
- **Effort:** S — drop the writes and read `getActiveToolId()` in render.ts (verify render path first).
- **Slice:** W3-C.

---

## Recommended wave-3 slices (disjoint write scopes)

| Slice | Items | Write scopes (all other paths read-only) |
|---|---|---|
| **W3-A — Tool-option fidelity** | 1, 3, 6 | `src/editor/constants/tools.ts`, `src/editor/tools/gimp-transform.ts`, `src/editor/tools/healing.ts`, `src/editor/image-ops/transform.ts` |
| **W3-B — Options-bar & panel hygiene** | 5, 9, 10, 11 | `src/editor/components/toolbar/tool-options-bar.tsx`, `src/editor/components/panels/gimp-tool-options.tsx`, `src/editor/store.ts` |
| **W3-C — Dialogs, prompts & engine quick wins** | 2, 4, 7, 8, 12 | `src/editor/components/dialogs/**` (incl. new prompt dialog + registry), `src/editor/constants/menus.ts`, `src/editor/components/workspace/canvas-context-menu.tsx`, `src/editor/components/panels/{history-navigator-histogram,paths-panel,tool-presets-panel,layer-comps-panel,info-panel}.tsx`, `src/editor/components/shell/{editor-app,welcome-screen}.tsx`, `src/editor/tools/note.ts`, `src/editor/plugins/gimp-color-picker.ts`, `src/editor/engine/engine.ts`, `src/editor/engine/render.ts`, `src/editor/keyboard-shortcuts.ts`, `src/editor/components/workspace/canvas-workspace.tsx` |

Scope notes:
- `tools.ts` is touched only by W3-A (items 1/3/6 all change option defs or hints there). Sibling
  blend-mode/adjustment work also edits `tools.ts` — sequence W3-A after those land, or restrict W3-A to
  the transform/patch defs.
- W3-C's item 12 deliberately owns the 5 `_activeToolId` write sites; no other slice may edit them.
- Verify each slice with `npx tsc --noEmit` plus the repo's existing validate scripts if available
  (they were not run in this audit).

---

## Audited and found OK (do not re-audit)

- **All 85 `TOOL_DEFS` option keys are referenced somewhere in `src/editor`** — the only two never-referenced
  keys (`count.countActions`, `mixer-brush.brushActions`) are custom UI controls handled at
  `tool-options-bar.tsx:509,532`. Remaining per-tool gaps were value-level (items 1, 3, 6), not key-level.
- **Tool id consistency:** `TOOLS` registry ↔ `TOOL_DEFS` ↔ `ToolId` union all match in both directions
  (scripted diff: zero orphans); every tool is reachable because `sanitizeToolbarLayout`
  (`store.ts:823-841`) appends any tool missing from a persisted layout.
- **Dialog registry:** every `DialogType` resolves — adjustment/filter types map to generic dialogs
  (`dialog-registry.ts:62-79,124-126`) and `dialog-manager.tsx:30-42` renders a graceful fallback otherwise.
- **PHOTOCRAFT P0/P1 items already done:** slider release pattern implemented (`ReleasableSlider`, item 10
  is only a residual edge); missing tools (note, point tools, star, custom-shape, adjustment-brush) are all
  implemented and registered; selection Modify (border/smooth/expand/contract/feather) and Reselect exist
  (`menus.ts:604-616`, `engine.ts:5602,5626`); 90°/180° rotations exist (`menus.ts:79-81,444-448`);
  gamut warning + soft proofing exist (`engine/color-proof.ts:36,187,209`); history already uses
  per-layer CoW snapshots (`engine.ts:1339-1364`).
- **Toolbars are tooltip-covered** (`toolbar.tsx:232-233`, `fireworks-toolbox.tsx:138-139` include shortcut
  hints in the title); `workspace-toolbox.tsx` is a thin preset switch, not a gap.
- **Eyedropper/Color Sampler sample-size values are consistent:** both convert the Photoshop-style
  1/3/5/7/11 values to a radius via `(v-1)/2` (`crop.ts:429-430`, `color-sampler.ts:20-23`).
- **Rename prompts validate input** (`canvas-context-menu.tsx:104` guards empty/whitespace; numeric menu
  paths are NaN-guarded in `engine.ts:5631`, though silently — see item 2).

**done_when:** this file exists with >= 8 evidence-backed items, effort ratings, and 2-3 disjoint wave-3
slice groupings; no other file modified; no checks claimed that were not run.
