import { readFileSync } from 'node:fs'
import { render } from './engine.js'

try {
  process.stdout.write(await render(JSON.parse(readFileSync(0, 'utf8'))))
} catch (error) {
  process.stderr.write(error.message)
  process.exitCode = 1
}
