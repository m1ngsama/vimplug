import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { serveFixtures } from './fixtures.ts'

const { base, stop } = await serveFixtures()
try {
  const { stdout, stderr } = await promisify(execFile)('xcrun', ['swift', 'test/WebKitTests.swift', base], {
    timeout: 90_000,
  })
  process.stdout.write(stdout)
  process.stderr.write(stderr)
} finally {
  await stop()
}
