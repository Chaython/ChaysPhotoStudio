'use client'

// ============================================================
// Chay's Photo Studio — command palette (TASK 21)
// Modal command palette: fuzzy-filtered, category-grouped list of
// every registered command with shortcut hints and arrow/enter/
// escape keyboard navigation. Opened with Ctrl+Alt+Shift+P.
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

/** Flat list of (category, command) pairs matching the query, best match first. */
function matching(query: string): { category: string; cmd: Command; score: number }[] {
  const q = query.trim()
  const out: { category: string; cmd: Command; score: number }[] = []
  for (const cmd of commands.list()) {
    const haystack = cmd.title + ' ' + cmd.id + ' ' + cmd.category
    if (q && fuzzyScore(haystack, q) === null) continue
    const s = q ? fuzzyScore(haystack, q) ?? 0 : 0
    out.push({ category: cmd.category, cmd, score: s })
  }
  out.sort((a, b) => b.score - a.score || a.cmd.title.localeCompare(b.cmd.title))
  return out
}

export function CommandPalette() {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(-1)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const items = useMemo(() => matching(query), [query])

  useEffect(() => {
    if (activeIndex < 0 || activeIndex >= items.length) {
      setActiveIndex(items.length > 0 ? 0 : -1)
    }
  }, [items, activeIndex])

  useEffect(() => {
    if (!open) return
    inputRef.current?.focus()
    setQuery('')
    setActiveIndex(items.length > 0 ? 0 : -1)
  }, [open, items])

  const runActive = useCallback(() => {
    if (activeIndex >= 0 && activeIndex < items.length) {
      void commands.execute(items[activeIndex].cmd.id)
      setOpen(false)
      setQuery('')
    }
  }, [activeIndex, items])

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const dir = e.key === 'ArrowDown' ? 1 : -1
      setActiveIndex(i => {
        let next = (i + dir + items.length) % items.length
        if (next < 0) next += items.length
        return next
      })
      const activeEl = listRef.current?.querySelector('[data-active="true"]')
      activeEl?.scrollIntoView?.({ block: 'nearest' })
      return
    }
    if (e.key === 'Enter') { e.preventDefault(); runActive() }
    if (e.key === 'Escape') { setOpen(false); setQuery('') }
  }, [items, runActive])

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
            onChange={e => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Search commands…"
            className="w-full text-sm outline-none"
          />
        </div>
        <div ref={listRef} className="max-h-[60vh] overflow-y-auto">
          {items.length === 0 ? (
            <div className="px-4 py-4 text-center text-sm text-muted-foreground">No matching commands</div>
          ) : (
            <>
              {items.map((entry, i) => {
                const isFirstInCategory = i === 0 || entry.category !== items[i - 1].category
                if (isFirstInCategory) {
                  return (
                    <div key={"cat-" + entry.category} className="px-4 py-2 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                      {entry.category}
                    </div>
                  )
                }
                const cmd = entry.cmd
                const hint = shortcutHint(cmd)
                const disabled = cmd.available ? !cmd.available() : false
                const base = 'w-full text-left px-4 py-2.5 text-sm border-b border-border/50 focus:outline-none'
                const active = i === activeIndex ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/50'
                const off = disabled ? 'text-muted-foreground/50 pointer-events-none' : ''
                return (
                  <button
                    key={cmd.id}
                    role="menuitem"
                    aria-disabled={disabled}
                    data-active={i === activeIndex ? 'true' : undefined}
                    disabled={disabled}
                    onClick={() => { void commands.execute(cmd.id); setOpen(false); setQuery('') }}
                    onKeyDown={handleKeyDown}
                    className={base + ' ' + active + ' ' + off}
                  >
                    {cmd.title}
                    {hint && <span className="ml-auto text-xs text-muted-foreground/70">{hint}</span>}
                  </button>
                )
              })}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

