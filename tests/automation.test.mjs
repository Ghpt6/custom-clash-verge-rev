import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'custom verge test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  cpSync(join(import.meta.dirname, '../scripts'), join(dir, 'scripts'), { recursive: true })
  const write = (path, content) => writeFileSync(join(dir, path), content)
  const read = path => readFileSync(join(dir, path), 'utf8')
  const version = {
    upstreamVersion: 'v2.6.0', upstreamCommit: 'a'.repeat(40),
    patchHash: 'replace', buildHash: 'replace', revision: 1, releaseTag: 'v2.6.0-custom-1',
  }
  write('version.json', JSON.stringify(version))
  const invoke = (script, args, mock) => {
    const options = mock ? ['--import', './github.mjs'] : []
    if (mock) write('github.mjs', `
      import assert from 'node:assert/strict'
      const { tag, sha, draft = false, prerelease = false, status = 200 } = ${JSON.stringify(mock)}
      const base = 'https://api.github.com/repos/clash-verge-rev/clash-verge-rev/'
      globalThis.fetch = async (url, { headers }) => {
        assert.equal(headers.Authorization, 'Bearer test-token')
        if (url === base + 'releases/latest') {
          return Response.json({ tag_name: tag, target_commitish: 'main', draft, prerelease }, { status })
        }
        assert.equal(url, base + 'commits/refs/tags/' + tag)
        return Response.json({ sha })
      }
    `)
    return spawnSync(process.execPath, [...options, `scripts/${script}.mjs`, ...args], {
      cwd: dir, encoding: 'utf8', env: { ...process.env, GITHUB_TOKEN: 'test-token' },
    })
  }
  const run = (script, args = [], mock) => {
    const result = invoke(script, args, mock)
    assert.equal(result.status, 0, result.stderr)
    return JSON.parse(result.stdout)
  }
  const fail = (script, args, pattern, mock) => {
    const result = invoke(script, args, mock)
    assert.equal(result.status, 1, result.stdout)
    assert.match(result.stderr, pattern)
  }
  return { dir, write, read, run, fail, version }
}

test('first build, success gate, no-op, forced rebuild and stale plans', t => {
  const { run, fail, read, write, version } = fixture(t)
  const first = run('check-build', ['--local', '--save'])
  assert.equal(first.shouldBuild, true)
  assert.deepEqual(first.reasons, ['initial'])
  assert.equal(first.next.releaseTag, 'v2.6.0-custom-1')
  fail('update-version', [], /--success/)
  assert.deepEqual(JSON.parse(read('version.json')), version)
  assert.deepEqual(run('update-version', ['--success']), first.next)
  fail('update-version', ['--success'], /计划已失效/)
  assert.equal(run('check-build', ['--local', '--save']).shouldBuild, false)
  fail('update-version', ['--success'], /无需构建/)
  const forced = run('check-build', ['--local', '--force', '--save'])
  assert.deepEqual(forced.reasons, ['force'])
  assert.equal(forced.next.releaseTag, 'v2.6.0-custom-2')
  write('scripts/extra.mjs', '// build changed')
  fail('update-version', ['--success'], /计划已失效/)
  assert.deepEqual(JSON.parse(read('version.json')), first.next)
})

