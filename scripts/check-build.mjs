import { rmSync } from 'node:fs'
import { createPlan } from './lib/plan.mjs'
import { planFile, run, writeJson } from './lib/project.mjs'
import { latestRelease, readVersion } from './lib/release.mjs'

await run({
  local: { type: 'boolean' },
  force: { type: 'boolean' },
  save: { type: 'boolean' },
}, async ({ local, force, save }) => {
  // A failed lookup must not leave a previous plan available for publication.
  if (save) rmSync(planFile, { force: true })
  const current = readVersion()
  const release = local ? current : await latestRelease()
  const plan = createPlan(current, release, force)
  if (save) writeJson(planFile, plan)
  return plan
})
