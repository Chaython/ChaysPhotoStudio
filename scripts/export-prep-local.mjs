// Local stand-in for scripts/export-webapp.mjs (plugin flavor) steps 1-5.
// The original spawns bunx (blocked in sandboxed environments); this prep
// only does fs work, then the caller runs the next build directly.
import fs from "node:fs"
import path from "node:path"

const ROOT = path.resolve(import.meta.dirname, "..")
const COPY = path.join(ROOT, "build/export-src")
const SKIP = new Set(["node_modules", ".next", "build", "dist", ".git", "db", ".turbo", "dev.log", "server.log", "worklog.md", "next-env.d.ts", "bun.lock"])

function copyTree(from, to) {
  fs.mkdirSync(to, { recursive: true })
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue
    const s = path.join(from, entry.name)
    const d = path.join(to, entry.name)
    if (entry.isDirectory()) copyTree(s, d)
    else if (entry.isFile()) fs.copyFileSync(s, d)
  }
}

fs.rmSync(COPY, { recursive: true, force: true })
copyTree(ROOT, COPY)
fs.rmSync(path.join(COPY, "src/app/api"), { recursive: true, force: true })
for (const f of fs.readdirSync(path.join(COPY, "public"))) {
  if (/^chays-photo-studio-.*-project\.zip$/.test(f)) fs.rmSync(path.join(COPY, "public", f), { force: true })
}
const nm = path.join(COPY, "node_modules")
if (!fs.existsSync(nm)) fs.symlinkSync(path.join(ROOT, "node_modules"), nm, "junction")
const pkgPath = path.join(COPY, "package.json")
const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"))
delete pkg.scripts.postinstall
pkg.scripts.build = "next build"
fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n")
console.log("export-prep: source copy ready at build/export-src")