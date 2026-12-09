import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'

export interface CancellationTokenLike {
  readonly isCancellationRequested: boolean
  onCancellationRequested(listener: () => void): { dispose(): void }
}

export type ProcessResult =
  | { status: 'passed'; code: 0 }
  | { status: 'failed'; code: number | null; signal: NodeJS.Signals | null }
  | { status: 'errored'; error: Error }
  | { status: 'cancelled' }

export interface RunOptions {
  filePath: string
  interpreter?: string
  cwd: string
  token: CancellationTokenLike
  onOutput: (text: string) => void
}

export function runFile(options: RunOptions): Promise<ProcessResult> {
  return new Promise((resolve) => {
    if (options.token.isCancellationRequested) {
      resolve({ status: 'cancelled' })
      return
    }

    const command = options.interpreter?.trim() || options.filePath
    const args = options.interpreter?.trim() ? [options.filePath] : []
    let child: ChildProcess
    let settled = false
    let cancelled = false
    let killTimer: NodeJS.Timeout | undefined

    const finish = (result: ProcessResult): void => {
      if (settled) return
      settled = true
      if (killTimer) clearTimeout(killTimer)
      cancellation.dispose()
      resolve(result)
    }

    const cancellation = options.token.onCancellationRequested(() => {
      cancelled = true
      child.kill('SIGTERM')
      killTimer = setTimeout(() => child.kill('SIGKILL'), 1000)
      killTimer.unref()
    })

    try {
      child = spawn(command, args, {
        cwd: options.cwd,
        shell: false,
        windowsHide: true
      })
    } catch (error) {
      finish({ status: 'errored', error: error instanceof Error ? error : new Error(String(error)) })
      return
    }

    child.stdout?.on('data', (chunk: Buffer) => options.onOutput(chunk.toString('utf8')))
    child.stderr?.on('data', (chunk: Buffer) => options.onOutput(chunk.toString('utf8')))
    child.on('error', (error) => finish({ status: 'errored', error }))
    child.on('close', (code, signal) => {
      if (cancelled) {
        finish({ status: 'cancelled' })
      } else if (code === 0) {
        finish({ status: 'passed', code: 0 })
      } else {
        finish({ status: 'failed', code, signal })
      }
    })
  })
}
