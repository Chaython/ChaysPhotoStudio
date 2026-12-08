// TS source loader for Node 26: resolves extensionless imports to .ts files.
// Used via: node --import ./scripts/runner.mjs --experimental-strip-types script.ts
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

// Bun (and webpack, which builds the app) lets source files import JSON
// without an import attribute. Node validates attributes in its default load
// hook, so supply the JSON module ourselves to keep validators runnable.
export async function load(url, context, nextLoad) {
  if (url.endsWith('.json')) {
    try {
      const source = await readFile(fileURLToPath(url), 'utf8')
      return { format: 'json', source, shortCircuit: true }
    } catch {
      // Let Node report missing or unreadable modules.
    }
  }
  return nextLoad(url, context)
}

export async function resolve(specifier, context, nextResolve) {
  if (typeof specifier === 'string' && (specifier.startsWith('./') || specifier.startsWith('../'))) {
    const extensions = ['.ts', '.tsx', '.mjs', '.js', '.json']
    for (const ext of extensions) {
      try {
        return await nextResolve(specifier + ext, context)
      } catch {
        // try next extension
      }
    }
    // Bun resolves an extensionless directory import to its index file; Node
    // does not.  Validators run on both, so mirror Bun's behaviour here.
    for (const ext of extensions) {
      try {
        return await nextResolve(`${specifier}/index${ext}`, context)
      } catch {
        // try next extension
      }
    }
  }
  return nextResolve(specifier, context)
}
