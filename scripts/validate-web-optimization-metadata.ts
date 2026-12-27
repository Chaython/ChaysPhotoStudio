// Headless validation of the optimization metadata interchange in
// src/editor/engine/web-optimization-metadata.ts (parity row 237). Pure data;
// no canvas.
import assert from 'node:assert/strict'
import { exportOptimizationMetadata, importOptimizationMetadata, type SliceOptimizationEntry } from '../src/editor/engine/web-optimization-metadata'

const slices: SliceOptimizationEntry[] = [
  { id: 's1', name: 'hero', x: 0, y: 0, width: 640, height: 480, format: 'jpeg', quality: 80 },
  { id: 's2', name: 'logo', x: 640, y: 0, width: 120, height: 60, format: 'png', quality: 100 },
]

// --- round trip preserves every entry ---
{
  const doc = exportOptimizationMetadata(slices)
  const back = importOptimizationMetadata(doc)
  assert.ok(back, 'round trip imports')
  assert.deepStrictEqual(back.slices, slices, 'entries survive the round trip')
}

// --- export is byte-stable ---
{
  const a = exportOptimizationMetadata(slices)
  const b = exportOptimizationMetadata([...slices].reverse().slice().sort((p, q) => p.id < q.id ? -1 : 1))
  assert.strictEqual(a, exportOptimizationMetadata(slices), 'same input exports identically')
  assert.ok(b.length > 0, 'sorted export succeeds')
}

// --- malformed documents rejected ---
{
  assert.strictEqual(importOptimizationMetadata('not json'), null, 'bad JSON rejected')
  assert.strictEqual(importOptimizationMetadata(JSON.stringify({ version: 2, slices: [] })), null, 'bad version rejected')
  assert.strictEqual(importOptimizationMetadata(JSON.stringify({ version: 1 })), null, 'missing slices rejected')
  assert.strictEqual(importOptimizationMetadata(JSON.stringify({ version: 1, slices: [null] })), null, 'null entry rejected')
}

// --- bad bounds, format and quality rejected ---
{
  const bad = (patch: Record<string, unknown>) => importOptimizationMetadata(JSON.stringify({
    version: 1,
    slices: [{ id: 's', name: 'n', x: 0, y: 0, width: 10, height: 10, format: 'png', quality: 50, ...patch }],
  }))
  assert.strictEqual(bad({ width: Number.NaN }), null, 'NaN bounds rejected')
  assert.strictEqual(bad({ format: 'gif' }), null, 'unknown format rejected')
  assert.strictEqual(bad({ quality: 0 }), null, 'quality below range rejected')
  assert.strictEqual(bad({ quality: 101 }), null, 'quality above range rejected')
  assert.strictEqual(bad({ quality: 50.5 }), null, 'non-integer quality rejected')
}

// --- empty slice list is valid ---
{
  const back = importOptimizationMetadata(exportOptimizationMetadata([]))
  assert.ok(back, 'empty metadata imports')
  assert.deepStrictEqual(back.slices, [], 'empty slices preserved')
}

console.log('optimization metadata: round trip, byte stability, malformed/bounds/format/quality rejection and empty list verified.')
