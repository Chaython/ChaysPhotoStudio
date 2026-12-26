// Headless validation of the PDB procedure registry in
// src/editor/plugins/gimp-procedural.ts (listProcedures, getProcedure). Pure
// lookups over the in-memory procedures map; the module imports canvas utils but
// they are side-effect free at load, so this runs headlessly.
import assert from 'node:assert/strict'
import { listProcedures, getProcedure, runProcedure } from '../src/editor/plugins/gimp-procedural'

// listProcedures returns the full registry sorted alphabetically by name.
{
  const procs = listProcedures()
  assert.ok(procs.length > 0, 'registry is non-empty')
  assert.ok(procs.every((p, i) => i === 0 || procs[i - 1].name.localeCompare(p.name) <= 0), 'sorted by name')
  assert.ok(procs.every(p => typeof p.name === 'string' && p.name.length > 0), 'every procedure has a name')
  assert.ok(procs.some(p => p.name === 'plug-in-gauss'), 'plug-in-gauss is present')

}

// getProcedure resolves a known procedure by name and returns undefined for unknown.
assert.strictEqual(getProcedure('gimp-brightness-contrast')?.name, 'gimp-brightness-contrast', 'known procedure resolves')
assert.strictEqual(getProcedure('nope'), undefined, 'unknown procedure is undefined')

// An unknown procedure reports a calling error naming the missing entry.
{
  const res = await runProcedure('nope', [])
  assert.strictEqual(res.status, 'calling_error', 'unknown procedure is a calling error')
  assert.match(res.error ?? '', /Procedure nope not found/, 'the error names the missing procedure')
}

console.log('gimp-procedural: listProcedures sorted registry, getProcedure lookup and runProcedure unknown-entry error verified.')