'use client'

// Themed replacement for native window.prompt(). Non-blocking, dark/light/OLED
// themed, with optional number validation (min/max). Resolves with the entered
// string, or null when the user cancels / dismisses the dialog.
import { useCallback, useEffect, useRef, useState } from 'react'
import { DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useEditorStore } from '../../store'
import type { DialogType } from '../../types'
import type { DialogProps } from './generic-dialogs'

export interface PromptProps {
  title: string
  label?: string
  placeholder?: string
  value?: string
  type?: 'text' | 'number' | 'textarea'
  min?: number
  max?: number
  step?: number
  /** Internal wiring: settled once the dialog closes. */
  __resolve?: (value: string | null) => void
  __id?: string
}

/** Open a themed input dialog and resolve with the entered value, or `null`
 *  on cancel / Escape / backdrop click / close button. Keeps `null`-on-cancel
 *  semantics of the native prompt() calls it replaces. */
export function openPrompt(props: Omit<PromptProps, '__resolve' | '__id'>): Promise<string | null> {
  return new Promise(resolve => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    useEditorStore.getState().openDialog('prompt' as DialogType, {
      ...props,
      __id: id,
      __resolve: resolve,
    })
  })
}

export function PromptDialog({ inst, onClose }: DialogProps) {
  const props = (inst.props ?? {}) as PromptProps
  const resolve = props.__resolve
  const [value, setValue] = useState(props.value ?? '')
  const [error, setError] = useState('')

  const settled = useRef(false)
  const finish = useCallback((next: string | null) => {
    if (settled.current) return
    settled.current = true
    resolve?.(next)
    onClose()
  }, [resolve, onClose])

  // Dismissal by Escape / backdrop / close button means cancel -> null.
  useEffect(() => {
    return () => {
      if (!settled.current) finish(null)
    }
  }, [finish])

  const validate = (): string | null => {
    if (props.type === 'number') {
      const raw = value.trim()
      if (raw === '') return 'Enter a number'
      const n = Number(raw)
      if (!Number.isFinite(n)) return 'Enter a valid number'
      if (Number.isFinite(props.min ?? 0) && n < (props.min ?? 0)) return `Must be at least ${props.min}`
      if (Number.isFinite(props.max ?? 0) && n > (props.max ?? 0)) return `Must be at most ${props.max}`
    }
    return null
  }

  const ok = () => {
    const err = validate()
    if (err) { setError(err); return }
    finish(value)
  }

  const common = {
    value,
    onChange: e => { setValue(e.target.value); setError('') },
    className: 'h-8 text-xs',
  }

  return (
    <>
      <DialogHeader><DialogTitle>{props.title}</DialogTitle></DialogHeader>
      <div className="space-y-3 py-1">
        {props.label && <Label className="text-[11px] text-muted-foreground">{props.label}</Label>}
        {props.type === 'textarea' ? (
          <Textarea
            {...common}
            placeholder={props.placeholder}
            rows={4}
            className="text-xs"
          />
        ) : (
          <Input
            type={props.type === 'number' ? 'number' : 'text'}
            inputMode={props.type === 'number' ? 'numeric' : 'text'}
            min={props.type === 'number' ? String(props.min ?? '') : undefined}
            max={props.type === 'number' ? String(props.max ?? '') : undefined}
            step={props.step ?? undefined}
            placeholder={props.placeholder}
            {...common}
          />
        )}
        {error && <div className="text-[10px] text-destructive">{error}</div>}
      </div>
      <DialogFooter className="gap-2">
        <Button size="sm" variant="secondary" onClick={() => finish(null)}>Cancel</Button>
        <Button size="sm" onClick={ok} disabled={error !== ''}>OK</Button>
      </DialogFooter>
    </>
  )
}
