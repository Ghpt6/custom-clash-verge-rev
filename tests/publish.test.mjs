import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const tag = 'v2.6.0-custom-1'
const installer = `Clash.Verge_${tag}_x64-setup.exe`

function releaseFixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'verge release-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const repo = join(root, 'repo')
  const remote = join(root, 'origin.git')
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim()
  const run = (...args) => execFileSync(process.execPath, args, { cwd: repo, encoding: 'utf8' })
  cpSync(join(import.meta.dirname, '../scripts'), join(repo, 'scripts'), { recursive: true })
  git('init', '--quiet', '-b', 'main')
  git('config', 'user.name', 'Test')
  git('config', 'user.email', 'test@example.invalid')
  git('config', 'commit.gpgsign', 'false')
  git('config', 'core.autocrlf', 'false')
  git('init', '--bare', '--quiet', remote)
  git('remote', 'add', 'origin', remote)
  const previous = {
    upstreamVersion: 'v2.6.0', upstreamCommit: 'a'.repeat(40), revision: 1,
    patchHash: 'replace', buildHash: 'replace', releaseTag: tag,
  }
  writeFileSync(join(repo, 'version.json'), JSON.stringify(previous))
  git('add', 'version.json', 'scripts')
  git('commit', '-qm', 'fixture')
  git('push', '--quiet', 'origin', 'main')
  const source = git('rev-parse', 'HEAD')
  git('switch', '--quiet', '--detach', source)
  run('scripts/check-build.mjs', '--local', '--save')
  const next = JSON.parse(run('scripts/update-version.mjs', '--success'))
  const nsis = join(repo, 'artifacts/nsis')
  mkdirSync(nsis)
  const file = join(nsis, 'Clash Verge_2.6.0_x64-setup.exe')
  writeFileSync(file, 'MZmock')
  const remoteVersion = () => JSON.parse(git('--git-dir', remote, 'show', 'main:version.json'))

  // Exercise Git against a real local remote. Only the GitHub CLI is simulated.
  writeFileSync(join(repo, 'mock-gh.mjs'), `
    import cp from 'node:child_process'
    import { syncBuiltinESMExports } from 'node:module'
    import { readFileSync, writeFileSync } from 'node:fs'
    const original = cp.execFileSync
    cp.execFileSync = (command, args, options) => {
      if (command !== 'gh') return original(command, args, options)
      const [group, operation, tag] = args
      if (group !== 'release') throw new Error('unexpected gh command')
      if (operation === 'create') {
        if (process.env.MODE === 'fail') throw new Error('upload failed')
        writeFileSync('create.json', JSON.stringify(args))
        return ''
      }
      if (operation === 'view') {
        const name = 'Clash.Verge_' + tag + '_x64-setup.exe'
        const files = [name, name + '.sha256', 'version.json']
        return JSON.stringify({ tagName: tag, isDraft: false, isPrerelease: false,
          assets: files.map(name => ({ name, state: 'uploaded', size: 99 })) })
      }
      if (operation === 'download') {
        if (process.env.MODE === 'conflict') return '{}'
        return readFileSync('version.json', 'utf8')
      }
      throw new Error('unexpected release operation')
    }
    syncBuiltinESMExports()
  `)
  const publish = (mode = '') => spawnSync(process.execPath, [
    '--import', './mock-gh.mjs', 'scripts/publish-release.mjs',
  ], {
    cwd: repo, encoding: 'utf8',
    env: { ...process.env, MODE: mode, GITHUB_ACTIONS: 'true', GITHUB_REF: 'refs/heads/main',
      GITHUB_REPOSITORY: 'test/repo', GH_TOKEN: 'fake-token' },
  })
  return { git, repo, file, nsis, remoteVersion, previous, next, source, publish }
}

test('publishes the exact source, custom installer, SHA-256 and manifest before pushing the record', t => {
  const { repo, nsis, source, publish, remoteVersion, next } = releaseFixture(t)
  const result = publish()
  assert.equal(result.status, 0, result.stderr)
  assert.equal(JSON.parse(result.stdout).recovered, false)
  const args = JSON.parse(readFileSync(join(repo, 'create.json')))
  assert.deepEqual(args.slice(0, 5), ['release', 'create', tag, '--target', source])
  const notes = args[args.indexOf('--notes') + 1]
  assert.ok(notes.includes('https://github.com/test/repo/releases/latest'))
  assert.doesNotMatch(notes, /应用仍使用官方更新源/)
  assert.ok(args.includes(join(nsis, installer)))
  assert.ok(args.includes(join(nsis, installer + '.sha256')))
  assert.ok(args.includes(join(repo, 'version.json')))
  const hash = createHash('sha256').update('MZmock').digest('hex')
  assert.equal(readFileSync(join(nsis, installer + '.sha256'), 'utf8'), `${hash}  ${installer}\n`)
  assert.deepEqual(remoteVersion(), next)
})

test('upload failure leaves the remote version unchanged', t => {
  const { publish, remoteVersion, previous } = releaseFixture(t)
  const result = publish('fail')
  assert.equal(result.status, 1)
  assert.match(result.stderr, /upload failed/)
  assert.deepEqual(remoteVersion(), previous)
})

test('invalid installer is rejected before publication', t => {
  const { publish, remoteVersion, previous, file } = releaseFixture(t)
  writeFileSync(file, 'invalid')
  const result = publish()
  assert.equal(result.status, 1)
  assert.match(result.stderr, /可执行文件头/)
  assert.deepEqual(remoteVersion(), previous)
})

test('a moved default branch blocks a stale release', t => {
  const { git, publish, repo, previous, remoteVersion } = releaseFixture(t)
  git('commit', '--allow-empty', '-qm', 'new default branch tip')
  git('push', '--quiet', 'origin', 'HEAD:refs/heads/main')
  git('switch', '--quiet', '--detach', 'HEAD^')
  const result = publish()
  assert.equal(result.status, 1)
  assert.match(result.stderr, /默认分支已变化/)
  assert.throws(() => readFileSync(join(repo, 'create.json')), { code: 'ENOENT' })
  assert.deepEqual(remoteVersion(), previous)
})

for (const mode of ['recover', 'conflict']) {
  test(`existing release with a ${mode === 'recover' ? 'matching' : 'different'} manifest`, t => {
    const { git, publish, remoteVersion, previous, next, repo } = releaseFixture(t)
    git('push', '--quiet', 'origin', 'HEAD:refs/tags/' + tag)
    const result = publish(mode)
    if (mode === 'recover') {
      assert.equal(result.status, 0, result.stderr)
      assert.equal(JSON.parse(result.stdout).recovered, true)
      assert.deepEqual(remoteVersion(), next)
    } else {
      assert.equal(result.status, 1)
      assert.match(result.stderr, /拒绝覆盖/)
      assert.deepEqual(remoteVersion(), previous)
    }
    assert.throws(() => readFileSync(join(repo, 'create.json')), { code: 'ENOENT' })
  })
}
