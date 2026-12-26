// Headless validation of the CommandRegistry class in
// src/editor/commands/registry.ts: register/lookup, category grouping, and the
// execute dispatcher (found, unavailable, and run-error results).
import assert from 'node:assert/strict'
import { CommandRegistry } from '../src/editor/commands/registry'

{
  const registry = new CommandRegistry()
  let ran = 0
  registry.registerMany([
    { id: 'a', title: 'A', category: 'file', run: () => { ran++ } },
    { id: 'b', title: 'B', category: 'edit', available: () => false, run: () => { ran++ } },
  ])
  assert.ok(registry.has('a'), 'registered command is present')
  assert.ok(!registry.has('z'), 'an unregistered command is absent')
  assert.strictEqual(registry.list().length, 2, 'both commands are listed')
  assert.deepStrictEqual(registry.categories(), ['file', 'edit'], 'categories are unique')
  assert.deepStrictEqual([...registry.listByCategory().keys()], ['file', 'edit'], 'grouped by category')

  // Executing an available command runs it and reports ok.
  const ok = await registry.execute('a')
  assert.strictEqual(ok.ok, true, 'available command runs')
  assert.strictEqual(ran, 1, 'the run callback fired once')

  // An unavailable command is refused without running.
  const unavailable = await registry.execute('b')
  assert.strictEqual(unavailable.ok, false, 'unavailable command is refused')
  assert.strictEqual(unavailable.reason, 'unavailable', 'refusal reason')
  assert.strictEqual(ran, 1, 'an unavailable command does not run')

  // An unknown command reports not-found.
  const missing = await registry.execute('zzz')
  assert.strictEqual(missing.ok, false, 'unknown command is not ok')
  assert.strictEqual(missing.reason, 'not-found', 'not-found reason')
}

// A throwing command surfaces its message as the failure reason.
{
  const registry = new CommandRegistry()
  registry.register({ id: 'boom', title: 'Boom', category: 'x', run: () => { throw new Error('kaboom') } })
  const result = await registry.execute('boom')
  assert.strictEqual(result.ok, false, 'a throwing command is not ok')
  assert.strictEqual(result.reason, 'kaboom', 'the thrown message becomes the reason')
}

console.log('command registry: register/lookup, categories, and execute dispatch (found/unavailable/not-found/throw) verified.')