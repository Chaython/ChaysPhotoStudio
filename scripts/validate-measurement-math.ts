// Headless validation of MeasurementToolManager pure measurement math — unit
// scales, distance/angle/area/perimeter, formatting and JSON/CSV export/import.
// The UI (createMeasurementUI) and canvas rendering are skipped.
import assert from 'node:assert/strict'
import { MeasurementToolManager } from '../src/editor/plugins/gimp-measurement-tools'

const eq = (actual: number, expected: number, note?: string) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${note ?? 'value'}: expected ${expected}, got ${actual}`)

// Unit scales at 300 dpi: one unit converts back to exactly one scale.
{
  const m = new MeasurementToolManager()
  m.setDpi(300)
  const units: Array<['px' | 'in' | 'cm' | 'mm' | 'pt' | 'pc', number]> = [
    ['px', 1], ['in', 300], ['cm', 300 / 2.54], ['mm', 300 / 25.4], ['pt', 300 / 72], ['pc', 300 / 6],
  ]
  for (const [unit, scale] of units) {
    m.setUnit(unit)
    eq(m.pixelsToUnit(scale), 1, `${unit} round-trip`)
    eq(m.unitToPixels(2), 2 * scale, `${unit} to pixels`)
  }
}

// Distance and angle math.
{
  const m = new MeasurementToolManager()
  const d = m.measureDistance({ x: 0, y: 0 }, { x: 3, y: 4 })
  eq(d.value, 5)
  assert.equal(d.unit, 'px')
  assert.equal(d.label, 'Distance: 5.00 px')
  const a = m.measureAngle({ x: 1, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 1 })
  eq(a.value, 90)
  assert.equal(a.unit, 'deg')
}

// Shoelace area and perimeter; degenerate inputs throw.
{
  const m = new MeasurementToolManager()
  const sq = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }]
  const area = m.measureArea(sq)
  eq(area.value, 12)
  assert.equal(area.unit, 'px²')
  const per = m.measurePerimeter(sq)
  eq(per.value, 14)
  assert.throws(() => m.measureArea([{ x: 0, y: 0 }, { x: 1, y: 1 }]), /At least 3 points/)
  assert.throws(() => m.measurePerimeter([{ x: 0, y: 0 }]), /At least 2 points/)
}

// Area converts to squared units (20x20 px at 72 dpi is 400/72^2 in^2).
{
  const m = new MeasurementToolManager()
  m.setDpi(72)
  m.setUnit('in')
  const area = m.measureArea([{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 20 }, { x: 0, y: 20 }])
  eq(area.value, 400 / (72 * 72))
}

// Formatting honours the decimal setting.
{
  const m = new MeasurementToolManager()
  m.setOptions({ decimals: 3 })
  assert.equal(m.formatValue(1.23456), '1.235 px')
  assert.equal(m.formatAngle(Math.PI / 2), '90.000°')
}

// JSON round-trip preserves measurements; bad JSON is rejected.
{
  const m = new MeasurementToolManager()
  m.measureDistance({ x: 0, y: 0 }, { x: 3, y: 4 })
  const json = m.exportMeasurements()
  const m2 = new MeasurementToolManager()
  assert.equal(m2.importMeasurements(json), true)
  assert.equal(m2.getMeasurements().length, 1)
  eq(m2.getMeasurements()[0].value, 5)
  assert.equal(m2.importMeasurements('{not json'), false)
}

// CSV export lists the header plus one row per measurement.
{
  const m = new MeasurementToolManager()
  m.measureDistance({ x: 0, y: 0 }, { x: 3, y: 4 })
  const lines = m.exportCSV().trim().split('\n')
  assert.equal(lines.length, 2)
  assert.equal(lines[0], 'Type,Label,Value,Unit,Points')
  assert.match(lines[1], /^"distance","Distance: 5\.00 px",5,"px","\(0,0\); \(3,4\)"/)
}

// snapPoint is currently an identity placeholder.
{
  const m = new MeasurementToolManager()
  assert.deepStrictEqual(m.snapPoint(12.5, 7.25), { x: 12.5, y: 7.25 })
}

console.log('Measurement math: unit scales, distance/angle/area/perimeter, formatting, JSON/CSV export and import verified.')