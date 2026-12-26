// Headless validation of the pure toolbar layout operations in
// src/editor/components/toolbar/layout-ops.ts (type-only imports; every op
// returns a NEW array or the SAME reference for genuine no-ops).
import assert from 'node:assert/strict'
import { findTool, removeTool, pinToTop, moveToGroup, newFlyout, nudgeTool, nudgeSectionAt, insertBefore, appendPinned, type Sections } from '../src/editor/components/toolbar/layout-ops'

const base = (): Sections => [
  { kind: 'single', tool: 'move' },
  { kind: 'group', tools: ['brush', 'pencil'] },
  { kind: 'single', tool: 'eraser' },
]

// findTool locates a tool in a single section or a flyout group.
assert.deepStrictEqual(findTool(base(), 'brush'), { sec: 1, idx: 0 }, 'a flyout tool location')
assert.deepStrictEqual(findTool(base(), 'move'), { sec: 0, idx: 0 }, 'a pinned tool location')
assert.strictEqual(findTool(base(), 'text'), null, 'an absent tool is null')

// removeTool drops a single; empty flyouts drop, a 1-tool flyout keeps its shape.
{
  const out = removeTool(base(), 'brush')
  assert.deepStrictEqual(out, [{ kind: 'single', tool: 'move' }, { kind: 'group', tools: ['pencil'] }, { kind: 'single', tool: 'eraser' }], 'removing one flyout member keeps the group')
  const one = removeTool(base(), 'pencil')
  assert.deepStrictEqual(one[1], { kind: 'group', tools: ['brush'] }, 'a one-tool flyout keeps its group shape')
  const pinned = removeTool(base(), 'move')
  assert.strictEqual(pinned.length, 2, 'removing a pinned tool drops the section')
}

// pinToTop turns a flyout member into a standalone button before its old flyout.
{
  const out = pinToTop(base(), 'brush')
  assert.deepStrictEqual(out[1], { kind: 'single', tool: 'brush' }, 'the pinned tool sits before its old flyout')
  assert.deepStrictEqual(out[2], { kind: 'group', tools: ['pencil'] }, 'the flyout keeps the remaining member')
  const single = base()
  assert.strictEqual(pinToTop(single, 'move'), single, 'pinning an already-pinned tool is a same-reference no-op')
  const absent = base()
  assert.strictEqual(pinToTop(absent, 'text'), absent, 'pinning an absent tool is a no-op')
}

// moveToGroup appends a tool to the flyout containing groupMember.
{
  const out = moveToGroup(base(), 'eraser', 'brush')
  assert.deepStrictEqual(out[1], { kind: 'group', tools: ['brush', 'pencil', 'eraser'] }, 'the tool joins the flyout')
  assert.strictEqual(out[2], undefined, 'the old single section is gone')
  const same = base()
  assert.strictEqual(moveToGroup(same, 'brush', 'brush'), same, 'moving a tool onto itself is a no-op')
  const unknownGroup = base()
  assert.strictEqual(moveToGroup(unknownGroup, 'eraser', 'text'), unknownGroup, 'an unknown group member is a no-op')
}

// newFlyout makes a tool its own single-member flyout where it sits.
{
  const out = newFlyout(base(), 'brush')
  assert.deepStrictEqual(out[1], { kind: 'group', tools: ['brush'] }, 'the tool becomes its own flyout')
  const absentFlyout = base()
  assert.strictEqual(newFlyout(absentFlyout, 'text'), absentFlyout, 'an absent tool is a no-op')
}

// nudgeTool reorders within a flyout or swaps a pinned section.
{
  const up = nudgeTool(base(), 'pencil', -1)
  assert.deepStrictEqual((up[1] as { tools: string[] }).tools, ['pencil', 'brush'], 'nudging up swaps flyout members')
  const first = base()
  assert.strictEqual(nudgeTool(first, 'brush', -1), first, 'nudging the first flyout member up is a no-op')
  const swapped = nudgeTool(base(), 'move', 1)
  assert.deepStrictEqual(swapped.map(s => (s.kind === 'single' ? s.tool : s.tools.join(','))), ['brush,pencil', 'move', 'eraser'], 'nudging a pinned tool swaps sections')
}

// nudgeSectionAt swaps two sections; out of range is a same-reference no-op.
{
  const out = nudgeSectionAt(base(), 0, 1)
  assert.strictEqual((out[1] as { tool: string }).tool, 'move', 'the swapped section keeps its content')
  assert.deepStrictEqual(out.map(s => s.kind), ['group', 'single', 'single'], 'the moved section lands at the target index')
  const same = base()
  assert.strictEqual(nudgeSectionAt(same, 0, -1), same, 'nudging the first section up is a no-op')
  assert.strictEqual(nudgeSectionAt(same, 2, 1), same, 'nudging the last section down is a no-op')
}

// insertBefore drops a tool into the target's spot (flyout or pinned).
{
  const intoGroup = insertBefore(base(), 'eraser', 'pencil')
  assert.deepStrictEqual((intoGroup[1] as { tools: string[] }).tools, ['brush', 'eraser', 'pencil'], 'inserted before the flyout member')
  const beforeSingle = insertBefore(base(), 'text', 'eraser')
  assert.deepStrictEqual(beforeSingle[2], { kind: 'single', tool: 'text' }, 'inserted before the pinned section')
  const same = base()
  assert.strictEqual(insertBefore(same, 'brush', 'brush'), same, 'inserting onto itself is a no-op')
  const unknownTarget = base()
  assert.strictEqual(insertBefore(unknownTarget, 'text', 'nope' as never), unknownTarget, 'an unknown target is a no-op')
}

// appendPinned moves a tool to its own button at the end of the rail.
{
  const out = appendPinned(base(), 'brush')
  assert.deepStrictEqual(out[out.length - 1], { kind: 'single', tool: 'brush' }, 'the tool is appended as a pinned button')
  assert.deepStrictEqual(out[1], { kind: 'group', tools: ['pencil'] }, 'the flyout keeps the remaining member')
}

console.log('toolbar layout ops: findTool/removeTool/pinToTop/moveToGroup/newFlyout/nudgeTool/nudgeSectionAt/insertBefore/appendPinned verified.')