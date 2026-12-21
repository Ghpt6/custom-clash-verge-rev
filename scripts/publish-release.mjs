import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { planFile, readJson, root, run, versionFile } from './lib/project.mjs'
import { readVersion } from './lib/release.mjs'

function git(...args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
}

function gh(...args) {
  return execFileSync('gh', [...args, '--repo', process.env.GITHUB_REPOSITORY], {
    cwd: root, encoding: 'utf8',
  }).trim()
}

async function prepareInstaller(name) {
  const dir = join(root, 'artifacts/nsis')
  const files = readdirSync(dir, { withFileTypes: true })
  if (files.length !== 1 || !files[0].isFile() || !files[0].name.endsWith('_x64-setup.exe')) {
    throw new Error('需要且仅接受一个 Windows x64 NSIS 安装包')
  }
  const installer = join(dir, name)
  renameSync(join(dir, files[0].name), installer)
  const hash = createHash('sha256')
  let empty = true
  for await (const chunk of createReadStream(installer)) {
    if (empty && chunk.toString('ascii', 0, 2) !== 'MZ') throw new Error('安装包缺少 Windows 可执行文件头')
    empty = false
    hash.update(chunk)
  }
  if (empty) throw new Error('安装包为空')
  writeFileSync(installer + '.sha256', `${hash.digest('hex')}  ${name}\n`)
  return installer
}

function verifyExistingRelease(version, name) {
  // A previous run may have published successfully but failed to push version.json.
  const tag = version.releaseTag
  const release = JSON.parse(gh('release', 'view', tag, '--json', 'tagName,isDraft,isPrerelease,assets'))
  const assets = release.assets.filter(asset => asset.state === 'uploaded' && asset.size > 0)
  if (release.tagName !== tag || release.isDraft || release.isPrerelease ||
      ![name, name + '.sha256', 'version.json'].every(file => assets.some(asset => asset.name === file))) {
    throw new Error(`${tag} 已存在，但发布状态或附件不完整，请人工检查`)
  }
  const manifest = gh('release', 'download', tag, '--pattern', 'version.json', '--output', '-')
  if (!isDeepStrictEqual(JSON.parse(manifest), version)) {
    throw new Error(`${tag} 的版本记录与本次构建不一致，拒绝覆盖`)
  }
}

await run({}, async () => {
  const { GITHUB_ACTIONS, GITHUB_REF, GITHUB_REPOSITORY, GH_TOKEN } = process.env
  if (GITHUB_ACTIONS !== 'true' || !GITHUB_REF?.startsWith('refs/heads/') || !GITHUB_REPOSITORY || !GH_TOKEN) {
    throw new Error('请通过 GitHub Actions 发布')
  }
  const version = readVersion()
  const plan = readJson(planFile)
  if (!plan.shouldBuild || !isDeepStrictEqual(plan.next, version)) {
    throw new Error('待提交的版本记录与构建计划不一致')
  }
  const { releaseTag, upstreamVersion, upstreamCommit } = version
  const name = `Clash.Verge_${releaseTag}_x64-setup.exe`
  const source = git('rev-parse', 'HEAD')
  const tagRef = `refs/tags/${releaseTag}`
  const refs = git('ls-remote', '--refs', 'origin', GITHUB_REF, tagRef).split('\n')
  if (!refs.includes(`${source}\t${GITHUB_REF}`)) {
    throw new Error('构建期间默认分支已变化，请基于最新提交重新运行工作流')
  }

  git('-c', 'user.name=github-actions[bot]', '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com',
    'commit', '--only', '-m', `chore: record ${releaseTag}`, '--', 'version.json')
  const existing = refs.some(line => line.endsWith('\t' + tagRef))
  if (existing) {
    verifyExistingRelease(version, name)
  } else {
    const installer = await prepareInstaller(name)
    const notes = [
      `非官方构建。基于 [Clash Verge Rev ${upstreamVersion} 源码](https://github.com/clash-verge-rev/clash-verge-rev/tree/${upstreamCommit})（[GPL-3.0](https://github.com/clash-verge-rev/clash-verge-rev/blob/${upstreamCommit}/LICENSE)）和[本次构建配置及脚本](https://github.com/${GITHUB_REPOSITORY}/tree/${source})。`,
      `Windows x64 NSIS 安装包未签名。请从[定制版最新发布页](https://github.com/${GITHUB_REPOSITORY}/releases/latest)手动下载并安装更新。运行官方安装包或通过第三方包管理器升级仍可能覆盖定制内容。`,
      '请使用同名 .sha256 文件校验安装包。version.json 包含上游提交、补丁和构建配置的哈希。',
    ].join('\n\n')
    // gh creates a draft and uploads all assets before making the release public.
    gh('release', 'create', releaseTag, '--target', source, '--latest',
      '--title', `Clash Verge Rev ${releaseTag}`, '--notes', notes, installer, installer + '.sha256', versionFile)
  }
  git('push', 'origin', `HEAD:${GITHUB_REF}`)
  return { releaseTag, recovered: existing, url: `https://github.com/${GITHUB_REPOSITORY}/releases/tag/${releaseTag}` }
})
