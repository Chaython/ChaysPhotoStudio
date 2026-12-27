// Pure Fireworks page HTML output (parity row 107 follow-through — the
// "HTML/state wiring remains" gap). Generates one HTML document per page:
// each state becomes a positioned slice stack (first state visible, later
// states hidden behind data-state hooks for runtime rollover), slices placed
// by their bounds, all names/bounds HTML-escaped. Pure string building; no
// canvas.
import { escapeWebHtml } from '../web-assets'
import type { FireworksOutputPlan } from './fireworks-output-plan'

/** Build the HTML document for one page of a Fireworks output plan; null
 *  when pageIndex is out of range. Slice src is the slice name plus its
 *  format extension (jpeg -> jpg); bounds become absolute-position styles. */
export function buildFireworksPageHtml(plan: FireworksOutputPlan, pageIndex: number): string | null {
  if (!Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex >= plan.pages.length) return null
  const page = plan.pages[pageIndex]
  const lines: string[] = [
    '<!DOCTYPE html>',
    '<html>',
    '<head>',
    `<title>${escapeWebHtml(page.name)}</title>`,
    '</head>',
    '<body>',
    `<main data-page="${escapeWebHtml(page.name)}">`,
  ]
  page.states.forEach((state, stateIndex) => {
    const visible = stateIndex === 0
    lines.push(`  <section data-state="${escapeWebHtml(state.name)}"${visible ? '' : ' hidden'}>`)
    for (const slice of state.slices) {
      const ext = slice.format === 'jpeg' ? 'jpg' : slice.format
      lines.push(`    <img src="${escapeWebHtml(slice.name)}.${ext}" alt="${escapeWebHtml(slice.name)}" style="position:absolute;left:${slice.x}px;top:${slice.y}px;width:${slice.width}px;height:${slice.height}px">`)
    }
    lines.push('  </section>')
  })
  lines.push('    </main>', '</body>', '</html>', '')
  return lines.join('\n')
}
