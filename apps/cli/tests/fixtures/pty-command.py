"""Run one public command in a real terminal, then close that terminal."""
import errno
import os
import pty
import select
import sys

pid, terminal = pty.fork()
if pid == 0:
    os.execv(sys.argv[1], sys.argv[1:])

status = None
try:
    while status is None:
        readable, _, _ = select.select([terminal], [], [], 0.1)
        if readable:
            try:
                data = os.read(terminal, 65536)
                if data:
                    os.write(1, data)
            except OSError as error:
                if error.errno != errno.EIO:
                    raise
        finished, value = os.waitpid(pid, os.WNOHANG)
        if finished:
            status = value
finally:
    os.close(terminal)

sys.exit(os.waitstatus_to_exitcode(status))
