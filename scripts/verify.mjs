import { spawn } from 'node:child_process'

function run(command, args) {
  const label = [command, ...args].join(' ')
  const useShell = process.platform === 'win32'
  console.log(`\n▶ ${label}`)
  const child = spawn(useShell ? label : command, useShell ? [] : args, {
    shell: useShell,
    stdio: ['ignore', 'inherit', 'inherit'],
  })
  return new Promise((resolve) => {
    child.once('error', (error) => {
      console.error(`[FAIL] ${label} (${error.message})`)
      resolve(false)
    })
    child.once('exit', (code, signal) => {
      const passed = code === 0
      if (!passed) console.error(`[FAIL] ${label} (${signal ?? code})`)
      resolve(passed)
    })
  })
}

const sourceChecks = await Promise.all([
  run('oxfmt', ['--check']),
  run('eslint', ['.', '--max-warnings', '0']),
  run('tsc', ['--noEmit']),
])

if (
  !sourceChecks.every(Boolean) ||
  !(await run('pnpm', ['run', 'knowledge:check'])) ||
  !(await run('pnpm', ['run', 'test:coverage']))
) {
  process.exitCode = 1
}
