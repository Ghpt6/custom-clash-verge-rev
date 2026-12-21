import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { upstreamDir } from './project.mjs'

export function git(args, { index, input } = {}) {
  // Do not let Git walk up to the wrapper repository when upstream/ is empty.
  if (!existsSync(join(upstreamDir, '.git'))) {
    throw new Error('upstream/ 必须是独立的 Git 工作区')
  }
  return execFileSync('git', args, {
    cwd: upstreamDir,
    env: index ? { ...process.env, GIT_INDEX_FILE: index } : process.env,
    input,
    stdio: ['pipe', 'pipe', 'pipe'],
    maxBuffer: 128 * 1024 * 1024,
    windowsHide: true,
  })
}

export function diff(base, index) {
  return git([
    'diff', '--binary', '--full-index', '--no-color', '--no-ext-diff', '--no-textconv',
    '--no-renames', '--src-prefix=a/', '--dst-prefix=b/',
    ...(index ? ['--cached'] : []), base, '--',
  ], { index })
}
