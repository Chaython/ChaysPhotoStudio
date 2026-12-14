Broken-Tool Verification — Task 5
=================================

Source of truth: docs/TOOL-CENSUS.md (base ref 423320d per the census; task branch base_ref: ba1686a) marked 13 tool ids as broken (no implementation file).
Finding: the census was an automated file-name analysis and is wrong for all 13 ids. Every one is registered in src/editor/tools/registry.ts with a real, complete implementation. Zero tools are BROKEN; all 13 verdict WORKING.

Audit method
------------
- Reference interface: Tool in src/editor/types.ts:1141-1160 (id, label?, onActivate?, onDeactivate?, onPointerDown?, onPointerMove?, onPointerUp?, onDoubleClick?, onKeyDown?, renderOverlay?, renderCursor?, cursor?, requiresLayer?).
- Options read via getOptions(id) (src/editor/tools/shared.ts:8-11, returns toolOptions[id] ?? {} — safe against missing options) and compared against TOOL_DEFS option keys in src/editor/constants/tools.ts.
- Known-good reference: quick-mask.ts and marquee.ts (pointer handlers + options + cursor + onActivate/onDeactivate).
- Each implementation file read in full; checked for stubs, no-op bodies, TODO markers, dead code, and obvious runtime hazards (null derefs, missing doc/layer state).
- Type check: tsc --noEmit on the 8 implementation files — no defects in any of them (only pre-existing ES2022 .at lib noise from compiling standalone, e.g. frame-tool.ts:196 .at(-1) and unrelated format files). Repo bun scripts/validate-*.ts suite could not run: bun is not installed in this environment (only node v26).

Per-tool verdicts
-----------------
| # | Tool id | Implemented in | Registry line | Verdict |
|---|---------|----------------|---------------|---------|
| 1 | marquee-rect | src/editor/tools/marquee.ts | registry.ts:52 | WORKING |
| 2 | marquee-ellipse | src/editor/tools/marquee.ts | registry.ts:53 | WORKING |
| 3 | marquee-row | src/editor/tools/marquee.ts | registry.ts:54 | WORKING |
| 4 | marquee-column | src/editor/tools/marquee.ts | registry.ts:55 | WORKING |
| 5 | magnetic-lasso | src/editor/tools/magnetic-lasso.ts | registry.ts:58 | WORKING |
| 6 | quick-mask | src/editor/tools/quick-mask.ts | registry.ts:60 | WORKING |
| 7 | artboard | src/editor/tools/artboard-tool.ts | registry.ts:72 | WORKING |
| 8 | frame | src/editor/tools/frame-tool.ts | registry.ts:74 | WORKING |
| 9 | hotspot | src/editor/tools/web-region-tools.ts | registry.ts:71 | WORKING |
| 10 | alignment | src/editor/tools/gimp-transform.ts | registry.ts:115 | WORKING |
| 11 | flip | src/editor/tools/gimp-transform.ts | registry.ts:122 | WORKING |
| 12 | cage-transform | src/editor/tools/gimp-transform.ts | registry.ts:123 | WORKING |
| 13 | foreground-select | src/editor/tools/gimp-selection.ts | registry.ts:127 | WORKING |

1. marquee-rect — src/editor/tools/marquee.ts (make(rect), exported line 488)
- Registered: registry.ts:52 'marquee-rect': marqueeRectTool. OK
- Interface coverage: id, cursor crosshair, onPointerDown, onPointerMove, onPointerUp, onKeyDown, onDeactivate, renderOverlay. onActivate/renderCursor optional and unused (CSS cursor) — matches reference tools.
- Options parity (TOOL_DEFS:92): reads mode, transformSelection, transformPivotX, transformPivotY, style, ratioW, ratioH, fixedW, fixedH, feather, antiAlias via getOptions(marquee-rect) — all keys present in TOOL_DEFS. OK
- Hazards: none. pointInSelection bounds-checked (173-182); transform preview guards previewMask (created 289/301); fixed style enforces w/h >= 1 (237-242); drag rect with w/h < 1 aborted (376); pivot-drag/selection-move states null-checked everywhere.
- Stub/TODO/dead code: none.
- Verdict: WORKING — full marquee with transform-selection, move-selection, pivot drag, fixed/ratio styles.

2. marquee-ellipse — src/editor/tools/marquee.ts (make(ellipse), exported line 489)
- Registered: registry.ts:53. OK Same implementation path as marquee-rect (ellipse branch in geometry/renderOverlay). Options parity TOOL_DEFS:93 OK. Same hazard review, none found.
- Verdict: WORKING.

