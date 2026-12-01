const parent = process.ppid
const check = setInterval(() => {
  // pnpm can run a task in a separate process group from the one Turbo stops.
  if (parent === 1 || process.ppid !== parent) {
    clearInterval(check)
    process.kill(process.pid, 'SIGTERM')
  }
}, 100)
check.unref()
