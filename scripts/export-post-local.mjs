// Local stand-in for scripts/export-webapp.mjs step 7 (plugin flavor):
// fold build/export-src/out into build/webapp-export.
import fs from "node:fs"
import path from "node:path"

const ROOT = path.resolve(import.meta.dirname, "..")
const OUT_PLUGIN = path.join(ROOT, "build/webapp-export")
const src = path.join(ROOT, "build/export-src/out")
if (!fs.existsSync(src)) { console.error("export-post: missing build/export-src/out"); process.exit(1) }
fs.rmSync(OUT_PLUGIN, { recursive: true, force: true })
fs.cpSync(src, OUT_PLUGIN, { recursive: true })
const count = fs.readdirSync(OUT_PLUGIN).length
console.log(`export-post: build/webapp-export refreshed (${count} top-level entries)`)