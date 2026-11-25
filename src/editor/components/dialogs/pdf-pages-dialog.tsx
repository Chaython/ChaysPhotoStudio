'use client'
// PDF page manager: works on the original PDF retained at import time so
// untouched text, vectors, links and annotation appearances survive page edits.
import { useEffect, useMemo, useRef, useState } from 'react'
import { DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ArrowDown, ArrowUp, Download, FilePlus2, RotateCw, Trash2, Upload } from 'lucide-react'
import { engine } from '../../engine/engine'
import { useEditorStore } from '../../store'
import { downloadBlob } from '../../utils/canvas'
import {
  extractPdfPages, mergePdfDocuments, readPdfInfo, reorderPdfPages, type PdfInfo, type PdfMetadata,
} from '../../formats/pdf-pages'
import type { DialogProps } from './generic-dialogs'

function fileBytes(file: File): Promise<Uint8Array> {
  return file.arrayBuffer().then(buffer => new Uint8Array(buffer))
}

function pdfBlob(bytes: Uint8Array): Blob {
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
  return new Blob([buffer], { type: 'application/pdf' })
}

interface MetadataDraft {
  title: string
  author: string
  subject: string
  keywords: string
}

const EMPTY_METADATA: MetadataDraft = { title: '', author: '', subject: '', keywords: '' }

function metadataDraft(info: PdfInfo): MetadataDraft {
  return {
    title: info.title ?? '',
    author: info.author ?? '',
    subject: info.subject ?? '',
    keywords: info.keywords.join(', '),
  }
}

