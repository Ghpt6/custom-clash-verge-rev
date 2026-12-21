import { existsSync, lstatSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { diff, git } from './lib/git.mjs'
import { root, run } from './lib/project.mjs'
import { readVersion } from './lib/release.mjs'

await run({
  name: { type: 'string' },
  base: { type: 'string' },
  overwrite: { type: 'boolean' },
}, ({ name, base, overwrite }) => {
  if (!/^[\p{L}\p{N}][\p{L}\p{N}_.-]*\.patch$/u.test(name)) {
    throw new Error('请用 --name 指定补丁文件名，例如 0001-custom.patch')
  }
  const file = join(root, 'patches', name)
  if (existsSync(file) && (!overwrite || !lstatSync(file).isFile())) {
    throw new Error(`${name} 已存在，仅可使用 --overwrite 覆盖普通文件`)
  }
  const ref = base ?? readVersion().upstreamCommit
  const sha = git(['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`]).toString().trim()
  git(['merge-base', '--is-ancestor', sha, 'HEAD'])
  const untracked = git(['ls-files', '--others', '--exclude-standard']).toString().trim()
  if (untracked) throw new Error(`请先 git add 新文件或将其移出工作区：\n${untracked}`)

  const patch = diff(sha)
  if (!patch.length) throw new Error(`upstream/ 相对 ${ref} 没有改动`)
  mkdirSync(join(root, 'patches'), { recursive: true })
  writeFileSync(file, patch, { flag: overwrite ? 'w' : 'wx' })
  return { patch: `patches/${name}`, base: sha, bytes: patch.length }
})
