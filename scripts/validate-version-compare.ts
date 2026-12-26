// Headless validation of the semver helpers in src/editor/update-check.ts
// (compareVersions / compareCoreVersions). The package.json import is fine
// headlessly; these functions are pure string logic.
import assert from 'node:assert/strict'
import { compareVersions, compareCoreVersions } from '../src/editor/update-check'

// Core x.y.z precedence.
assert.strictEqual(compareVersions('1.0.0', '1.0.1'), -1, 'patch less')
assert.strictEqual(compareVersions('1.0.1', '1.0.0'), 1, 'patch greater')
assert.strictEqual(compareVersions('2.0.0', '1.9.9'), 1, 'minor/major dominate')
assert.strictEqual(compareVersions('1.0.0', '1.0.0'), 0, 'equal')
assert.strictEqual(compareVersions('v1.2.3', '1.2.3'), 0, 'a leading v is ignored')

// A stable release sorts above every prerelease of the same core.
assert.strictEqual(compareVersions('1.0.0', '1.0.0-beta'), 1, 'stable above prerelease')
assert.strictEqual(compareVersions('1.0.0-beta', '1.0.0'), -1, 'prerelease below stable')

// Prerelease identifiers: alphanumeric sorts lexically, numeric sorts numerically.
assert.strictEqual(compareVersions('1.0.0-beta', '1.0.0-alpha'), 1, 'beta above alpha')
assert.strictEqual(compareVersions('1.0.0-beta.9', '1.0.0-beta.10'), -1, 'numeric identifiers sort numerically')

// Unparseable input yields null.
assert.strictEqual(compareVersions('1.0.0', 'nope'), null, 'bad input is null')

// compareCoreVersions ignores any prerelease suffix.
assert.strictEqual(compareCoreVersions('1.2.3-beta', '1.2.3'), 0, 'core compare ignores prerelease')
assert.strictEqual(compareCoreVersions('1.2.3', '1.2.4'), -1, 'core patch less')
assert.strictEqual(compareCoreVersions('x', '1.0.0'), null, 'bad core input is null')

console.log('version-compare: compareVersions core/prerelease precedence (stable>prerelease, lexical+numeric identifiers, v prefix, null on bad input) and compareCoreVersions verified.')