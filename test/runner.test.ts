import assert from 'node:assert/strict'
import { mkdtemp, chmod, writeFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { runFile, type CancellationTokenLike } from '../src/runner.ts'

class TestToken implements CancellationTokenLike {
  isCancellationRequested = false
  private listeners = new Set<() => void>()

  onCancellationRequested(listener: () => void) {
    this.listeners.add(listener)
    return { dispose: () => this.listeners.delete(listener) }
  }

  cancel(): void {
    this.isCancellationRequested = true
    for (const listener of this.listeners) listener()
  }
}

async function withTempDir(action: (directory: string) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'file-test-adapter-'))
  try {
    await action(directory)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

test('executes a file directly and captures output', async () => {
  await withTempDir(async (directory) => {
    const filePath = path.join(directory, 'test.sh')
    await writeFile(filePath, '#!/bin/sh\necho direct-output\n')
    await chmod(filePath, 0o755)
    const output: string[] = []
    const result = await runFile({
      filePath,
      cwd: directory,
      token: new TestToken(),
      onOutput: (chunk) => output.push(chunk)
    })
    assert.deepEqual(result, { status: 'passed', code: 0 })
    assert.match(output.join(''), /direct-output/)
  })
})

test('runs a file through a configured interpreter', async () => {
  await withTempDir(async (directory) => {
    const filePath = path.join(directory, 'test.py')
    await writeFile(filePath, 'print("interpreter-output")\n')
    const output: string[] = []
    const result = await runFile({
      filePath,
      interpreter: 'python3',
      cwd: directory,
      token: new TestToken(),
      onOutput: (chunk) => output.push(chunk)
    })
    assert.deepEqual(result, { status: 'passed', code: 0 })
    assert.match(output.join(''), /interpreter-output/)
  })
})

test('reports a nonzero exit code as failure', async () => {
  await withTempDir(async (directory) => {
    const filePath = path.join(directory, 'fail.sh')
    await writeFile(filePath, '#!/bin/sh\nexit 7\n')
    await chmod(filePath, 0o755)
    const result = await runFile({
      filePath,
      cwd: directory,
      token: new TestToken(),
      onOutput: () => undefined
    })
    assert.equal(result.status, 'failed')
    if (result.status === 'failed') assert.equal(result.code, 7)
  })
})

test('reports process launch errors', async () => {
  const result = await runFile({
    filePath: '/path/that/does/not/exist',
    cwd: os.tmpdir(),
    token: new TestToken(),
    onOutput: () => undefined
  })
  assert.equal(result.status, 'errored')
})

test('honors cancellation', async () => {
  await withTempDir(async (directory) => {
    const filePath = path.join(directory, 'wait.js')
    await writeFile(filePath, 'setTimeout(() => {}, 10000)\n')
    const token = new TestToken()
    const resultPromise = runFile({
      filePath,
      interpreter: process.execPath,
      cwd: directory,
      token,
      onOutput: () => undefined
    })
    setTimeout(() => token.cancel(), 50)
    const result = await resultPromise
    assert.deepEqual(result, { status: 'cancelled' })
  })
})