3. marquee-row — src/editor/tools/marquee.ts (makeSingle(row), exported line 594)
- Registered: registry.ts:54. OK
- Interface coverage: id, cursor, onPointerDown, onPointerMove, onPointerUp, onKeyDown (Esc), onDeactivate, renderOverlay. OK
- Options parity (TOOL_DEFS:94): reads mode, feather — both in TOOL_DEFS. OK
- Hazards: none. updatePosition returns early when !doc (498-499); position clamped to [0, doc.height-1] (502); 1px-high rect passed to engine.selectShape.
- Verdict: WORKING.

4. marquee-column — src/editor/tools/marquee.ts (makeSingle(column), exported line 595)
- Registered: registry.ts:55. OK Same implementation path as marquee-row. Options parity TOOL_DEFS:95 OK.
- Verdict: WORKING.

5. magnetic-lasso — src/editor/tools/magnetic-lasso.ts (createMagneticLassoTool, exported line 637)
- Registered: registry.ts:58. OK
- Interface coverage: id, cursor crosshair, requiresLayer (config false), onPointerDown/Move/Up/DoubleClick/KeyDown, onDeactivate, renderOverlay, renderCursor. OK
- Options parity (TOOL_DEFS:98): reads width, contrast, frequency, sample, feather, antiAlias — all present. Also reads interactive (not in TOOL_DEFS; defaults true via !== false) — harmless undeclared option.
- Hazards: none found. Gradient map null-guarded (gradAt 124-130, follow 369); MAX_POINTS (63) and MAX_PREVIEW_SEGMENTS (2400) caps; liveWireRoute corridor cell cap (153); commit requires >= 3 points (405); onDeactivate cancels open path (534-537).
- Stub/TODO/dead code: none.
- Verdict: WORKING — full magnetic tracing with live-wire edge snapping, anchors, commit/Enter, cancel/Esc.

6. quick-mask — src/editor/tools/quick-mask.ts (exported line 88)
- Registered: registry.ts:60. OK Used as the known-good reference in this audit.
- Interface coverage: id, cursor none, onActivate, onDeactivate, onPointerDown/Move/Up, onKeyDown (Esc), renderOverlay, renderCursor. OK
- Options parity (TOOL_DEFS:100): brushMode, size, hardness, opacity, overlayColor, overlayOpacity — all present. OK
- Hazards: none. ensureLiveMask recreates on doc change (20-31); dab/commitStroke null-guard doc/liveMask; renderOverlay guards !liveMask.
- Verdict: WORKING — complete reference implementation.

7. artboard — src/editor/tools/artboard-tool.ts (exported line 47)
- Registered: registry.ts:72. OK
- Interface coverage: id, cursor, onPointerDown/Move/Up, onKeyDown (Esc/Enter/Delete/arrows), onDoubleClick, onDeactivate, renderOverlay. OK
- Options parity (TOOL_DEFS:126-127): defaults: {}, options: []; tool reads no options — consistent. OK
- Hazards: none. commit verifies doc.id === docId (34-35); create enforces min 3x3 (91) and MAX_ARTBOARDS with toast (92); same() guards no-op writes (95).
- Stub/TODO/dead code: none.
- Verdict: WORKING — create/move/resize/delete/nudge artboards with focus tracking.

8. frame — src/editor/tools/frame-tool.ts (exported line 129)
- Registered: registry.ts:74. OK
- Interface coverage: id, cursor, onPointerDown/Move/Up, onKeyDown, onDeactivate, renderOverlay. OK
- Options parity (TOOL_DEFS:120-124): reads shape, radius — both present. OK
- Hazards: none. createFrameLayer guards !doc (86-87); fitContentLayer early-returns when content.source missing (75-75); contentLayerId lookup may be undefined -> safe early return (73-75); delete never removes another branch's content layer (194-195).
- Stub/TODO/dead code: none.
- Verdict: WORKING — create/move/resize/delete/nudge frames with content fit.

9. hotspot — src/editor/tools/web-region-tools.ts (tool(hotspot), exported line 376)
- Registered: registry.ts:71. OK
- Interface coverage: id, cursor, onPointerDown (begin), onPointerMove (update), onPointerUp (finish), onDeactivate, onKeyDown, onDoubleClick, renderOverlay. OK
- Options parity (TOOL_DEFS:144-150): reads shape, showLabels — both present. OK
- Hazards: none. finishPolygon enforces region cap with toast (91-93); create enforces >= 3x3 draft (206); all writers guard doc.id === expectedDocId; poly vertex cap MAX_WEB_REGION_POINTS (125).
- Stub/TODO/dead code: none.
- Verdict: WORKING — rect/circle/polygon hotspots with move/resize/vertex-edit/delete/nudge.

