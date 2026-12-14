# Symmetry Source Audit

## Task
P0-2 parity audit: symmetry-source validity (photocraft PR #17561 / issue #17384 pattern).

## Question
Is any symmetry source in ChaysPhotoStudio a DELETABLE object (saved path, shape layer, guide), or is symmetry purely axis/point-based (mirror-x/mirror-y/point/mandala around document axes)?

## Audit Findings

### Files Audited
- src/editor/tools/brush.ts — brush symmetry implementation
- src/editor/tools/shared.ts — shared symmetry functions (symmetricPointsInto, symmetryConfig, drawSymmetryOverlay)
- src/editor/constants/tools.ts — tool definition defaults and control definitions

### Symmetry Implementation Overview

**Symmetry modes** (from tools.ts line 27-33, brush.ts line 4):
- off — symmetry disabled
- mirror-x — horizontal mirror about document center
- mirror-y — vertical mirror about document center  
- point — 4-way point symmetry about document center
- mandala — rotational symmetry about document center (N sectors, with vertical mirrors)

**SymmetryConfig interface** (shared.ts line 477-487):
```typescript
export interface SymmetryConfig {
  mode: string          // 'off' | 'mirror-x' | 'mirror-y' | 'point' | 'mandala'
  count: number         // mandala sector count (3..16)
  w: number             // document width in px
  h: number             // document height in px
}
```

**Core function** (shared.ts line 508-534): symmetricPointsInto(x, y, cfg, out) — expands each dab at position (x,y) into N symmetric positions:
- mirror-x: [original, (w-x, y)]
- mirror-y: [original, (x, h-y)]
- point: [original, (w-x,y), (x,h-y), (w-x,h-y)]
- mandala: original + N-1 rotations around doc center (cx=w/2, cy=h/2), plus vertical mirror of each → 2N dabs total

**Overlay** (shared.ts line 548-580): drawSymmetryOverlay — draws center axes (mirror modes) or sector radii (mandala), all relative to document center (cx=w/2, cy=h/2).

### Source-Tracking Analysis

**NO symmetry source tracking exists.** The symmetry system is entirely document-relative:

1. **No "source path" or "source object" field** in SymmetryConfig, SymmetryConfig is only {mode, count, w, h}
2. **No state** anywhere in brush.ts, shared.ts, or tools.ts ties symmetry to a particular path, shape layer, or guide
3. **All tools** (brush, pencil, eraser) default to symmetry: 'off' in their tool definitions (tools.ts lines 306-307)
4. symmetricPointsInto uses only w and h from the config — document dimensions — to compute mirroring. The input (x, y) is the cursor position, not a "source path"
5. drawSymmetryOverlay draws axes at cx = w/2, cy = h/2 — always the document center, never path-dependent

### Deletability Assessment

**Can deleting paths/shapes/guides leave a stale symmetry source?**

**NO.** Because symmetry has no dependency on any deletable object:

- **Path deletion**: No paths are referenced in symmetry computation. The symmetry functions only need document w and h.
- **Shape layer deletion**: Shape layers are not part of the symmetry config or computation.
- **Guide deletion**: The only "guides" referenced are the symmetry overlay axes drawn at the document center, which are UI overlays, not user-deletable guide objects that symmetry could be bound to.

**Verdict: NO-GUARD-NEEDED**

Symmetry in ChaysPhotoStudio is purely axis/point-based around document axes. There is no "symmetry source" tied to any deletable object (saved path, shape layer, or guide). Deleting paths, shapes, or guides cannot leave a stale symmetry source because the symmetry state is completely independent of any document content — it is configured per-tool via opts.symmetry and computed solely from document dimensions.

## Comparison with Photocraft Bug (issue #17384)

The photocraft bug involved symmetry bound to a **saved path** that remained active after the path was deleted, because nothing invalidated the symmetry on source deletion. The fix invalidated symmetry on source delete and restored it on undo.

**ChaysPhotoStudio does not have this class of bug** because symmetry is never bound to a deletable source. The symmetry mode is a per-tool option ('off' | 'mirror-x' | 'mirror-y' | 'point' | 'mandala') with no source reference, so there is nothing to invalidate on deletion and nothing to restore on undo.
```
