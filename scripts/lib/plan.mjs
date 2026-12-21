import { existsSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { computeHashes } from './inputs.mjs'
import { planFile, readJson } from './project.mjs'
import { hasUpdate, readVersion } from './release.mjs'

export function createPlan(previous, release, force) {
  const updated = hasUpdate(previous, release)
  const initial = previous.patchHash === 'replace'
  const { patchHash, buildHash } = computeHashes()
  const reasons = []
  if (initial) reasons.push('initial')
  if (updated) reasons.push('upstream')
  if (!initial && patchHash !== previous.patchHash) reasons.push('patch')
  if (!initial && buildHash !== previous.buildHash) reasons.push('build')
  if (force) reasons.push('force')

  const shouldBuild = reasons.length > 0
  const { upstreamVersion, upstreamCommit } = release
  let revision = previous.revision
  if (updated) revision = 1
  else if (!initial && shouldBuild) revision++
  if (!Number.isSafeInteger(revision)) throw new Error('revision 超出有效范围')
  const releaseTag = `${upstreamVersion}-custom-${revision}`
  const next = { upstreamVersion, upstreamCommit, patchHash, buildHash, revision, releaseTag }
  return { shouldBuild, reasons, previous, next }
}

export function readBuildPlan() {
  if (!existsSync(planFile)) throw new Error('缺少构建计划，请先运行 check-build.mjs --save')
  const plan = readJson(planFile)
  if (!plan.shouldBuild) throw new Error('当前计划无需构建')
  const expected = createPlan(readVersion(), plan.next, plan.reasons.includes('force'))
  if (!isDeepStrictEqual(plan, expected)) {
    throw new Error('构建计划已失效，请重新运行 check-build.mjs --save 并重新构建')
  }
  return plan.next
}
