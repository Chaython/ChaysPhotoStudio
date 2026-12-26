// Headless validation of openSponsorsPage in src/editor/utils/open-sponsors.ts:
// the page opens through a window (Tauri invoke or window.open), so headlessly
// the call throws instead of silently doing nothing.
import assert from 'node:assert/strict'
import { openSponsorsPage } from '../src/editor/utils/open-sponsors'

assert.throws(() => openSponsorsPage(), /window/, 'openSponsorsPage needs a window headlessly')

console.log('open-sponsors: openSponsorsPage throws headlessly because it needs a window.')