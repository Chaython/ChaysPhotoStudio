'use client'
// Edit > Assign Profile / Edit > Convert to Profile dialog.
// Wires the existing ICC machinery (gimp-color-management.ts) onto the active document/layer model.
// Registered as 'assign-convert-profile' in dialog-registry.ts (DialogType is a closed union in types.ts,
// so the key is added to the registry object which is cast `as any`).
import { useState } from 'react'
import { DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { engine } from '../../engine/engine'
import { useEditorStore } from '../../store'
import {
  assignProfileToDocument,
  convertCanvasColorSpace,
  getAssignedProfile,
  hdrConversionAllowed,
  BUILT_IN_PROFILES,
} from '../../plugins/gimp-color-management'
import type { ColorSpace, ICCProfile } from '../../plugins/gimp-color-management'
import type { DialogProps } from './generic-dialogs'

const pushToast = (msg: string, type: 'info' | 'success' | 'error' = 'info') => {
  useEditorStore.getState().pushToast(msg, type)
}

type Mode = 'assign' | 'convert'

const INTENTS: { value: 'perceptual' | 'relative' | 'saturation' | 'absolute'; label: string }[] = [
  { value: 'perceptual', label: 'Perceptual' },
  { value: 'relative', label: 'Relative Colorimetric' },
  { value: 'saturation', label: 'Saturation' },
  { value: 'absolute', label: 'Absolute Colorimetric' },
]

const profiles = Object.entries(BUILT_IN_PROFILES) as [string, ICCProfile][]

export function AssignConvertProfileDialog({ inst, onClose }: DialogProps) {
  const mode: Mode = (inst.props?.mode as Mode) ?? 'assign'
  const doc = engine.activeDoc
  const layer = engine.activeLayer
  const current = getAssignedProfile(doc ?? null)
  const [profileKey, setProfileKey] = useState<string>(profiles.find(([, p]) => p.name === current?.name)?.[0] ?? 'sRGB')
  const [intent, setIntent] = useState<'perceptual' | 'relative' | 'saturation' | 'absolute'>('relative')
  const [applying, setApplying] = useState(false)

  const selected = profiles.find(([k]) => k === profileKey)?.[1] ?? profiles[0][1]

  const title = mode === 'assign' ? 'Assign Profile…' : 'Convert to Profile…'

  const apply = async () => {
    if (applying || !selected) return
    setApplying(true)
    try {
      if (mode === 'assign') {
        // Assign Profile: interpretation only, pixels untouched, one history entry.
        if (!doc) { pushToast('No document is open.', 'error'); return }
        assignProfileToDocument(doc, selected)
        engine.pushHistory('Assign Profile', doc)
        engine.emit()
        pushToast(`Assigned profile “${selected.name}” (pixels untouched).`, 'success')
      } else {
        // Convert to Profile: converts the active layer's pixels, one history entry.
        if (!doc || !layer) { pushToast('No document or active layer.', 'error'); return }
        if (layer.kind !== 'raster') { pushToast('Convert to Profile requires a raster layer.', 'error'); return }
        const hdr = hdrConversionAllowed(doc.workingBitDepth ?? 8)
        if (!hdr.allowed) { pushToast(hdr.reason ?? '32-bit HDR conversion is not supported.', 'error'); return }
        const live = engine.mutateLayerPixels(layer.id, 'view')
        if (!live) return
        const fromSpace = workingColorSpaceToColorSpace(doc.workingColorSpace) as ColorSpace
        const converted = await convertCanvasColorSpace(live.canvas!, fromSpace, selected.colorSpace, intent)
        live.canvas = converted
        engine.pushHistory('Convert to Profile', doc)
        engine.emit()
        pushToast(`Converted layer to “${selected.name}”.`, 'success')
      }
    } finally {
      setApplying(false)
      onClose()
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
      </DialogHeader>
      <div className='space-y-3 py-1'>
        <div className='flex flex-col gap-1 text-sm'>
          <label className='font-medium'>Profile</label>
          <Select value={profileKey} onValueChange={setProfileKey} disabled={applying}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {profiles.map(([key, p]) => (
                <SelectItem key={key} value={key}>{p.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          {current && <p className='text-xs text-muted-foreground'>Currently assigned: {current.name}</p>}
        </div>
        {mode === 'convert' && (
          <div className='flex flex-col gap-1 text-sm'>
            <label className='font-medium'>Rendering intent</label>
            <Select value={intent} onValueChange={(v: string) => setIntent(v as typeof intent)} disabled={applying}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {INTENTS.map(i => (
                  <SelectItem key={i.value} value={i.value}>{i.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>
      <DialogFooter className='gap-2 sm:gap-0'>
        <Button variant='secondary' size='sm' onClick={() => onClose()} disabled={applying}>Cancel</Button>
        <Button size='sm' onClick={apply} disabled={applying || !selected}>{applying ? 'Applying…' : 'OK'}</Button>
      </DialogFooter>
    </>
  )
}

function workingColorSpaceToColorSpace(space?: 'srgb' | 'display-p3'): ColorSpace {
  switch (space) {
    case 'srgb': return 'sRGB'
    case 'display-p3': return 'DCI-P3'
    default: return 'sRGB'
  }
}
