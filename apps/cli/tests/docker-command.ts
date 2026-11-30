import { execFile } from 'node:child_process'

export function command(program: string, args: string[], input?: string, env = process.env) {
  return new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
    const child = execFile(
      program,
      args,
      { env, timeout: 90_000, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) {
          reject(error)
        } else {
          resolve({ stdout: stdout.trim(), stderr: stderr.trim() })
        }
      },
    )
    child.stdin?.end(input)
  })
}