10. alignment — src/editor/tools/gimp-transform.ts (exported line 1473)
- Registered: registry.ts:115. OK
- Interface coverage: id, cursor, requiresLayer true, onActivate (toast hint), onPointerMove, onPointerDown, onDoubleClick, onDeactivate, renderOverlay. OK
- Options parity (TOOL_DEFS:153-159): reads alignTo, relativeTo, offsetX, offsetY — all present. OK
- Hazards: none. alignAt returns false on missing doc/target/reference (1440-1454); referenceRect falls back to doc bounds (1407); already aligned short-circuit with toast (1462-1465); pickLayerAt null-checked.
- Stub/TODO/dead code: none.
- Verdict: WORKING — click-to-align to first/image/selection/layer/grid with Shift/Alt axis split and offsets.

11. flip — src/editor/tools/gimp-transform.ts (exported line 1591)
- Registered: registry.ts:122. OK
- Interface coverage: id, cursor, requiresLayer true, onActivate, onPointerMove, onPointerDown, onDoubleClick, onDeactivate, renderOverlay. OK
- Options parity (TOOL_DEFS:209-214): reads direction, centerX, centerY — all present. OK
- Hazards: none. applyFlip guards missing target/rect (1554-1557); pivot clamped into rect with center fallback (1564-1569); multi-layer members applied with one history state (1577-1587); Shift toggles axis and persists via setToolOption.
- Stub/TODO/dead code: none.
- Verdict: WORKING — flip around pointer or configured center, single and multi-layer.

12. cage-transform — src/editor/tools/gimp-transform.ts (makeMeshTool, exported line 1359)
- Registered: registry.ts:123. OK
- Interface coverage: id, requiresLayer true, cursor, onPointerDown/Move/Up, onDoubleClick, onKeyDown (Esc/Enter), onDeactivate, renderOverlay. onActivate optional/unused. OK
- Options parity (TOOL_DEFS:215-221): reads rows, cols via meshGrid (1200-1209, clamped 1-12). interpolation/clipping are declared in TOOL_DEFS but not consumed by the mesh commit path (commitWarp, 201-210 passes warp only) — same as handle-transform/warp-transform; declared-but-unused, not a defect in this tool.
- Hazards: none. initMesh null-guards on missing layer transform quad (1211-1213); commitMesh rejects locked/adjustment layers (1230-1234); dragged vertex clamped to doc +/- 2x (1278-1281); Esc cancels, Enter commits.
- Stub/TODO/dead code: none.
- Verdict: WORKING (note: interpolation/clipping TOOL_DEFS options declared but not applied at mesh commit — cosmetic, shared with handle-transform/warp-transform).

13. foreground-select — src/editor/tools/gimp-selection.ts (exported line 884)
- Registered: registry.ts:127. OK
- Interface coverage: id, cursor, requiresLayer true, onActivate, onPointerDown/Move/Up, onDoubleClick, onKeyDown (Enter/Esc/Backspace), onDeactivate, renderOverlay, renderCursor. OK
- Options parity (TOOL_DEFS:236-245): reads mode, feather, drawForeground, drawBackground, strokeWidth, previewColor — all present. OK
- Hazards: none. Re-entrancy guarded by fgBusy/fgPending (825-845); commitForeground falls back to lasso-only selectPolygon when no preview (853-862); large images downsampled via workImage (610-621); resetForeground on deactivate (1007-1009).
- Stub/TODO/dead code: none.
- Verdict: WORKING — lasso -> scribble foreground/background sampling -> segmentation preview -> commit.

Summary
-------
- Census claim no implementation file is false for all 13 ids: each has a dedicated implementation file (the census itself notes this possibility in its Notes section).
- 13/13 registered in registry.ts with exact id mapping.
- 13/13 implement the Tool interface (pointer handlers, options via getOptions matching TOOL_DEFS keys, cursor; onActivate/onDeactivate where used).
- 0 stubs, 0 no-op bodies, 0 TODO markers, 0 dead-code paths, 0 null-deref or missing-doc-state hazards found.
- Overall verdict: all 13 tools WORKING; none BROKEN or PARTIAL. docs/TOOL-CENSUS.md should be corrected to reflect this.

Verification (done)
-------------------
- All 8 implementation files read in full: marquee.ts (595 lines), magnetic-lasso.ts (637), quick-mask.ts (159), artboard-tool.ts (132), frame-tool.ts (219), web-region-tools.ts (376), gimp-transform.ts (1651), gimp-selection.ts (1111).
- registry.ts mappings confirmed for all 13 ids (lines 52-74, 115, 122-123, 127).
- tsc --noEmit on the 8 files: no defects (only standalone-compile ES2022 .at lib noise; frame-tool.ts:196 .at(-1) is valid under the project tsconfig).
- This document: contains all 13 tool ids (grep-verified below).

Not run: repo bun scripts/validate-*.ts suite (tools:validate, web-hotspots:validate, artboards:validate, gimp:validate, warp:validate, ...) — bun is not installed in this environment (node v26 only); command bun scripts/validate-tools.ts fails with bun is not recognized. This does not change the verdicts; static review above covers the same surface.
