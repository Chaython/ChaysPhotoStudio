'use client'

// ============================================================
// Chay's Photo Studio — command palette (TASK 21)
// Modal command palette: fuzzy-filtered, category-grouped list of
// every *available* registered command with shortcut hints and
// arrow/enter/escape keyboard navigation. Opened with Ctrl+Alt+Shift+P.
// Unavailable commands are filtered out (the dispatcher no-ops them).
// Shortcut choice: Ctrl+Shift+P is bound to Posterize and Ctrl+P to
// the Color Replacement tool, so the palette uses Ctrl+Alt+Shift+P.
// ============================================================

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'

import { commands } from '../commands/registry'
import { eventCombo, formatCombo } from '../shortcuts'

/** Global shortcut that opens the palette. See header comment for why this chord. */
export const PALETTE_SHORTCUT = 'ctrl+alt+shift+p'

/** Stable category order for the palette groups. */
const CATEGORY_ORDER = ['File', 'Edit', 'Layer', 'Select', 'Image', 'View', 'Filter']

/** True when the keystroke is targeted at a text field and should not trigger app shortcuts. */
function isTypingContext(e: KeyboardEvent): boolean {
  const targets: (Element | null)[] = [e.target as Element | null, document.activeElement]
  for (const el of targets) {
    if (!el) continue
    const t = el as HTMLElement
    if (t.isContentEditable) return true
    const tag = t.tagName
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  }
  return false
}

/** Rank how well `text` matches the fuzzy `pattern`; null when it does not match. */
function fuzzyScore(text: string, pattern: string): number | null {
  const t = text.toLowerCase()
  let pos = 0
  let first = -1
  let score = 0
  for (const ch of pattern.toLowerCase()) {
    const idx = t.indexOf(ch, pos)
    if (idx === -1) return null
    if (first === -1) first = idx
    score += idx === pos ? 2 : 1
    pos = idx + 1
  }
  return score * 100 - first
}

type Command = import('../commands/registry').Command

interface ListedCommand {
  cmd: Command
  category: string
  score: number
}

/** Commands that are currently available and match the fuzzy query. */
function listed(query: string): ListedCommand[] {
  const q = query.trim()
  const out: ListedCommand[] = []
  for (const cmd of commands.list()) {
    if (cmd.available && !cmd.available()) continue
    const haystack = cmd.title + ' ' + cmd.id + ' ' + cmd.category
    if (q && fuzzyScore(haystack, q) === null) continue
    out.push({ cmd, category: cmd.category, score: q ? fuzzyScore(haystack, q) ?? 0 : 0 })
  }
  // Primary sort: category order, then fuzzy score, then title.
  const catRank = (c: string) => CATEGORY_ORDER.indexOf(c)
  out.sort((a, b) => {
    const ra = catRank(a.category), rb = catRank(b.category)
    if (ra !== rb) return ra - rb
    if (b.score !== a.score) return b.score - a.score
    return a.cmd.title.localeCompare(b.cmd.title)
  })
  return out
}

