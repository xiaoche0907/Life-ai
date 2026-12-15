'use strict'
const fs = require('node:fs/promises')
const path = require('node:path')
const { promisify } = require('node:util')
const exec = promisify(require('node:child_process').execFile)
const ctx = require('./ctx')

async function signal(action) {
  const running = await ctx.comBridge.psProcessAlive()
  if (!running && action !== 'connect') return 'WAIT'
  if (!running || action === 'focus') {
    try {
      await exec('/usr/bin/open', ['-b', 'com.adobe.Photoshop'], { timeout: 5000 })
    } catch { return 'MISSING' }
  }
  return running ? 'OK' : 'WAIT'
}

async function run(folder, template, values, timeout) {
  const source = await fs.readFile(path.join(folder, template), 'utf8')
  const script = source.replace(/__(INPUT|PNG|REQUEST)__/g, (_, k) => values[k])
  const result = await ctx.comBridge.runJsx('return ' + script.trim() + ';', timeout)
  if (!result.ok) throw new Error(result.error || 'Photoshop 没有返回结果')
  return { stdout: String(result.raw || '') }
}

async function snapshot(folder, input, dest) {
  if (!await ctx.comBridge.psProcessAlive()) return { stdout: 'ERR:offline' }
  return run(folder, 'snapshot.jsx', { INPUT: input, PNG: JSON.stringify(dest || '') }, 36000)
}

async function transfer(folder, plan) {
  return run(folder, 'transfer.jsx', { REQUEST: await fs.readFile(plan, 'utf8') }, 40000)
}

module.exports = { signal, snapshot, transfer }
