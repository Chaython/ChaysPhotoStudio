import assert from 'node:assert/strict'
import { checkForReleases, compareCoreVersions, compareVersions, currentVersion, detectUpdateChannel, getUpdateState, getUpdateTier, setUpdateTier, subscribeUpdateState } from '../src/editor/update-check'

assert.match(currentVersion, /^\d+\.\d+\.\d+$/)
assert.equal(compareCoreVersions('v1.3.1-beta.1009', '1.3.1'), 0)
assert.equal(compareCoreVersions('v1.3.0-b99', '1.3.0'), 0)
assert.equal(compareCoreVersions('1.2.9', '1.3.0'), -1)
assert.equal(compareCoreVersions('invalid', '1.3.0'), null)

assert.equal(compareVersions('v1.3.1-beta.1009', '1.3.0'), 1)
assert.equal(compareVersions('1.3.1-beta.1009', '1.3.1-beta.1010'), -1)
assert.equal(compareVersions('1.3.1-beta.1010', '1.3.1-beta.1009'), 1)
assert.equal(compareVersions('1.3.1', '1.3.1-beta.1010'), 1)
assert.equal(compareVersions('1.3.1-beta.1010', '1.3.1'), -1)
assert.equal(compareVersions('1.3.1-beta', '1.3.1-beta.1'), -1)
assert.equal(compareVersions('1.3.1-beta.2', '1.3.1-beta.10'), -1)
assert.equal(compareVersions('1.3.0', '1.3.0'), 0)
assert.equal(compareVersions('1.3.0+build.5', '1.3.0'), 0)
assert.equal(compareVersions('invalid', '1.3.0'), null)

const releases = [
  { draft: true, tag_name: 'v99.0.0', published_at: '2026-10-04T00:00:00Z' },
  { draft: false, tag_name: 'beta', prerelease: true, name: 'Beta channel (rolling)', published_at: '2026-10-03T00:00:00Z' },
  { draft: false, tag_name: 'v1.3.1-beta.1009', prerelease: true, name: 'Continuous Build', body: 'Changes', published_at: '2026-10-02T00:00:00Z' },
  { draft: false, tag_name: 'v1.3.0', prerelease: false, name: 'Stable', published_at: '2026-10-01T00:00:00Z' },
]

function fakeReleases() {
  let calls = 0
  const fetcher = (async (url: string) => {
    calls++
    assert.match(url, /^https:\/\/api\.github\.com\/repos\/Chaython\/ChaysPhotoStudio\/releases\?per_page=/)
    return new Response(JSON.stringify(releases), { status: 200 })
  }) as unknown as typeof fetch
  return { fetcher, calls: () => calls }
}

const stable = fakeReleases()
assert.equal(stable.calls(), 0, 'no startup network request should occur')
const stableInfo = await checkForReleases(stable.fetcher)
assert.equal(stable.calls(), 1)
assert.equal(stableInfo.tag, 'v1.3.0', 'stable clients must ignore prereleases and the rolling beta tag')
assert.equal(stableInfo.newerVersion, false)
assert.equal(stableInfo.sameVersionFamily, true)

const beta = fakeReleases()
const betaInfo = await checkForReleases(beta.fetcher, 'beta')
assert.equal(betaInfo.tag, 'v1.3.1-beta.1009', 'beta clients must ignore the non-semver rolling tag')
assert.equal(betaInfo.newerVersion, true)
assert.equal(betaInfo.notes, 'Changes')
assert.match(betaInfo.url, /^https:\/\/github\.com\/Chaython\/ChaysPhotoStudio\/releases\/tag\//)

const failedFetch = (async () => new Response('unavailable', { status: 503 })) as unknown as typeof fetch
await assert.rejects(() => checkForReleases(failedFetch), /HTTP 503/)
assert.equal(detectUpdateChannel(), 'unknown', 'server-side rendering must not assume a native update channel')
// Headless update state: unknown channel, stable tier, idle phase.
const initial = getUpdateState()
assert.equal(initial.channel, 'unknown', 'headless channel is unknown')
assert.equal(initial.tier, 'stable', 'headless tier is stable')
assert.equal(initial.phase, 'idle', 'headless phase is idle')
assert.equal(initial.automatic, false, 'no automatic updater headlessly')
assert.equal(getUpdateTier(), 'stable', 'getUpdateTier falls back to the stored stable tier')

// subscribeUpdateState fires immediately with the current state and unsubscribes.
{
  const seen: string[] = []
  const unsubscribe = subscribeUpdateState(next => seen.push(next.phase))
  assert.deepEqual(seen, ['idle'], 'a new subscriber is called immediately')
  assert.equal(typeof unsubscribe, 'function', 'unsubscribe is a function')
  unsubscribe()
  assert.deepEqual(seen, ['idle'], 'unsubscribing adds no further calls')
}

// setUpdateTier on the unknown headless channel: remembers the tier, stays idle.
{
  const beta = await setUpdateTier('beta')
  assert.equal(beta.tier, 'beta', 'the tier switches to beta')
  assert.equal(beta.phase, 'idle', 'the phase stays idle')
  assert.equal(beta.message, 'Automatic updates are unavailable in this runtime.', 'the unknown-channel message')
  assert.equal(getUpdateTier(), 'beta', 'the tier is remembered')
  const stable = await setUpdateTier('stable')
  assert.equal(stable.tier, 'stable', 'the tier switches back')
  assert.equal(getUpdateTier(), 'stable', 'the stable tier is remembered')
}

console.log('Release checker selects unique beta prereleases, keeps stable clients on stable, handles offline/API failures, exposes the headless update state/subscription, and round-trips setUpdateTier.')
