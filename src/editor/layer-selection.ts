export interface LayerSelectionModifiers {
  shiftKey?: boolean
  ctrlKey?: boolean
  metaKey?: boolean
}

export interface LayerSelectionState {
  activeLayerId?: string | null
  selectedLayerIds?: readonly string[] | null
}

export interface LayerSelectionResult {
  activeLayerId: string | null
  selectedLayerIds: string[]
}

/**
 * Apply the standard layer click behavior to an explicit display order.
 *
 * The order is top-to-bottom and may be a filtered view (for example the
 * visible rows in a Pages tree). Shift selects a range in that view, Ctrl/Cmd
 * toggles while preserving selections from other views, and a plain click
 * selects only the clicked layer.
 */
export function selectLayerInOrder(
  state: LayerSelectionState,
  id: string,
  order: readonly string[],
  modifiers: LayerSelectionModifiers = {},
): LayerSelectionResult {
  const displayOrder = [...new Set(order)]
  const current = [...new Set(state.selectedLayerIds === undefined
    ? (state.activeLayerId ? [state.activeLayerId] : [])
    : (state.selectedLayerIds ?? []))]

  if (modifiers.shiftKey && state.activeLayerId) {
    const anchor = displayOrder.indexOf(state.activeLayerId)
    const target = displayOrder.indexOf(id)
    if (anchor >= 0 && target >= 0) {
      const low = Math.min(anchor, target)
      const high = Math.max(anchor, target)
      return {
        activeLayerId: id,
        selectedLayerIds: displayOrder.slice(low, high + 1),
      }
    }
    return { activeLayerId: id, selectedLayerIds: [id] }
  }

  if (modifiers.ctrlKey || modifiers.metaKey) {
    const selected = new Set(current)
    if (selected.has(id) && selected.size > 1) selected.delete(id)
    else selected.add(id)
    const selectedLayerIds = [...selected]
    return {
      activeLayerId: selected.has(id) ? id : (selectedLayerIds[selectedLayerIds.length - 1] ?? null),
      selectedLayerIds,
    }
  }

  return { activeLayerId: id, selectedLayerIds: [id] }
}
