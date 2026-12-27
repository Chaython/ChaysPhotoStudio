// Pure scene-timeline management (parity line 210 — "scene management").
// Builds a cumulative-start timeline from scene durations and resolves the
// active scene and its normalised progress at any global time. Pure data;
// no canvas, no audio decoding.

export interface Scene { id: string; duration: number }

export interface SceneTimeline {
  scenes: Scene[]
  starts: number[]
  totalDuration: number
}

/** Build a timeline from ordered scene durations; null for an empty list or
 *  any non-positive/non-finite duration. */
export function buildSceneTimeline(scenes: ReadonlyArray<Scene>): SceneTimeline | null {
  if (scenes.length === 0) return null
  if (!scenes.every(s => Number.isFinite(s.duration) && s.duration > 0)) return null
  const starts: number[] = []
  let acc = 0
  for (const s of scenes) { starts.push(acc); acc += s.duration }
  return { scenes: scenes.map(s => ({ ...s })), starts, totalDuration: acc }
}

/** Index of the scene active at `time`; clamped to the first/last scene for
 *  out-of-range or non-finite times. */
export function activeSceneIndex(tl: SceneTimeline, time: number): number {
  if (!Number.isFinite(time) || time < 0) return 0
  if (time >= tl.totalDuration) return tl.scenes.length - 1
  for (let i = 0; i < tl.scenes.length; i++) {
    if (time < tl.starts[i] + tl.scenes[i].duration) return i
  }
  return tl.scenes.length - 1
}

/** Normalised progress (0..1) within the scene active at `time`. */
export function sceneProgress(tl: SceneTimeline, time: number): number {
  const i = activeSceneIndex(tl, time)
  const dur = tl.scenes[i].duration
  if (dur <= 0) return 1
  return Math.max(0, Math.min(1, (time - tl.starts[i]) / dur))
}
