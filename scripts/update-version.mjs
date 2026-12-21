import { readBuildPlan } from './lib/plan.mjs'
import { run, versionFile, writeJson } from './lib/project.mjs'

await run({ success: { type: 'boolean' } }, ({ success }) => {
  if (!success) throw new Error('仅在测试和编译成功后使用 --success 更新版本')
  const next = readBuildPlan()
  writeJson(versionFile, next)
  return next
})