export function CommandPalette() {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(-1)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const listedCommands = useMemo(() => listed(query), [query])

  // Keep navigation valid as the fuzzy result list changes without
  // scheduling a synchronous state update from an effect.
  const safeActiveIndex = listedCommands.length === 0
    ? -1
    : activeIndex < 0 || activeIndex >= listedCommands.length
      ? 0
      : activeIndex

  // Focus the search input when the dialog opens. NOTE: must NOT depend on
  // listedCommands or clear the query here — that effect re-runs on every
  // keystroke (query -> listedCommands -> effect -> setQuery('')) and wipes
  // the user's search. Resetting on close/run is handled by the callers.
  useEffect(() => {
    if (!open) return
    inputRef.current?.focus()
  }, [open])

  const runActive = useCallback(() => {
    if (safeActiveIndex >= 0) {
      void commands.execute(listedCommands[safeActiveIndex].cmd.id)
      setOpen(false)
      setQuery('')
    }
  }, [safeActiveIndex, listedCommands])

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (listedCommands.length === 0) return
      const dir = e.key === 'ArrowDown' ? 1 : -1
      setActiveIndex((safeActiveIndex + dir + listedCommands.length) % listedCommands.length)
      const activeEl = listRef.current?.querySelector('[data-active="true"]')
      activeEl?.scrollIntoView?.({ block: 'nearest' })
      return
    }
    if (e.key === 'Enter') { e.preventDefault(); runActive() }
    if (e.key === 'Escape') { setOpen(false); setQuery('') }
  }, [listedCommands, runActive, safeActiveIndex])

  const toggle = useCallback(() => setOpen(o => !o), [])

  // Global shortcut: Ctrl+Alt+Shift+P toggles the palette.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.defaultPrevented) return
      if (isTypingContext(e)) return
      if (eventCombo(e) === PALETTE_SHORTCUT) {
        e.preventDefault()
        toggle()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [toggle])

  const shortcutHint = (cmd: Command): string | null => {
    const combo = typeof cmd.shortcut === 'function' ? cmd.shortcut() : cmd.shortcut ?? ''
    return combo ? formatCombo(combo) : null
  }

  const categoryHeader = (category: string) => (
    <div key={'cat-' + category} className='px-4 py-2 text-xs font-semibold text-muted-foreground uppercase tracking-wider'>
      {category}
    </div>
  )

  // Group listed commands by category, preserving CATEGORY_ORDER.
  const byCategory = useMemo(() => {
    const map = new Map<string, ListedCommand[]>()
    for (const entry of listedCommands) {
      const bucket = map.get(entry.category) ?? []
      bucket.push(entry)
      map.set(entry.category, bucket)
    }
    return map
  }, [listedCommands])

  const orderedCategories = useMemo(() => {
    const seen = new Set(byCategory.keys())
    return [...CATEGORY_ORDER.filter(c => seen.has(c)), ...[...byCategory.keys()].filter(c => !seen.has(c))]
  }, [byCategory])

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent aria-label="Command Palette" className="max-w-[640px] w-full p-0">
        <DialogTitle>Command Palette</DialogTitle>
        <DialogDescription>Search and run any command. Open with Ctrl+Alt+Shift+P.</DialogDescription>
        <div className="px-4 py-3 border-b border-border">
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={e => { setQuery(e.target.value); setActiveIndex(0) }}
            onKeyDown={handleKeyDown}
            placeholder="Search commands…"
            className="w-full text-sm outline-none"
          />
        </div>
        <div ref={listRef} className="max-h-[60vh] overflow-y-auto">
          {listedCommands.length === 0 ? (
            <div className="px-4 py-4 text-center text-sm text-muted-foreground">No matching commands</div>
          ) : (
            <>
              {orderedCategories.map(category => {
                const entries = byCategory.get(category) ?? []
                return (
                  <>
{categoryHeader(category)}
                    {entries.map(entry => {
                      const cmd = entry.cmd
                      const index = listedCommands.findIndex(item => item.cmd.id === cmd.id)
                      const hint = shortcutHint(cmd)
                      const disabled = cmd.available ? !cmd.available() : false
                      const base = 'w-full text-left px-4 py-2.5 text-sm border-b border-border/50 focus:outline-none'
                      const active = (index === safeActiveIndex) ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/50'
                      const off = disabled ? 'text-muted-foreground/50 pointer-events-none' : ''
                      return (
                        <button
                          key={cmd.id}
                          role="menuitem"
                          aria-disabled={disabled}
                          data-active={index === safeActiveIndex ? 'true' : undefined}
                          disabled={disabled}
                          onClick={() => { void commands.execute(cmd.id); setOpen(false); setQuery('') }}
                          onKeyDown={handleKeyDown}
                          className={base + ' ' + active + ' ' + off}
                        >
                          {cmd.title}
                          {hint && <span className="ml-auto text-xs text-muted-foreground/70">{hint}</span>}
                        </button>
                      )
                    })}</>
                )
              })}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