test('hashes distinguish names, patch content and build inputs, excluding unrelated files', t => {
  const { dir, write, run } = fixture(t)
  const empty = run('compute-hash')
  assert.equal(empty.patchHash, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
  run('check-build', ['--local', '--save'])
  run('update-version', ['--success'])
  mkdirSync(join(dir, 'patches'))
  write('patches/notes.md', 'ignored')
  write('README.md', 'ignored')
  assert.deepEqual(run('compute-hash'), empty)
  write('patches/b.patch', 'b')
  write('patches/a.patch', 'a')
  const hashes = run('compute-hash')
  assert.notEqual(hashes.patchHash, empty.patchHash)
  assert.equal(hashes.buildHash, empty.buildHash)
  assert.deepEqual(run('check-build', ['--local']).reasons, ['patch'])
  renameSync(join(dir, 'patches/b.patch'), join(dir, 'patches/c.patch'))
  const renamed = run('compute-hash')
  assert.notEqual(renamed.patchHash, hashes.patchHash)
  write('patches/c.patch', 'other')
  assert.notEqual(run('compute-hash').patchHash, renamed.patchHash)
  mkdirSync(join(dir, '.github/workflows'), { recursive: true })
  write('.github/workflows/build.yml', 'name: build')
  const plan = run('check-build', ['--local', '--force'])
  assert.deepEqual(plan.reasons, ['patch', 'build', 'force'])
  assert.equal(plan.next.revision, 2)
})

test('GitHub release lookup pins the tag commit and resets the revision on upgrade', t => {
  const { run, fail, write, version } = fixture(t)
  const same = { tag: 'v2.6.0', sha: version.upstreamCommit }
  assert.equal(run('check-update', [], same).hasUpdate, false)
  const newer = { tag: 'v2.10.0', sha: 'b'.repeat(40) }
  write('version.json', JSON.stringify({
    ...version, ...run('compute-hash'), revision: 7, releaseTag: 'v2.6.0-custom-7',
  }))
  const plan = run('check-build', ['--save'], newer)
  assert.deepEqual(plan.reasons, ['upstream'])
  assert.equal(plan.next.releaseTag, 'v2.10.0-custom-1')
  assert.equal(plan.next.upstreamCommit, newer.sha)
  assert.deepEqual(run('update-version', ['--success']), plan.next)
  fail('check-build', [], /拒绝降级/, same)
  fail('check-build', [], /不一致/, { ...newer, sha: 'c'.repeat(40) })
  fail('check-update', [], /预发布/, { ...newer, prerelease: true })
  fail('check-update', [], /草稿/, { ...newer, draft: true })
  fail('check-update', [], /正式版本/, { ...newer, tag: 'v2.11.0-rc' })
  fail('check-update', [], /提交 SHA/, { ...newer, sha: 'main' })
  run('check-build', ['--force', '--save'], newer)
  fail('check-build', ['--save'], /HTTP 403/, { status: 403 })
  fail('update-version', ['--success'], /缺少构建计划/)
})

function roundTrip(t, autocrlf) {
  const { dir, write, read, run, fail, version } = fixture(t)
  const repo = join(dir, 'upstream')
  mkdirSync(repo)
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim()
  git('init', '--quiet')
  git('config', 'user.name', 'Test')
  git('config', 'user.email', 'test@example.invalid')
  git('config', 'commit.gpgsign', 'false')
  git('config', 'core.autocrlf', autocrlf)
  const eol = autocrlf === 'true' ? '\r\n' : '\n'
  write('upstream/file.txt', 'base' + eol)
  git('add', 'file.txt')
  git('commit', '-qm', 'base')
  const base = git('rev-parse', 'HEAD')
  write('version.json', JSON.stringify({ ...version, upstreamCommit: base }))
  const first = ['--name', '0001-first.patch']
  const second = ['--name', '0002-second.patch', '--base', 'HEAD']
  fail('generate-patch', first, /没有改动/)
  write('upstream/file.txt', 'first' + eol)
  git('commit', '-qam', 'first')
  run('generate-patch', first)
  fail('generate-patch', first, /已存在/)
  write('upstream/file.txt', 'second' + eol)
  const binary = Buffer.from([0, 255, 42, 0, 10, 13])
  write('upstream/image.bin', binary)
  fail('generate-patch', second, /git add/)
  git('add', 'image.bin')
  run('generate-patch', second)
  git('add', 'file.txt')
  const expected = git('write-tree')
  git('commit', '-qm', 'second')
  fail('apply-patches', [], /请先检出/)
  git('switch', '--quiet', '--detach', base)
  write('upstream/extra.txt', 'keep')
  fail('apply-patches', [], /未跟踪/)
  rmSync(join(repo, 'extra.txt'))
  const patch = read('patches/0002-second.patch')
  write('patches/0002-second.patch', patch.replace('-first', '-conflict'))
  fail('apply-patches', [], /0002-second.patch/)
  assert.equal(git('status', '--porcelain'), '')
  assert.equal(read('upstream/file.txt'), 'base' + eol)
  write('patches/0002-second.patch', patch)
  run('check-build', ['--local', '--save'])
  const check = run('apply-patches', ['--plan', '--check'])
  assert.deepEqual(check.patches, ['patches/0001-first.patch', 'patches/0002-second.patch'])
  assert.equal(git('status', '--porcelain'), '')
  run('apply-patches', ['--plan'])
  assert.equal(git('write-tree'), expected)
  assert.equal(read('upstream/file.txt'), 'second' + eol)
  assert.deepEqual(readFileSync(join(repo, 'image.bin')), binary)
}

test('dependent text and binary patches round-trip without partial changes on conflict', t => roundTrip(t, 'false'))
test('patch series survive automatic CRLF conversion on checkout', t => roundTrip(t, 'true'))