export function PdfPagesDialog({ onClose }: DialogProps) {
  const doc = engine.activeDoc
  // Loaded asynchronously so an unreadable source falls back to the file picker.
  const [bytes, setBytes] = useState<Uint8Array | null>(null)
  const [fileName, setFileName] = useState(doc?.pdfSource?.fileName ?? 'document.pdf')
  const [info, setInfo] = useState<PdfInfo | null>(null)
  const [order, setOrder] = useState<number[]>([])
  const [rotations, setRotations] = useState<Record<number, number>>({})
  const [metadata, setMetadata] = useState<MetadataDraft>(EMPTY_METADATA)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const mergeRef = useRef<HTMLInputElement>(null)
  const store = useEditorStore.getState()

  const load = async (nextBytes: Uint8Array, nextName?: string): Promise<boolean> => {
    setBusy(true)
    setError('')
    try {
      const nextInfo = await readPdfInfo(nextBytes)
      setBytes(nextBytes)
      setInfo(nextInfo)
      setOrder(nextInfo.pages.map(page => page.index))
      setRotations(Object.fromEntries(nextInfo.pages.map(page => [page.index, page.rotation])))
      setMetadata(metadataDraft(nextInfo))
      if (nextName) setFileName(nextName)
      return true
    } catch (err) {
      // Keep any previously loaded pages usable; the picker remains available.
      setError(err instanceof Error ? err.message : 'Could not read this PDF')
      return false
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (!doc?.pdfSource) return
    // The source is already attached; read its page list without replacing it.
    void load(doc.pdfSource.bytes, doc.pdfSource.fileName)
  }, [])

  const deleted = useMemo(
    () => !!info && order.length < info.pageCount,
    [info, order.length],
  )
  const changed = useMemo(() => {
    if (!info) return false
    if (deleted) return true
    if (order.some((value, index) => value !== index)) return true
    if (info.pages.some(page => (rotations[page.index] ?? page.rotation) !== page.rotation)) return true
    const original = metadataDraft(info)
    return (Object.keys(original) as Array<keyof MetadataDraft>).some(key => metadata[key] !== original[key])
  }, [deleted, info, order, rotations, metadata])
  // Page numbers only line up with the imported document while the untouched
  // source bytes are loaded. After a merge/open, the badges would be wrong.
  const importedPages = doc?.pdfSource && bytes === doc.pdfSource.bytes
    ? doc.pdfSource.importedPages
    : null

  const move = (position: number, delta: number) => {
    const target = position + delta
    if (target < 0 || target >= order.length) return
    setOrder(current => {
      const next = [...current]
      ;[next[position], next[target]] = [next[target], next[position]]
      return next
    })
  }

  const rotate = (position: number) => {
    const original = order[position]
    setRotations(current => ({
      ...current,
      [original]: ((current[original] ?? 0) + 90) % 360,
    }))
  }

  const setMetaField = (key: keyof MetadataDraft, value: string) => {
    setMetadata(current => ({ ...current, [key]: value }))
  }

  const remove = (position: number) => {
    if (order.length <= 1) {
      setError('The PDF must keep at least one page')
      return
    }
    setOrder(current => current.filter((_, index) => index !== position))
  }

  const reset = () => {
    if (!info) return
    setOrder(info.pages.map(page => page.index))
    setRotations(Object.fromEntries(info.pages.map(page => [page.index, page.rotation])))
    setMetadata(metadataDraft(info))
    setError('')
  }

  const build = async (source = bytes): Promise<Uint8Array> => {
    if (!source || !info) throw new Error('No PDF pages are loaded')
    const pageMetadata: PdfMetadata = {
      title: metadata.title.trim(),
      author: metadata.author.trim(),
      subject: metadata.subject.trim(),
      keywords: metadata.keywords.split(/[,;]/).map(value => value.trim()).filter(Boolean),
      modificationDate: new Date(),
    }
    if (order.length === info.pageCount) {
      return reorderPdfPages(source, order, pageMetadata, rotations)
    }
    return extractPdfPages(source, order, pageMetadata, rotations)
  }

  const exportPdf = async () => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const output = await build()
      downloadBlob(pdfBlob(output), fileName.replace(/\.pdf$/i, '') + '-pages.pdf')
      store.pushToast('Exported PDF pages with original text and vectors preserved.', 'success')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PDF export failed')
    } finally {
      setBusy(false)
    }
  }

  const merge = async (file: File) => {
    if (!bytes || busy) return
    setBusy(true)
    setError('')
    try {
      const current = await build()
      const added = await fileBytes(file)
      const merged = await mergePdfDocuments([current, added])
      if (await load(merged, fileName)) {
        store.pushToast(`Merged ${file.name} into the PDF page list.`, 'success')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not merge this PDF')
    } finally {
      setBusy(false)
    }
  }

  const exportFlattened = async () => {
    if (!doc || busy) return
    setBusy(true)
    setError('')
    try {
      const baseName = doc.name.replace(/\.[^.]+$/, '') || 'Untitled'
      await engine.exportActive({ format: 'pdf', quality: 92, scale: 1, fileName: baseName })
      store.pushToast('Exported the current composite as a flattened PDF.', 'success')
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Flattened PDF export failed')
    } finally {
      setBusy(false)
    }
  }

  const openAsDocument = async () => {
    if (!bytes || busy) return
    setBusy(true)
    setError('')
    try {
      const output = await build()
      const file = new File([pdfBlob(output)], fileName.replace(/\.pdf$/i, '') + '-pages.pdf',
        { type: 'application/pdf' })
      const { openFiles } = await import('../../engine/io')
      await openFiles([file])
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open the edited PDF')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>PDF Page Manager</DialogTitle>
      </DialogHeader>
      <div className="space-y-3 text-xs">
        {!doc?.pdfSource && !info && (
          <div className="rounded border border-amber-500/30 bg-amber-500/10 p-2 text-[11px]">
            This document has no preserved original PDF. Open a PDF below to manage its pages, or use
            <span className="font-medium"> Flattened PDF</span> for the current composite.
          </div>
        )}
        {bytes && info && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-medium">{info.title || fileName}</div>
              <div className="text-[10px] text-muted-foreground">
                {info.pageCount} page{info.pageCount === 1 ? '' : 's'} · {order.length} selected
                {deleted ? ' · deleted pages will be omitted' : ''}
              </div>
            </div>
            <div className="flex gap-1.5">
              <Button size="sm" variant="secondary" onClick={() => inputRef.current?.click()} disabled={busy}>
                <Upload className="mr-1 h-3.5 w-3.5" /> Open PDF
              </Button>
              <Button size="sm" variant="secondary" onClick={() => mergeRef.current?.click()} disabled={busy}>
                <FilePlus2 className="mr-1 h-3.5 w-3.5" /> Merge PDF
              </Button>
            </div>
          </div>
        )}

        {!bytes && (
          <div className="flex flex-col items-start gap-2 rounded border p-3">
            <div className="text-[11px] text-muted-foreground">
              Choose a PDF file to reorder, rotate, delete, merge or extract pages without rasterizing them.
            </div>
            <Button size="sm" onClick={() => inputRef.current?.click()} disabled={busy}>
              <Upload className="mr-1 h-3.5 w-3.5" /> Choose PDF
            </Button>
          </div>
        )}

        {info && (
          <div className="max-h-[46vh] space-y-1 overflow-y-auto pr-1 zphoto-scroll">
            {order.map((originalIndex, position) => {
              const page = info.pages[originalIndex]
              const rotation = rotations[originalIndex] ?? page?.rotation ?? 0
              const imported = importedPages?.includes(originalIndex) ?? false
              return (
                <div key={`${originalIndex}-${position}`} className="flex items-center gap-2 rounded border bg-muted/20 px-2 py-1.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 font-medium">
                      Page {originalIndex + 1}
                      {imported && <span className="rounded bg-primary/10 px-1 text-[9px] font-normal text-primary">imported</span>}
                    </div>
                    <div className="text-[10px] text-muted-foreground">
                      {page ? `${Math.round(page.width)} × ${Math.round(page.height)} pt` : 'Unknown size'}
                      {rotation ? ` · ${rotation}°` : ''}
                    </div>
                  </div>
                  <Button size="sm" variant="ghost" className="h-6 w-6 p-0" title="Move up"
                    onClick={() => move(position, -1)} disabled={busy || position === 0}>
                    <ArrowUp className="h-3.5 w-3.5" />
                  </Button>
                  <Button size="sm" variant="ghost" className="h-6 w-6 p-0" title="Move down"
                    onClick={() => move(position, 1)} disabled={busy || position === order.length - 1}>
                    <ArrowDown className="h-3.5 w-3.5" />
                  </Button>
                  <Button size="sm" variant="ghost" className="h-6 w-6 p-0" title="Rotate 90°"
                    onClick={() => rotate(position)} disabled={busy}>
                    <RotateCw className="h-3.5 w-3.5" />
                  </Button>
                  <Button size="sm" variant="ghost" className="h-6 w-6 p-0 text-destructive" title="Delete page"
                    onClick={() => remove(position)} disabled={busy || order.length <= 1}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              )
            })}
          </div>
        )}

        {info && (
          <details className="rounded border bg-muted/10 p-2">
            <summary className="cursor-pointer text-[11px] font-medium">Document metadata</summary>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[10px] text-muted-foreground">Title</span>
                <Input className="h-7 text-xs" value={metadata.title}
                  onChange={event => setMetaField('title', event.target.value)} />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] text-muted-foreground">Author</span>
                <Input className="h-7 text-xs" value={metadata.author}
                  onChange={event => setMetaField('author', event.target.value)} />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] text-muted-foreground">Subject</span>
                <Input className="h-7 text-xs" value={metadata.subject}
                  onChange={event => setMetaField('subject', event.target.value)} />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] text-muted-foreground">Keywords</span>
                <Input className="h-7 text-xs" value={metadata.keywords} placeholder="comma separated"
                  onChange={event => setMetaField('keywords', event.target.value)} />
              </label>
            </div>
          </details>
        )}

        {error && <div className="rounded border border-destructive/40 bg-destructive/10 p-2 text-[11px] text-destructive">{error}</div>}
        <div className="text-[10px] text-muted-foreground">
          Page operations copy the original PDF objects, so text, vectors and annotation appearances stay
          intact. Layer edits, overlays and hidden native text are not merged into this file, and pdf-lib
          does not re-register interactive AcroForm fields. Use a flattened PDF for the edited composite.
        </div>
      </div>
      <input ref={inputRef} type="file" accept="application/pdf,.pdf" className="hidden"
        onChange={event => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) void fileBytes(file).then(next => load(next, file.name))
        }} />
      <input ref={mergeRef} type="file" accept="application/pdf,.pdf" className="hidden"
        onChange={event => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) void merge(file)
        }} />
      <DialogFooter className="flex-wrap gap-2">
        <Button size="sm" variant="ghost" onClick={reset} disabled={!info || busy || !changed}>Reset</Button>
        <Button size="sm" variant="secondary" onClick={onClose} disabled={busy}>Close</Button>
        <Button size="sm" variant="secondary" onClick={exportFlattened} disabled={!doc || busy}>
          <Download className="mr-1 h-3.5 w-3.5" /> Flattened PDF
        </Button>
        <Button size="sm" variant="secondary" onClick={openAsDocument} disabled={!info || busy}>
          <FilePlus2 className="mr-1 h-3.5 w-3.5" /> Open Edited PDF
        </Button>
        <Button size="sm" onClick={exportPdf} disabled={!info || busy}>
          <Download className="mr-1 h-3.5 w-3.5" /> {busy ? 'Working…' : 'Export Preserved PDF'}
        </Button>
      </DialogFooter>
    </>
  )
}
