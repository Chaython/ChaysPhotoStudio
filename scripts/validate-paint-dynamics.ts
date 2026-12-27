// Headless validation of the paint-dynamics MyPaint bridge and the export
// persona quick menu. toMyPaintFormat maps AdvancedBrushSettings into the
// MyPaint brush record (speed = 1/spacing, symmetry.type '-' -> '_', logs of
// radius/hardness/opacity/random); exportMyPaintBrush JSON-stringifies it;
// getQuickExportMenu filters a fixed persona list to those that exist.
import assert from 'node:assert/strict'
import { getQuickExportMenu } from '../src/editor/plugins/gimp-export-personas'
import { toMyPaintFormat, exportMyPaintBrush, loadMyPaintBrush, DEFAULT_MYPAINT_SETTINGS } from '../src/editor/plugins/gimp-paint-dynamics'
import type { AdvancedBrushSettings } from '../src/editor/plugins/gimp-paint-dynamics'

// getQuickExportMenu keeps only the menu entries whose persona id is present.
{
  const menu = getQuickExportMenu([{ id: 'web-standard' }, { id: 'instagram-post' }] as never)
  assert.deepStrictEqual(menu.map(m => m.personaId), ['web-standard', 'instagram-post'], 'only existing personas')
  assert.strictEqual(menu[0].shortcut, 'Ctrl+E', 'web-standard shortcut')
  assert.strictEqual(getQuickExportMenu([]).length, 0, 'no personas yields an empty menu')
}

// toMyPaintFormat: speed = 1/spacing, eraser flag, symmetry '-' -> '_', logs.
{
  const settings = {
    radius: 10, hardness: 0.5, opacity: 0.8, spacing: 0.25, dabShape: 'circle',
    dynamics: { jitter: { random: 0.3 } },
    smudge: { length: 2, strength: 0.5 },
    eraser: { mode: 'eraser' },
    symmetry: { type: 'mirror-x', centerX: 100, centerY: 200, segments: 4 },
    color: { hueJitter: 5, saturationJitter: 10, brightnessJitter: 15, purityJitter: 20, foregroundBackground: 0 },
  } as unknown as AdvancedBrushSettings
  const m = toMyPaintFormat(settings)
  assert.strictEqual(m.speed, 4, 'speed is 1/spacing')
  assert.strictEqual(m.eraser, true, 'eraser mode sets the flag')
  assert.strictEqual(m.symmetry_mode, 'mirror_x', 'symmetry type dash becomes underscore')
  assert.strictEqual(m.symmetry_segments, 4, 'symmetry segments pass through')
  assert.ok(Math.abs(m.radius_log - Math.log(10)) < 1e-9, 'radius_log is log(radius)')
  assert.strictEqual(m.random, 0.3, 'random passes through')
}

// exportMyPaintBrush serializes the record as pretty JSON.
{
  const json = exportMyPaintBrush({ radius: 3, hardness: 0.5, opacity: 1, speed: 2, e: 1, random: 0, radius_log: 0, hardness_log: 0, opacity_log: 0, speed_log: 0, e_log: 0, random_log: 0, smudge_length: 0, smudge_strength: 0, smudge_color: 0, eraser: false, color_hue: 0, color_saturation: 1, color_value: 1 } as never)
  assert.ok(json.includes('\n'), 'export is pretty-printed')
  assert.deepStrictEqual(JSON.parse(json).radius, 3, 'export round-trips the record')
}


// loadMyPaintBrush merges parsed JSON over the defaults; export/load round-trip.
{
  const partial = await loadMyPaintBrush(JSON.stringify({ radius: 42, hardness: 0.25 }))
  assert.strictEqual(partial.radius, 42, 'partial radius wins')
  assert.strictEqual(partial.hardness, 0.25, 'partial hardness wins')
  assert.strictEqual(partial.opacity, DEFAULT_MYPAINT_SETTINGS.opacity, 'missing keys fall back to defaults')
  const full = { ...DEFAULT_MYPAINT_SETTINGS, radius: 7, speed: 2 }
  assert.deepStrictEqual(await loadMyPaintBrush(exportMyPaintBrush(full)), full, 'export/load round-trips a full record')
  await assert.rejects(loadMyPaintBrush('{not json'), SyntaxError, 'invalid JSON rejects')
}
console.log('paint-dynamics: getQuickExportMenu persona filter, toMyPaintFormat mapping, exportMyPaintBrush JSON and loadMyPaintBrush merge/round-trip verified.')