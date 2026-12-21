import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { root } from './project.mjs'

function filesIn(dir) {
  if (!existsSync(join(root, dir))) return []
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap(entry => {
    const path = `${dir}/${entry.name}`
    if (entry.isDirectory()) return filesIn(path)
    if (!entry.isFile()) throw new Error(`不支持的构建输入类型：${path}`)
    return [path]
  })
}

export function patchFiles() {
  return filesIn('patches').filter(path => path.endsWith('.patch')).sort()
}

function digest(paths) {
  const hash = createHash('sha256')
  for (const path of paths) {
    const content = readFileSync(join(root, path))
    const sha = createHash('sha256').update(content).digest('hex')
    hash.update(`${path}\0${sha}\n`)
  }
  return hash.digest('hex')
}

export function computeHashes() {
  const buildFiles = [
    ...filesIn('scripts'),
    ...filesIn('config'),
    ...filesIn('.github/actions'),
    '.github/workflows/build.yml',
    '.github/workflows/build.yaml',
    '.gitattributes',
    'package.json',
    'pnpm-lock.yaml',
  ].filter(path => existsSync(join(root, path)))

  return { patchHash: digest(patchFiles()), buildHash: digest(buildFiles.sort()) }
}
