
// ============================================================
// Note — canvas annotation / sticky-note tool.
//
// Click on the canvas to place a note. Notes are document-level
// annotations (stored on PsDocument.notes) and persist with the
// project like any other doc feature. Double-click a note to edit
// its text; drag to move; Delete/Backspace removes the note under
// the pointer. Renders an overlay only — never touches pixels.
// ============================================================
import type { Tool, PointerInfo, Note } from '../types'
import { engine } from '../engine/engine'
import { openPrompt } from '../components/dialogs/prompt-dialog'
import { drawCross, getOptions } from './shared'

type Hit = { index: number } | null

let activeNoteIndex = -1        // note being edited (text input focus)
let dragIndex = -1              // note being moved
let dragStart = { x: 0, y: 0 }
let noteOrigin = { x: 0, y: 0 }

const HIT_PX = 10

function notes(): Note[] | null {
  const doc = engine.activeDoc
  return doc ? (doc.notes ?? null) : null
}

function hitNote(p: PointerInfo): Hit {
  const n = notes()
  const doc = engine.activeDoc
  if (!n || !doc) return null
  const z = Math.max(0.02, doc.view.zoom)
  const tol = HIT_PX / z
  // Check top-most note first so overlapping notes hit the front one.
  for (let i = n.length - 1; i >= 0; i--) {
    const no = n[i]
    const hx = no.x + no.w / 2, hy = no.y + no.h / 2
    if (Math.hypot(p.docX - hx, p.docY - hy) <= tol * Math.max(no.w, no.h) / 2 + tol) return { index: i }
  }
  return null
}

function commit(label: string) {
  engine.pushHistory(label)
  engine.emit()
}

export const noteTool: Tool = {
  id: 'note',
  cursor: 'default',

  onPointerDown(p: PointerInfo) {
    if (p.button !== 0) return
    const doc = engine.activeDoc
    if (!doc) return
    const hit = hitNote(p)
    if (hit) {
      dragIndex = hit.index
      const no = doc.notes![hit.index]
      noteOrigin = { x: no.x, y: no.y }
      dragStart = { x: p.docX, y: p.docY }
      activeNoteIndex = hit.index
      engine.pokeOverlay()
      return
    }
    // Place a new note centered on the click.
    const opts = getOptions('note') ?? {}
    const w = Math.max(80, Number(opts.w ?? 160))
    const h = Math.max(60, Number(opts.h ?? 100))
    doc.notes = doc.notes ?? []
    doc.notes.push({
      id: `note-${Date.now().toString(36)}`,
      x: Math.round(p.docX - w / 2), y: Math.round(p.docY - h / 2), w, h,
      text: typeof opts.text === 'string' && opts.text ? opts.text : 'Note',
      color: typeof opts.color === 'string' ? opts.color : '#fff3b0',
      textColor: typeof opts.textColor === 'string' ? opts.textColor : '#373737',
      createdAt: Date.now(), updatedAt: Date.now(),
    })
    activeNoteIndex = doc.notes.length - 1
    doc.dirty = true
    commit('Add Note')
  },

  onPointerMove(p: PointerInfo) {
    if (dragIndex < 0) return
    const doc = engine.activeDoc
    const no = doc?.notes?.[dragIndex]
    if (!doc || !no) return
    no.x = Math.round(noteOrigin.x + p.docX - dragStart.x)
    no.y = Math.round(noteOrigin.y + p.docY - dragStart.y)
    no.updatedAt = Date.now()
    doc.dirty = true
    engine.pokeOverlay()
  },

  onPointerUp(p: PointerInfo) {
    if (dragIndex >= 0) {
      const moved = dragIndex
      dragIndex = -1
      if (moved >= 0) commit('Move Note')
      return
    }
    const hit = hitNote(p)
    if (hit) activeNoteIndex = hit.index
  },

  async onDoubleClick(p: PointerInfo) {
    const doc = engine.activeDoc
    if (!doc?.notes?.length) return
    const hit = hitNote(p)
    if (!hit) return
    activeNoteIndex = hit.index
    const no = doc.notes[hit.index]
    const next = await openPrompt({ title: 'Edit Note', type: 'textarea', value: no.text })
    if (next !== null) {
      no.text = next
      no.updatedAt = Date.now()
      doc.dirty = true
      commit('Edit Note')
    }
  },

  onKeyDown(e: KeyboardEvent) {
    if ((e.key === 'Delete' || e.key === 'Backspace') && activeNoteIndex >= 0) {
      const doc = engine.activeDoc
      if (!doc?.notes?.length) return true
      doc.notes.splice(activeNoteIndex, 1)
      activeNoteIndex = -1
      dragIndex = -1
      doc.dirty = true
      commit('Delete Note')
      return true
    }
    return false
  },

  renderOverlay(ctx, view, w, h, mouse) {
    void w; void h
    const n = notes()
    const doc = engine.activeDoc
    if (!n || !doc || n.length === 0) { if (mouse) drawCross(ctx, mouse) ; return }
    const z = view.zoom
    for (let i = 0; i < n.length; i++) {
      const no = n[i]
      const x = no.x * z + view.panX
      const y = no.y * z + view.panY
      const ww = no.w * z, hh = no.h * z
      const selected = i === activeNoteIndex || i === dragIndex
      ctx.save()
      ctx.translate(view.panX, view.panY)
      ctx.scale(z, z)
      ctx.fillStyle = no.color
      ctx.globalAlpha = 0.85
      ctx.fillRect(no.x, no.y, no.w, no.h)
      ctx.globalAlpha = 1
      ctx.strokeStyle = selected ? '#2563eb' : '#a16207'
      ctx.lineWidth = 1.5 / z
      ctx.strokeRect(no.x, no.y, no.w, no.h)
      ctx.fillStyle = selected ? '#2563eb' : '#b45309'
      ctx.fillRect(no.x, no.y, no.w, 14 / z)
      ctx.fillStyle = '#ffffff'
      ctx.font = `${Math.max(10, Math.round(11 * z))}px ui-sans-serif, system-ui, sans-serif`
      ctx.textBaseline = 'middle'
      ctx.fillText('Note', no.x + 4 / z, no.y + 7 / z)
      const lines = wrapText(no.text, no.w - 8, ctx)
      const lineH = Math.max(12, Math.round(13 * z))
      const ty = no.y + 20 / z
      for (let li = 0; li < Math.min(lines.length, Math.floor((no.h - 28) / lineH)); li++) {
        ctx.fillText(lines[li], no.x + 4 / z, ty + li * lineH)
      }
      ctx.restore()
      if (selected) {
        ctx.save()
        ctx.translate(view.panX, view.panY)
        ctx.scale(z, z)
        ctx.fillStyle = '#2563eb'
        ctx.beginPath()
        ctx.moveTo(no.x + no.w - 6, no.y + no.h - 6)
        ctx.lineTo(no.x + no.w - 2, no.y + no.h - 6)
        ctx.lineTo(no.x + no.w - 6, no.y + no.h - 2)
        ctx.fill()
        ctx.restore()
      }
    }
    if (mouse) drawCross(ctx, mouse)
  },
}

function wrapText(text: string, maxW: number, ctx: CanvasRenderingContext2D): string[] {
  const words = text.split(/\s+/)
  const lines: string[] = []
  let cur = ''
  for (const word of words) {
    const trial = cur ? cur + ' ' + word : word
    if (ctx.measureText(trial).width > maxW && cur) { lines.push(cur); cur = word }
    else cur = trial
  }
  if (cur) lines.push(cur)
  return lines.length ? lines : [text]
}
