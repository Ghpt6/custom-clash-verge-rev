import { readJson, versionFile } from './project.mjs'

const repository = 'clash-verge-rev/clash-verge-rev'

function versionParts(tag) {
  if (typeof tag !== 'string' || !/^v(0|[1-9]\d*)(\.(0|[1-9]\d*)){2}$/.test(tag)) {
    throw new Error(`不是正式版本标签：${tag}`)
  }
  return tag.slice(1).split('.').map(BigInt)
}

function validateCommit(sha) {
  if (typeof sha !== 'string' || !/^[a-f0-9]{40}$/.test(sha)) {
    throw new Error('upstreamCommit 必须是完整的 Git 提交 SHA')
  }
}

export function readVersion() {
  const version = readJson(versionFile)
  const { upstreamVersion, upstreamCommit, patchHash, buildHash, revision, releaseTag } = version
  versionParts(upstreamVersion)
  validateCommit(upstreamCommit)
  const initial = patchHash === 'replace' && buildHash === 'replace'
  if (!initial && ![patchHash, buildHash].every(hash => typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash))) {
    throw new Error('version.json 的 patchHash 或 buildHash 无效')
  }
  if (!Number.isSafeInteger(revision) || revision < 1 || releaseTag !== `${upstreamVersion}-custom-${revision}`) {
    throw new Error('version.json 的 revision 或 releaseTag 无效')
  }
  return version
}

export function hasUpdate(current, candidate) {
  const before = versionParts(current.upstreamVersion)
  const after = versionParts(candidate.upstreamVersion)
  validateCommit(candidate.upstreamCommit)
  for (let i = 0; i < before.length; i++) {
    if (after[i] > before[i]) return true
    if (after[i] < before[i]) throw new Error(`拒绝降级到 ${candidate.upstreamVersion}`)
  }
  if (candidate.upstreamCommit !== current.upstreamCommit) {
    throw new Error(`${current.upstreamVersion} 的提交与记录不一致，请人工核对上游标签`)
  }
  return false
}

async function github(path) {
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'custom-clash-verge-rev' }
  if (token) headers.Authorization = `Bearer ${token}`
  const response = await fetch(`https://api.github.com/repos/${repository}/${path}`, {
    headers,
    signal: AbortSignal.timeout(30_000),
  })
  if (!response.ok) {
    const hint = response.status === 403 || response.status === 429
      ? '，请检查 API 限额和 GITHUB_TOKEN'
      : ''
    throw new Error(`GitHub API ${path} 返回 HTTP ${response.status}${hint}`)
  }
  return response.json()
}

export async function latestRelease() {
  const release = await github('releases/latest')
  if (release.draft !== false || release.prerelease !== false) {
    throw new Error('GitHub 返回了草稿或预发布版本')
  }
  const upstreamVersion = release.tag_name
  versionParts(upstreamVersion)
  // target_commitish can be a branch, so resolve the tag itself.
  const { sha } = await github(`commits/refs/tags/${upstreamVersion}`)
  validateCommit(sha)
  return { upstreamVersion, upstreamCommit: sha }
}
