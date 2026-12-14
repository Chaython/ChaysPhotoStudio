# History Model Audit — ChaysPhotoStudio vs Photocraft reference

**Task:** P3-10 parity history-model audit vs docs/PHOTOCRAFT-INSPIRATION.md §4.5/5 item 10 (reference model: crates/ops/src/lib.rs).
**Scope:** audit only — no fixes implemented. Write target: this file only (docs/HISTORY-AUDIT.md).
**Evidence base:** local source read at base_ref: 99ef7aa; reference facts from docs/PHOTOCRAFT-INSPIRATION.md

> **UPDATE 2026-12-14:** Gap A (per-state canvas view restore) was IMPLEMENTED in commit `fdc0910`: `HistoryState.view` is now captured in `captureState` and restored in `restoreState` (legacy-safe — older states keep the current view). Statements below about the view not being captured/restored describe the pre-fix state. §2.2 "History" and §4.5.

## 1. Local history model — what is stored per state

Local history lives in the engine facade (src/editor/engine/engine.ts) plus the document's history field; the store (src/editor/store.ts) mirrors historyIndex and historyLabels for the UI.

### 1.1 Per-state contents — full snapshot, not deltas

Every undoable operation calls pushHistory(label, doc) (engine.ts:1363), which calls captureState(doc, label, previous) (engine.ts:1459). captureState builds one HistoryState per transaction — a whole-document snapshot (full layers + document metadata), not a delta/inverse.

HistoryState (src/editor/types.ts:560-600) stores:

| Field | Meaning |
|---|---|
| label, time | step label + timestamp |
| layers: Layer[] | every layer, deep-cloned via cloneHistoryLayer (engine.ts:1393) |
| activeLayerId, selectedLayerIds | layer targets (multi-layer selection) |
| selection | selection state (mask cloned with COW, engine.ts:1433) |
| width, height, resolutionPpi | document geometry |
| channelView, channelTarget, channelEditingTarget | channel-editing target |
| savedChannels, savedPaths, guides, colorSamplers, measurements, frames, artboards, countMarkers, webRegions, pdfHandledAnnotations, pdfSourceOwnership | document aux state |
| activeArtboardId, showArtboardOutlines, linkedDesignStyles | artboard/style view state |

Notably absent from HistoryState: doc.view (zoom/pan/rotation). Canvas view is not captured per state.

### 1.2 Copy-on-write sharing (memory cost of snapshots)

cloneHistoryLayer (engine.ts:1393-1431) shares pixel buffers between consecutive states when a layer is unchanged:

- It compares the layer's _v (pixel version), kind, canvas dims against the previous state's same-id layer (previousLayers.get(layer.id)).
- If equal (samePixels), it reuses previous.canvas / previous.source / previous.hdrPixels / previous.mask by reference — no copy.
- Otherwise it clones: cloneCanvas(canvas), new Float32Array(hdrPixels), structuredClone(...) for vector/text/adjustment/fx/etc.

The same COW-by-version idea applies to cloneHistorySelection and cloneHistoryChannels (mask shared when _v matches, engine.ts:1433-1457).

So snapshots are full per-state snapshots with layer-granularity COW sharing. Unchanged layers cost a pointer copy; changed layers cost a full canvas/mask/hdr clone. Memory is bounded by the byte budget (see §1.3), but the unit of sharing is a whole layer, not a tile.

### 1.3 Budget and eviction

Two limits (engine.ts:78-85):

- MAX_HISTORY = 50 — hard count cap.
- MAX_HISTORY_BYTES = 256 * 1024 * 1024 (256 MiB) — soft byte budget.

estimatedStateBytes (engine.ts:1345-1355) sums, per layer, canvas.w*h*4 + source.w*h*4 + mask.w*h*4 (RGBA8-equivalent) plus hdrPixels.byteLength. It is dimensional only — no pixel readback, so pushing stays cheap. estimatedHistoryBytes sums over all states (engine.ts:1357-1361).

pushHistory (engine.ts:1363-1388) eviction loop: after pushing, while states.length > 1 && (states.length > MAX_HISTORY || estimatedHistoryBytes(states) > MAX_HISTORY_BYTES), it shift()s the oldest state and decrements historyBrushSourceIndex. A single state larger than the budget is retained rather than dropping the newest state. After eviction, h.index = states.length - 1, doc.dirty = true, and layer comps are cleared unless the label starts with Layer Comp:. (Note: the decrement line in source reads historyBrushSourceIndex--.)

The doc.history field is { states: HistoryState[], index: number } (types.ts:1049), initialized to { states: [], index: -1 } on new/open/duplicate document (engine.ts:1060, 1138, 1318; io.ts:397, 443, 1379).

### 1.4 Undo / redo restore

- undo() (engine.ts:1577): index--, then restoreState(doc, states[index]), then emit().
- redo() (engine.ts:1585): index++, then restoreState, then emit().
- jumpHistory(i) (engine.ts:1594): direct index, restoreState, emit().

restoreState (engine.ts:1497-1575) restores into separate live buffers (clones layers so snapshot canvases are never exposed to in-place tool editing):

- layers -> live cloned layer list; activeLayerId; selectedLayerIds filtered to still-existing layers (layer targets yes)
- selection, width/height/resolutionPpi, channel view/target/editing target
- saved channels/paths/guides/colorSamplers/measurements/frames/artboards/countMarkers/webRegions/pdf annotations/ownership
- activeArtboardId only if that board still exists; showArtboardOutlines; linkedDesignStyles
- clears _stroke*/preview* state, bumps doc._epoch, invalidateFlat(doc)

