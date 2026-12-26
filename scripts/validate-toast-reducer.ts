// Headless validation of the toast reducer in src/hooks/use-toast.ts. ADD, UPDATE
// and REMOVE are pure; TOAST_LIMIT keeps only the newest toast.
import assert from 'node:assert/strict'
import { reducer } from '../src/hooks/use-toast'

{
  const first = reducer({ toasts: [] }, { type: 'ADD_TOAST', toast: { id: 'a', title: 'A' } })
  assert.deepStrictEqual(first.toasts.map(t => t.id), ['a'], 'ADD_TOAST prepends the toast')
  // TOAST_LIMIT is 1, so a second add replaces the first.
  const second = reducer(first, { type: 'ADD_TOAST', toast: { id: 'b', title: 'B' } })
  assert.deepStrictEqual(second.toasts.map(t => t.id), ['b'], 'the limit keeps only the newest toast')
}

{
  const state = { toasts: [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }] }
  const updated = reducer(state, { type: 'UPDATE_TOAST', toast: { id: 'a', title: 'A2' } })
  assert.deepStrictEqual(updated.toasts.map(t => t.id + ':' + t.title), ['a:A2', 'b:B'], 'UPDATE_TOAST merges by id')
}

{
  const state = { toasts: [{ id: 'a' }, { id: 'b' }] }
  assert.deepStrictEqual(reducer(state, { type: 'REMOVE_TOAST', toastId: 'a' }).toasts.map(t => t.id), ['b'], 'REMOVE_TOAST drops one id')
  assert.strictEqual(reducer(state, { type: 'REMOVE_TOAST' }).toasts.length, 0, 'REMOVE_TOAST without an id clears all')
}

console.log('toast reducer: ADD prepends under a limit of one, UPDATE merges by id, REMOVE drops one or all.')