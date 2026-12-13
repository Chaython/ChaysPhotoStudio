# GUI verification evidence

Real-GUI validation for the workspace/tool-anchoring objective.

## How to run

**One command (recommended, on any unrestricted desktop):**

```
npm run gui:verify
```

`scripts/gui-verify-run.mjs` starts the standalone server if needed, launches
headless Edge/Chromium with CDP if needed, runs the harness below, prints the
report and cleans up (`--keep-open` to leave both running). In sandboxed
environments the browser step reports the named-pipe denial and exits 1.

**Manual steps:**

1. Serve the app (production standalone build):
   - `node scripts/post-build.mjs` after a `next build --webpack`
   - `node .next/standalone/server.js` with `PORT=3000 HOSTNAME=127.0.0.1`
2. Launch headless Edge with CDP (requires a sandbox that allows Chromium IPC):
   - `msedge --headless=new --no-sandbox --disable-gpu --remote-debugging-port=9222 --user-data-dir=<repo>\.edge-profile`
3. Run the harness:
   - `node scripts/gui-verify.mjs`

## What it checks

- Screenshot of every workspace home state (classic, photoshop, illustrator, gimp, fireworks, paint) and with a test document open — verifies tool anchoring consistency (toolbox rail vs Paint ribbon, docked/floated state per preset).
- Floating window: pin button present; pinning blocks a real CDP pointer drag (rect unchanged); unpinning restores dragging; pinned visual/aria state.
- Workspace locking: floatPanel rejected while panels locked.
- Context menu: opens on canvas right-click with a NON-move tool (brush), with menu items.
- `report.json` collects all scenario data + assertion results; PNGs are the vision-model input.

## Status

The DSH sandbox currently denies Chromium mojo IPC (Edge exits with Access denied on
named pipes) and intercepts the debug port, so screenshots cannot be captured from
inside the sandbox. Sandbox escalation approval for the Edge launch is pending.
Once a browser run succeeds, the PNGs in this folder feed the vision-model
consistency audit (blank space, marker sizes, anchoring across all six workspaces).