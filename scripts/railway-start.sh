#!/bin/sh
set -eu

export ALLOW_SIGNUP="${ALLOW_SIGNUP-${SIGNUPS_ENABLED-false}}"
exec setpriv --reuid=node --regid=node --init-groups --no-new-privs /opt/patchbay/bin/patchbay serve
