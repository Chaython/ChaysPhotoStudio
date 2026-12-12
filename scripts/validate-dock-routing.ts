import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolvePanelDockSide, resolvePanelHomeTarget, resolvePanelRibbonTarget, VALID_DOCK_SIDES } from '../src/editor/components/panels/dock-resolution'
import { TOOL_CLUSTERS, toolClusterPanelId } from '../src/editor/constants/tool-clusters'
import { useEditorStore } from '../src/editor/store'

const id = 'layers'
assert.equal(VALID_DOCK_SIDES.length, 8, 'the selector must represent all eight dock positions')
for (const side of VALID_DOCK_SIDES) {
  const placements = { [id]: side }
  assert.equal(resolvePanelDockSide(id, placements, false), side,
    `Panel explicitly placed in ${side} must not fall back to the right rail`)
  for (const rail of ['left', 'right']) {
    assert.equal(resolvePanelDockSide(id, placements, false) === rail, side === rail,
      `${side} must be exclusive to its own rail/strip`)
  }
}
assert.equal(resolvePanelDockSide('tools', {}, true), null, 'native module stays at its home')
assert.equal(resolvePanelDockSide('layers', {}, false), 'right', 'ordinary undocked panel defaults right')
assert.equal(resolvePanelDockSide('layers', { layers: 'invalid' }, false), 'right', 'invalid saved side falls back safely')
for (const cluster of TOOL_CLUSTERS) {
  const id = toolClusterPanelId(cluster.id)
  assert.equal(resolvePanelDockSide(id, {}, true), null,
    `${id} stays in its ribbon/home until explicitly docked`)
  for (const side of VALID_DOCK_SIDES) {
    assert.equal(resolvePanelDockSide(id, { [id]: side }, true), side,
      `${id} must dock to ${side} when the user chooses it`)
  }
}

// The Paint ribbon is the broad top toolbox drop area. Toolbox groups return
// to their ribbon home there; every other panel docks to Top. A zero-sized or
// hidden ribbon must never claim a drop.
const ribbon = { left: 0, top: 0, right: 1200, bottom: 120, width: 1200, height: 120 }
assert.equal(resolvePanelHomeTarget('cluster:shapes', 'paint', ribbon, 600, 60), ribbon,
  'a Paint toolbox group must resolve the ribbon as its home drop target')
assert.equal(resolvePanelHomeTarget('cluster:brushes', 'paint', ribbon, 600, 60), ribbon,
  'every Paint toolbox group must resolve the ribbon as its home drop target')
assert.equal(resolvePanelHomeTarget('cluster:shapes', 'paint', ribbon, 1300, 60), null,
  'a pointer outside the ribbon must not resolve as a home drop')
assert.equal(resolvePanelHomeTarget('cluster:shapes', 'classic', ribbon, 600, 60), null,
  'only the Paint workspace exposes the ribbon home target')
assert.equal(resolvePanelHomeTarget('layers', 'paint', ribbon, 600, 60), null,
  'ordinary panels must not be swallowed by the ribbon home target')
assert.equal(resolvePanelHomeTarget('cluster:shapes', 'paint', { ...ribbon, width: 0, height: 0 }, 0, 0), null,
  'a hidden ribbon must not claim a drop')

const ordinaryRibbonTarget = resolvePanelRibbonTarget('layers', 'paint', ribbon, 600, 100)
assert.equal(ordinaryRibbonTarget?.kind, 'dock',
  'an ordinary panel dropped on the Paint ribbon must dock instead of floating')
assert.equal(ordinaryRibbonTarget?.side, 'top',
  'the Paint ribbon must route ordinary panels to the Top dock')
assert.equal(resolvePanelRibbonTarget('cluster:shapes', 'paint', ribbon, 600, 60)?.kind, 'home',
  'a toolbox group dropped on the Paint ribbon must return to its ribbon home')
assert.equal(resolvePanelRibbonTarget('layers', 'classic', ribbon, 600, 100), null,
  'the ribbon top-toolbox route must be exclusive to Paint')
assert.equal(resolvePanelRibbonTarget('layers', 'paint', ribbon, 1300, 100), null,
  'a pointer outside the Paint ribbon must not dock to Top through it')

const floatingPanelsSource = readFileSync(
  new URL('../src/editor/components/panels/floating-panels.tsx', import.meta.url),
  'utf8',
)
assert.match(floatingPanelsSource, /resolvePanelRibbonTarget\(id, workspacePreset, rect, x, y\)/,
  'the window drag controller must resolve the full Paint ribbon as a toolbox drop area')
assert.match(floatingPanelsSource,
  /s\.dropTarget\?\.kind === 'home'\) \{\s*store\.homePanel\(s\.id\)/,
  'the normal ribbon-drop branch must restore a toolbox group to its home placement')

// Returning a cluster home must clear every explicit placement, including
// stale top-strip and inspector membership left by an earlier drag.
const homeClusterId = toolClusterPanelId('shapes')
useEditorStore.setState(state => ({
  workspacePreset: 'classic',
  panels: {
    ...state.panels,
    floating: {
      ...state.panels.floating,
      [homeClusterId]: { x: 300, y: 300, w: 180, h: 120, z: 1, collapsed: false },
    },
    dockSide: { ...state.panels.dockSide, [homeClusterId]: 'top' },
    topOrder: [...state.panels.topOrder.filter(panelId => panelId !== homeClusterId), homeClusterId],
    photoshopInspector: {
      ...state.panels.photoshopInspector,
      upperTabs: [...state.panels.photoshopInspector.upperTabs, homeClusterId],
      lowerTabs: [...state.panels.photoshopInspector.lowerTabs, homeClusterId],
      sideTabs: [...state.panels.photoshopInspector.sideTabs, homeClusterId],
      sideLowerTabs: [...state.panels.photoshopInspector.sideLowerTabs, homeClusterId],
    },
  },
}))
useEditorStore.getState().homePanel(homeClusterId)
const cleanedPanels = useEditorStore.getState().panels
assert.equal(cleanedPanels.floating[homeClusterId], undefined,
  'returning a toolbox group home left a floating copy behind')
assert.equal(cleanedPanels.dockSide[homeClusterId], undefined,
  'returning a toolbox group home left an explicit dock placement behind')
assert.equal(cleanedPanels.topOrder.includes(homeClusterId), false,
  'returning a toolbox group home left it in the top strip')
for (const tabs of [
  cleanedPanels.photoshopInspector.upperTabs,
  cleanedPanels.photoshopInspector.lowerTabs,
  cleanedPanels.photoshopInspector.sideTabs,
  cleanedPanels.photoshopInspector.sideLowerTabs,
]) {
  assert.equal(tabs.includes(homeClusterId), false,
    'returning a toolbox group home left it in an inspector stack')
}

console.log('All eight dock destinations resolve exclusively; Paint ribbon toolbox routing and cluster home preserved')