Not restored: doc.view (zoom/pan/rotation) — there is no view field in HistoryState, so undo/redo does not return the canvas to the captured zoom/pan. The store mirrors historyIndex (store.ts:1078, init -1 at store.ts:1245) and historyLabels (store.ts:1079, init [] at store.ts:1246) from doc.history.states.map(h => h.label) (store.ts:1981-1982) for the History panel.

## 2. Gap table vs Photocraft reference model

Reference: Photocraft crates/ops/src/lib.rs — whole-document snapshot per transaction, Arc-shared copy-on-write tiles (document clone O(layers + tiles) pointer copies), bounded by max_states + approximate byte budget, per-state layer targets (HistoryState.layers, LayerTarget) restored on undo/redo (#1356).

| # | Reference model | Local ChaysPhotoStudio | Gap? | Assessment |
|---|---|---|---|---|
| 1 | Whole-document snapshot per transaction (one state per step) | Yes — captureState per pushHistory call snapshots whole doc | None | Matches reference intent |
| 2 | COW sharing / memory cost: Arc-shared COW tiles, clone is O(layers + tiles) pointer copies | Layer-granularity COW via _v/_mv; shares whole layer canvas/source/mask/hdrPixels refs between unchanged consecutive states; selection/channel mask COW | Partial — sharing at layer granularity, not tile granularity; memory cost per changed state is higher (whole layer vs tile), but bounded by byte budget | Acceptable for a web app; byte budget caps worst case |
| 3 | Per-state layer targets restored on undo/redo | activeLayerId + selectedLayerIds restored (layer targets yes) | Partial — canvas view (zoom/pan/rotation) is not captured/restored per state, so undo/redo does not return to the same view | Low-effort gap worth closing |
| 4 | Bounded budget (max_states + byte budget) | Yes — MAX_HISTORY = 50 + MAX_HISTORY_BYTES = 256 MiB, oldest-first eviction | None — done | Meets reference |

**Bottom line on the done item:** bounded budget (gap #4) is fully implemented and matches the reference; no work needed there.

## 3. Recommendations (audit only — do not implement)

Effort: S = small (<1 day), M = medium (few days), L = large.

### 3.1 Fine as-is for a web app (no action)

| Item | Why | File pointers |
|---|---|---|
| Per-transaction full snapshots | Matches reference; simple, correct, easy to reason about | engine.ts:1459 captureState, engine.ts:1363 pushHistory |
| Bounded budget (50 states + 256 MiB) | Implemented; oldest-first eviction; oversize single state retained | engine.ts:78-85, engine.ts:1345-1388 |
| Per-state layer-target restore | activeLayerId/selectedLayerIds restored on undo/redo | engine.ts:1497-1505 restoreState |

### 3.2 Worth closing

| # | Gap | Recommendation | Effort | File pointers |
|---|---|---|---|---|
| A | (RESOLVED in fdc0910, 2026-12-14) Canvas view (zoom/pan/rotation) not restored per state | Add view to HistoryState, capture it in captureState, restore it in restoreState so undo/redo returns to the same canvas view | S | types.ts:560 HistoryState (add view), engine.ts:1459 captureState, engine.ts:1497 restoreState, engine.ts:1577/1585 undo/redo |
| B | COW granularity is whole layer, not tile | Consider tile-level COW (e.g. 256² sparse tiles like Photocraft) to reduce memory cost per changed state on large multi-layer docs. Lower priority because the 256 MiB byte budget already bounds worst-case memory. | L | engine.ts:1393 cloneHistoryLayer, types.ts Layer type (_v/_mv at types.ts:506,508) |

### 3.3 Not flagged

Nothing in the local design is actively harmful. The history model is sound; the only concrete, low-effort parity gap is per-state view restore (A).

## 4. Evidence index

| # | Artifact | Lines |
|---|---|---|
| 1 | Reference model description | docs/PHOTOCRAFT-INSPIRATION.md §2.2 History, §4.5, §5 item 10 |
| 2 | MAX_HISTORY / MAX_HISTORY_BYTES | src/editor/engine/engine.ts:78-85 |
| 3 | estimatedStateBytes / estimatedHistoryBytes | src/editor/engine/engine.ts:1345-1361 |
| 4 | pushHistory + eviction loop | src/editor/engine/engine.ts:1363-1388 |
| 5 | cloneHistoryLayer (layer COW via _v/_mv) | src/editor/engine/engine.ts:1393-1431 |
| 6 | cloneHistorySelection / cloneHistoryChannels (mask COW) | src/editor/engine/engine.ts:1433-1457 |
| 7 | captureState (whole-doc snapshot) | src/editor/engine/engine.ts:1459-1495 |
| 8 | restoreState (layer targets restored; view not) | src/editor/engine/engine.ts:1497-1575 |
| 9 | undo() / redo() / jumpHistory() | src/editor/engine/engine.ts:1577-1603 |
| 10 | HistoryState interface | src/editor/types.ts:560-600 |
| 11 | doc.history field + init | src/editor/types.ts:1049; engine.ts:1060,1138,1318; io.ts:397,443,1379 |
| 12 | Store mirrors historyIndex/historyLabels | src/editor/store.ts:1078-1079 (decl), :1245-1246 (init), :1981-1982 (mirror) |

