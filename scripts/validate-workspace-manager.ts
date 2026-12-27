// Headless validation of WorkspaceManager in
// src/editor/plugins/gimp-workspace.ts — workspace selection and CRUD:
// preset loading, setWorkspace guards, create/update/delete (protected
// essentials + current-workspace fallback), duplicateWorkspace copy semantics and
// the subscribe/notify channel. Pure in-memory Map state, fully headless.
import assert from 'node:assert/strict'
import { WorkspaceManager, WORKSPACE_PRESETS, type WorkspaceConfig } from '../src/editor/plugins/gimp-workspace'

const mgr = new WorkspaceManager()

// --- initial state: presets loaded, essentials active ---
assert.strictEqual(mgr.getCurrentWorkspaceId(), 'essentials', 'essentials is the default workspace')
assert.strictEqual(mgr.getCurrentWorkspace().id, 'essentials', 'current workspace config resolves')
assert.ok(mgr.getAllWorkspaces().length >= 5, 'all presets loaded')
assert.ok(mgr.getWorkspace('photography')?.id === 'photography', 'preset lookup by id')

// --- setWorkspace guards ---
assert.strictEqual(mgr.setWorkspace('photography'), true, 'setWorkspace to a preset succeeds')
assert.strictEqual(mgr.getCurrentWorkspaceId(), 'photography', 'current workspace switched')
assert.strictEqual(mgr.setWorkspace('nope'), false, 'setWorkspace to a missing id is false')
assert.strictEqual(mgr.getCurrentWorkspaceId(), 'photography', 'failed set leaves current unchanged')

// --- createWorkspace (clone a preset, override id/name) ---
const base = WORKSPACE_PRESETS.essentials!
const custom: WorkspaceConfig = { ...base, id: 'custom', name: 'Custom', description: 'test ws' }
mgr.createWorkspace(custom)
assert.strictEqual(mgr.getWorkspace('custom')?.name, 'Custom', 'created workspace retrievable')
assert.throws(() => mgr.createWorkspace({ ...base, id: 'custom' }), /already exists/, 'duplicate id throws')

// --- updateWorkspace ---
assert.strictEqual(mgr.updateWorkspace('custom', { name: 'Renamed' }), true, 'updateWorkspace succeeds')
assert.strictEqual(mgr.getWorkspace('custom')?.name, 'Renamed', 'update applied')
assert.strictEqual(mgr.updateWorkspace('nope', { name: 'x' }), false, 'updateWorkspace on missing is false')

// --- deleteWorkspace: essentials protected, current falls back ---
assert.strictEqual(mgr.deleteWorkspace('essentials'), false, 'essentials cannot be deleted')
mgr.setWorkspace('custom')
assert.strictEqual(mgr.deleteWorkspace('custom'), true, 'custom workspace deleted')
assert.strictEqual(mgr.getCurrentWorkspaceId(), 'essentials', 'deleting the current workspace falls back to essentials')
assert.strictEqual(mgr.deleteWorkspace('custom'), false, 'deleting a missing workspace is false')

// --- duplicateWorkspace copy semantics ---
const dup = mgr.duplicateWorkspace('essentials', 'Essentials Copy')
assert.ok(dup && dup.id !== 'essentials', 'duplicate gets a new id')
assert.strictEqual(dup?.name, 'Essentials Copy', 'duplicate carries the new name')
assert.strictEqual(dup?.description, base.description, 'duplicate copies other fields')
assert.strictEqual(mgr.duplicateWorkspace('nope', 'x'), null, 'duplicate of missing is null')

// --- subscribe/notify ---
let count = 0
const unsub = mgr.subscribe(() => { count++ })
mgr.setWorkspace('painting')
assert.ok(count > 0, 'setWorkspace notifies')
const before = count
unsub()
mgr.setWorkspace('video')
assert.strictEqual(count, before, 'unsubscribed listener is silent')

console.log('workspace manager: preset loading, set guards, create/update/delete with essentials protection and current fallback, duplicate copy and notify verified.')
