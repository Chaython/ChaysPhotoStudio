// Pure mask pixel-content undo pairing (parity line 216 — "Mask pixel-content
// undo remains"). Pairs a mask pixel edit with its snapshot using the
// mask-snapshot primitives: snapshot before the edit, restore on undo, and
// reuse the entry when nothing changed so no useless undo records pile up.
// Pure data; no canvas.
import { snapshotMaskPixels, restoreMaskPixels, maskPixelsEqual } from './mask-snapshot'

export interface MaskPixelUndoEntry {
  layerId: string
  snapshot: Uint8Array
}

/** Record the pre-edit snapshot for a mask pixel edit. Returns the existing
 *  entry unchanged when the current alpha equals its snapshot (nothing
 *  changed); otherwise returns an entry carrying a fresh snapshot. */
export function beginMaskPixelEdit(
  entry: MaskPixelUndoEntry | null,
  alpha: Uint8ClampedArray,
): MaskPixelUndoEntry {
  if (entry && maskPixelsEqual(alpha, entry.snapshot)) return entry
  return { layerId: entry?.layerId ?? '', snapshot: snapshotMaskPixels(alpha) }
}

/** Restore the snapshot into the live alpha buffer; returns the number of
 *  pixels written (RangeError on length mismatch, as restoreMaskPixels). */
export function undoMaskPixelEdit(entry: MaskPixelUndoEntry, alpha: Uint8ClampedArray): number {
  return restoreMaskPixels(entry.snapshot, alpha)
}
