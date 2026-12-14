// ============================================================
// Chay's Photo Studio — command registry foundation (TASK 21)
//
// One typed registry for every engine-op / dialog-op / preference
// command exposed through menus, the command palette, the CLI and
// the JSON control channel.
//
// History: mutating engine ops already record their own undo step via
// engine.pushHistory(...) (see engine.ts). The dispatcher defers to
// them — it runs the command and never re-records history, so there
// is no double-recording. Commands that open a dialog or toggle a
// store preference are non-mutating and touch no history.
// ============================================================

export interface Command {
  id: string
  title: string
  category: string
  shortcut?: string | (() => string)
  available?(): boolean
  run(): void | Promise<void>
}

export interface CommandResult {
  ok: boolean
  command?: Command
  reason?: string
  error?: unknown
}

export class CommandRegistry {
  private readonly commands = new Map<string, Command>()

  register(cmd: Command): void {
    this.commands.set(cmd.id, cmd)
  }

  registerMany(cmds: Command[]): void {
    for (const cmd of cmds) this.register(cmd)
  }

  has(id: string): boolean {
    return this.commands.has(id)
  }

  get(id: string): Command | undefined {
    return this.commands.get(id)
  }

  list(): Command[] {
    return [...this.commands.values()]
  }

  listByCategory(): Map<string, Command[]> {
    const out = new Map<string, Command[]>()
    for (const cmd of this.list()) {
      const bucket = out.get(cmd.category) ?? []
      bucket.push(cmd)
      out.set(cmd.category, bucket)
    }
    return out
  }

  categories(): string[] {
    return [...new Set(this.list().map(c => c.category))]
  }

  async execute(id: string): Promise<CommandResult> {
    const cmd = this.get(id)
    if (!cmd) {
      return { ok: false, reason: 'not-found' }
    }
    if (cmd.available && !cmd.available()) {
      return { ok: false, command: cmd, reason: 'unavailable' }
    }
    try {
      const out = cmd.run()
      if (out && typeof (out as { then?: unknown }).then === 'function') {
        await out
      }
      return { ok: true, command: cmd }
    } catch (err) {
      return {
        ok: false,
        command: cmd,
        reason: err instanceof Error ? err.message : String(err),
        error: err,
      }
    }
  }
}

export const commands = new CommandRegistry()

export const execute = (id: string) => commands.execute(id)

