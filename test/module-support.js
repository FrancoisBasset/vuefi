import fs from 'node:fs/promises'
import path from 'node:path'
import { root, scratch } from './support.js'

export const app = (code, body, ts = false) =>
  `<script setup${ts ? ' lang="ts"' : ''}>\n${code}\n</script>\n<template><main>${body}</main></template>`

// Resolve the exact devDependency versions just as a workspace consumer would.
// Deleting the temporary project only unlinks the junction.
export async function project(t, script, body, files = {}, ts = false) {
  const dir = await scratch(t, app(script, body, ts))
  await fs.symlink(path.join(root, 'node_modules'), path.join(dir, 'node_modules'), 'junction')
  for (const [name, source] of Object.entries(files)) {
    const file = path.join(dir, name)
    await fs.mkdir(path.dirname(file), { recursive: true })
    await fs.writeFile(file, source)
  }
  return dir
}
