import { run } from './lib/project.mjs'
import { hasUpdate, latestRelease, readVersion } from './lib/release.mjs'

await run({}, async () => {
  const current = readVersion()
  const release = await latestRelease()
  return { ...release, hasUpdate: hasUpdate(current, release) }
})
