import * as path from 'node:path'
import * as vscode from 'vscode'
import { runFile } from './runner'

const CONTROLLER_ID = 'fileTestAdapter'
const CONTROLLER_LABEL = 'File Tests'

interface DiscoveredTest {
  item: vscode.TestItem
  filePath: string
  cwd: string
}

export function activate(context: vscode.ExtensionContext): void {
  const controller = vscode.tests.createTestController(CONTROLLER_ID, CONTROLLER_LABEL)
  const discovered = new Map<string, DiscoveredTest>()
  const watchers: vscode.FileSystemWatcher[] = []
  let refreshTimer: NodeJS.Timeout | undefined

  const getConfiguration = () => vscode.workspace.getConfiguration('fileTestAdapter')

  const refresh = async (): Promise<void> => {
    controller.items.replace([])
    discovered.clear()
    const roots: vscode.TestItem[] = []
    const folders = vscode.workspace.workspaceFolders ?? []
    const patterns = getConfiguration().get<string[]>('patterns', [])
    const interpreter = getConfiguration().get<string>('interpreter', '').trim()

    for (const folder of folders) {
      const filesByUri = new Map<string, vscode.Uri>()
      for (const pattern of patterns) {
        if (!pattern.trim()) continue
        const matches = await vscode.workspace.findFiles(
          new vscode.RelativePattern(folder, pattern.trim())
        )
        for (const uri of matches) filesByUri.set(uri.toString(), uri)
      }

      const workspaceRoot = vscode.tests.createTestItem(
        `workspace:${folder.uri.toString()}`,
        folder.name,
        folder.uri
      )
      const root = folders.length > 1 ? workspaceRoot : undefined
      const targetCollection = root?.children ?? controller.items

      for (const uri of [...filesByUri.values()].sort((a, b) => a.fsPath.localeCompare(b.fsPath))) {
        const relativePath = path.relative(folder.uri.fsPath, uri.fsPath).split(path.sep).join('/')
        const segments = relativePath.split('/')
        const fileName = segments.pop()
        if (!fileName) continue

        let parent = root
        let parentPath = ''
        for (const segment of segments) {
          parentPath = parentPath ? `${parentPath}/${segment}` : segment
          const id = `${folder.uri.toString()}::${parentPath}`
          let directory = parent?.children.get(id) ?? targetCollection.get(id)
          if (!directory) {
            directory = vscode.tests.createTestItem(id, segment)
            if (parent) parent.children.add(directory)
            else targetCollection.add(directory)
          }
          parent = directory
        }

        const id = `${folder.uri.toString()}::${relativePath}`
        const item = vscode.tests.createTestItem(id, fileName, uri)
        if (parent) parent.children.add(item)
        else targetCollection.add(item)
        discovered.set(id, { item, filePath: uri.fsPath, cwd: folder.uri.fsPath })
      }

      if (root) roots.push(root)
    }

    if (folders.length > 1) controller.items.replace(roots)
  }

  const disposeWatchers = (): void => {
    for (const watcher of watchers.splice(0)) watcher.dispose()
  }

  const scheduleRefresh = (): void => {
    if (refreshTimer) clearTimeout(refreshTimer)
    refreshTimer = setTimeout(() => void refresh(), 150)
  }

  const rebuildWatchers = (): void => {
    disposeWatchers()
    for (const folder of vscode.workspace.workspaceFolders ?? []) {
      const watcher = vscode.workspace.createFileSystemWatcher(
        new vscode.RelativePattern(folder, '**/*')
      )
      watcher.onDidCreate(scheduleRefresh)
      watcher.onDidDelete(scheduleRefresh)
      watcher.onDidChange(scheduleRefresh)
      watchers.push(watcher)
    }
  }

  const runProfile = controller.createRunProfile(
    'Run',
    vscode.TestRunProfileKind.Run,
    async (request, token) => {
      const run = controller.createTestRun(request)
      const selected = new Set<string>()

      const collect = (item: vscode.TestItem): void => {
        if (discovered.has(item.id)) selected.add(item.id)
        item.children.forEach(collect)
      }

      if (request.include?.length) request.include.forEach(collect)
      else controller.items.forEach(collect)
      request.exclude?.forEach((item) => {
        const excluded = new Set<string>()
        const collectExcluded = (candidate: vscode.TestItem): void => {
          if (discovered.has(candidate.id)) excluded.add(candidate.id)
          candidate.children.forEach(collectExcluded)
        }
        collectExcluded(item)
        for (const id of excluded) selected.delete(id)
      })

      for (const id of selected) {
        if (token.isCancellationRequested) break
        const test = discovered.get(id)
        if (!test) continue
        run.enqueued(test.item)
        run.started(test.item)
        const result = await runFile({
          filePath: test.filePath,
          interpreter: getConfiguration().get<string>('interpreter', ''),
          cwd: test.cwd,
          token,
          onOutput: (output) => run.appendOutput(output, undefined, test.item)
        })

        if (result.status === 'passed') run.passed(test.item)
        else if (result.status === 'failed') {
          run.failed(test.item, new vscode.TestMessage(
            `Process exited with code ${result.code ?? 'unknown'}${result.signal ? ` (${result.signal})` : ''}`
          ))
        } else if (result.status === 'errored') {
          run.errored(test.item, new vscode.TestMessage(result.error.message))
        } else {
          run.skipped(test.item)
        }
      }

      run.end()
    },
    true
  )

  context.subscriptions.push(
    controller,
    runProfile,
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('fileTestAdapter')) {
        rebuildWatchers()
        void refresh()
      }
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      rebuildWatchers()
      void refresh()
    })
  )

  rebuildWatchers()
  void refresh()
  context.subscriptions.push({ dispose: disposeWatchers })
  context.subscriptions.push({ dispose: () => { if (refreshTimer) clearTimeout(refreshTimer) } })
}

export function deactivate(): void {}
