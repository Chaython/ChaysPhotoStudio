// Centralized panel placement routing. Every horizontal destination is
// EXCLUSIVE to its own strip, including the four corners. A missing side means
// the panel's built-in home, its per-panel default dock, or the right rail.
import type { DockSide, WorkspacePreset } from '../../store'
import { isToolClusterPanelId } from '../../constants/tool-clusters'

export const VALID_DOCK_SIDES: readonly DockSide[] = [
  'left', 'right', 'top', 'bottom',
  'top-left', 'top-right', 'bottom-left', 'bottom-right',
]

export function resolvePanelDockSide(
  id: string,
  dockSide: Record<string, string>,
  hasHome: boolean,
  defaultSide?: DockSide,
): DockSide | null {
  const explicit = dockSide[id]
  if (VALID_DOCK_SIDES.includes(explicit as DockSide)) return explicit as DockSide
  if (hasHome) return null
  return defaultSide ?? 'right'
}

export interface HomeDropRect {
  left: number
  top: number
  right: number
  bottom: number
  width: number
  height: number
}

export type PanelRibbonTarget<T extends HomeDropRect> =
  | { kind: 'home'; side: null; rect: T }
  | { kind: 'dock'; side: 'top'; rect: T }

function containsPoint(rect: HomeDropRect, x: number, y: number) {
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom
}

/**
 * Resolve a pointer drop over the Paint ribbon. Toolbox groups return to
 * their built-in ribbon home; every other panel uses the ribbon as the top
 * dock, just like the rest of the Paint toolbox area.
 */
export function resolvePanelRibbonTarget<T extends HomeDropRect>(
  id: string,
  workspacePreset: WorkspacePreset,
  ribbonRect: T | null,
  x: number,
  y: number,
): PanelRibbonTarget<T> | null {
  if (workspacePreset !== 'paint') return null
  if (!ribbonRect || ribbonRect.width <= 0 || ribbonRect.height <= 0) return null
  if (!containsPoint(ribbonRect, x, y)) return null
  if (isToolClusterPanelId(id)) return { kind: 'home', side: null, rect: ribbonRect }
  return { kind: 'dock', side: 'top', rect: ribbonRect }
}

/**
 * Resolve a pointer drop on a panel's built-in home. In the Paint workspace,
 * toolbox groups return to the ribbon when released over it. The ribbon takes
 * priority over the nearby top dock so the same gesture cannot accidentally
 * turn a group into a top-strip tab instead of restoring its ribbon group.
 */
export function resolvePanelHomeTarget<T extends HomeDropRect>(
  id: string,
  workspacePreset: WorkspacePreset,
  homeRect: T | null,
  x: number,
  y: number,
): T | null {
  const target = resolvePanelRibbonTarget(id, workspacePreset, homeRect, x, y)
  return target?.kind === 'home' ? target.rect : null
}
