# File Test Adapter

A small VS Code extension that treats matching files as tests using VS Code's native Testing API. Each matching file is one test; directory hierarchy and test IDs follow workspace-relative paths.

## Configuration

Add settings to `.vscode/settings.json`:

```json
{
  "fileTestAdapter.patterns": [
    "tests/**/*.test.sh",
    "tests/**/*.test.py"
  ],
  "fileTestAdapter.interpreter": "bash"
}
```

- `fileTestAdapter.patterns`: glob patterns relative to each workspace folder. Defaults to an empty list.
- `fileTestAdapter.interpreter`: optional executable used for every matching file. When empty, each file is executed directly. The interpreter is invoked with the file path as its sole argument.

The hierarchy is always rooted at the workspace folder; glob patterns do not establish separate test roots. In a multi-root workspace, each workspace folder has its own suite.

## Execution behavior

- Exit code `0` means passed; a nonzero exit code means failed.
- Process launch errors are reported as errors.
- Standard output and standard error are sent to the test output.
- Tests run sequentially. Cancelling the test run terminates the active process.
- Processes run with the workspace folder as their working directory and without a shell.

For direct execution, files must be executable on the current operating system. Configure an interpreter (for example `bash`, `python3`, or `node`) when files are not directly executable.

## Development

Requires Node.js 22+ and npm.

```sh
npm install
npm test
npm run compile
```

Open this folder in VS Code and press F5 to launch an Extension Development Host.

## License and attribution

Copyright (c) 2026 File Test Adapter contributors. Licensed under the MIT License; see [LICENSE](LICENSE).

The project is conceptually inspired by [vscode-commandline-test-adapter](https://github.com/jvcdk/vscode-commandline-test-adapter). This project is an independent implementation using VS Code's native Testing API; no source code from that project is included.
