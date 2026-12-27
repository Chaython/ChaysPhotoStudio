// Headless validation of selectLayerInOrder in src/editor/layer-selection.ts —
// the layer-panel click behavior (plain / Shift range / Ctrl-Cmd toggle) behind
// the layers inspector stack. Pure ordering logic, no DOM; fixtures cover every
// branch including the Shift anchor-miss fallback and the Ctrl single-toggle edge.
import assert from 'node:assert/strict'
import { selectLayerInOrder } from '../src/editor/layer-selection'

// --- plain click selects only the clicked layer ---
{
  const r = selectLayerInOrder({ activeLayerId: 'a' }, 'c', ['a', 'b', 'c', 'd'])
  assert.strictEqual(r.activeLayerId, 'c', 'plain click activates clicked layer')
  assert.deepStrictEqual(r.selectedLayerIds, ['c'], 'plain click clears other selections')
}

// --- Shift selects the range between anchor and target in display order ---
{
  const r = selectLayerInOrder({ activeLayerId: 'b' }, 'd', ['a', 'b', 'c', 'd'], { shiftKey: true })
  assert.deepStrictEqual(r.selectedLayerIds, ['b', 'c', 'd'], 'Shift selects the forward range')
  assert.strictEqual(r.activeLayerId, 'd', 'Shift range activates the target')
}

// --- Shift range is direction-independent (anchor after target) ---
{
  const r = selectLayerInOrder({ activeLayerId: 'd' }, 'b', ['a', 'b', 'c', 'd'], { shiftKey: true })
  assert.deepStrictEqual(r.selectedLayerIds, ['b', 'c', 'd'], 'backward Shift range keeps display order')
}

// --- Shift with an anchor missing from the order falls back to a single click ---
{
  const r = selectLayerInOrder({ activeLayerId: 'zz' }, 'c', ['a', 'b', 'c'], { shiftKey: true })
  assert.deepStrictEqual(r.selectedLayerIds, ['c'], 'Shift with unknown anchor selects only the target')
}

// --- Ctrl/Cmd toggles: add an unselected layer ---
{
  const r = selectLayerInOrder({ selectedLayerIds: ['a'] }, 'c', ['a', 'b', 'c'], { ctrlKey: true })
  assert.deepStrictEqual(r.selectedLayerIds, ['a', 'c'], 'Ctrl adds to the selection')
  assert.strictEqual(r.activeLayerId, 'c', 'Ctrl activates the newly added layer')
}

// --- Ctrl/Cmd toggles: remove a selected layer when more than one remains ---
{
  const r = selectLayerInOrder({ selectedLayerIds: ['a', 'b'] }, 'a', ['a', 'b', 'c'], { ctrlKey: true })
  assert.deepStrictEqual(r.selectedLayerIds, ['b'], 'Ctrl removes a selected layer when others remain')
  assert.strictEqual(r.activeLayerId, 'b', 'Ctrl activation falls to the last remaining layer')
}

// --- Ctrl/Cmd on the only selected layer keeps it (no empty selection) ---
{
  const r = selectLayerInOrder({ selectedLayerIds: ['a'] }, 'a', ['a', 'b'], { ctrlKey: true })
  assert.deepStrictEqual(r.selectedLayerIds, ['a'], 'Ctrl on the sole selection is a no-op toggle')
  assert.strictEqual(r.activeLayerId, 'a', 'sole selection stays active')
}

// --- metaKey toggles like ctrlKey ---
{
  const r = selectLayerInOrder({ selectedLayerIds: ['a'] }, 'b', ['a', 'b'], { metaKey: true })
  assert.deepStrictEqual(r.selectedLayerIds, ['a', 'b'], 'metaKey toggles like ctrlKey')
}

// --- state falls back to activeLayerId when selectedLayerIds is undefined ---
{
  const r = selectLayerInOrder({ activeLayerId: 'b' }, 'b', ['a', 'b', 'c'], { shiftKey: true })
  assert.deepStrictEqual(r.selectedLayerIds, ['b'], 'activeLayerId seeds the selection when the list is undefined')
}

// --- display order is deduplicated ---
{
  const r = selectLayerInOrder({ activeLayerId: 'a' }, 'c', ['a', 'a', 'b', 'c'], { shiftKey: true })
  assert.deepStrictEqual(r.selectedLayerIds, ['a', 'b', 'c'], 'duplicate order entries collapse to one range')
}

console.log('layer selection: plain/Shift range/Ctrl toggle, anchor fallback, metaKey and dedup verified.')
