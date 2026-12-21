import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { diff, git } from './lib/git.mjs'
import { patchFiles } from './lib/inputs.mjs'
import { readBuildPlan } from './lib/plan.mjs'
import { root, run } from './lib/project.mjs'
import { readVersion } from './lib/release.mjs'

function applySeries(files, check) {
  const temp = mkdtempSync(join(tmpdir(), 'custom-verge-'))
  const index = join(temp, 'index')
  try {
    // Later patches may depend on earlier ones. Stage the series in isolation.
    git(['read-tree', 'HEAD'], { index })
    for (const file of files) {
      git(['apply', '--cached', '--whitespace=nowarn', '--', join(root, file)], { index })
    }
    const input = diff('HEAD', index)
    if (input.length) {
      git(['apply', '--index', '--whitespace=nowarn', ...(check ? ['--check'] : []), '-'], { input })
    }
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}

await run({
  check: { type: 'boolean', default: false },
  plan: { type: 'boolean' },
}, ({ check, plan }) => {
  const { upstreamCommit } = plan ? readBuildPlan() : readVersion()
  const head = git(['rev-parse', 'HEAD']).toString().trim()
  if (head !== upstreamCommit) {
    throw new Error(`upstream/ 当前提交为 ${head}，请先检出 ${upstreamCommit}`)
  }
  if (git(['status', '--porcelain']).length) {
    throw new Error('upstream/ 有未提交或未跟踪的文件，无法应用补丁')
  }
  const patches = patchFiles()
  if (patches.length) applySeries(patches, check)
  return { upstreamCommit, patches, check }
})
