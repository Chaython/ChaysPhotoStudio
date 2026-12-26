// Headless validation of the GEGL operation registry in
// src/editor/plugins/gegl-ops.ts (getGeglOperations, getGeglOperation,
// createGeglGraphForFilter). Pure table lookups over GEGL_OPERATIONS.
import assert from 'node:assert/strict'
import { getGeglOperations, getGeglOperation, createGeglGraphForFilter } from '../src/editor/plugins/gegl-ops'

// getGeglOperations returns the full registry sorted alphabetically by title.
{
  const ops = getGeglOperations()
  assert.ok(ops.length > 0, 'registry is non-empty')
  assert.ok(ops.every((o, i) => i === 0 || ops[i - 1].title.localeCompare(o.title) <= 0), 'sorted by title')
  assert.ok(ops.every(o => typeof o.name === 'string' && o.name.startsWith('gegl:')), 'every op has a gegl: name')
}

// getGeglOperation resolves a known key and returns undefined for an unknown one.
assert.strictEqual(getGeglOperation('gegl:atop')?.title, 'Atop', 'gegl:atop resolves')
assert.strictEqual(getGeglOperation('gegl:box-blur')?.title, 'Box Blur', 'gegl:box-blur resolves')
assert.strictEqual(getGeglOperation('nope'), undefined, 'unknown key is undefined')

// createGeglGraphForFilter adds a node only for a known operation.
{
  const graph = createGeglGraphForFilter('gegl:box-blur', { radius: 5 }) as unknown as { nodes: Array<Record<string, unknown>> }

  assert.strictEqual(graph.nodes.length, 1, 'known filter adds one node')
  assert.strictEqual(graph.nodes[0].operation, 'gegl:box-blur', 'node carries the operation')
  assert.deepStrictEqual(graph.nodes[0].properties, { radius: 5 }, 'node carries the params')
}
{
  const graph = createGeglGraphForFilter('nope', {}) as unknown as { nodes: unknown[] }

  assert.strictEqual(graph.nodes.length, 0, 'unknown filter adds no node')
}

console.log('gegl-ops: getGeglOperations sorted registry, getGeglOperation key resolution, and createGeglGraphForFilter node creation verified.')