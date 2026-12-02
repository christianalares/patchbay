#!/bin/sh
set -eu

# PostgreSQL with an environment secret uses the database for installation state.
if [ -n "${DATABASE_URL:-}" ]; then
  export ALLOW_SIGNUP="${ALLOW_SIGNUP-${SIGNUPS_ENABLED-false}}"
  exec setpriv --reuid=node --regid=node --init-groups --no-new-privs /opt/patchbay/bin/patchbay serve
fi

data_dir="${PATCHBAY_DATA_DIR:?Set the private directory inside the Railway volume}"
volume_dir="${RAILWAY_VOLUME_MOUNT_PATH:?Attach the Patchbay installation volume}"

if [ "$(dirname -- "$data_dir")" != "$volume_dir" ]; then
  printf '%s\n' 'PATCHBAY_DATA_DIR must be a child of the Railway volume.' >&2
  exit 1
fi

# Railway mounts the volume as root. Create a private child on the fresh volume
# and leave an existing installation for Patchbay to validate as its owner.
chmod 0711 -- "$volume_dir"
if [ ! -e "$data_dir" ] && [ ! -L "$data_dir" ]; then
  install -d -m 0700 -o node -g node -- "$data_dir"
fi

exec setpriv --reuid=node --regid=node --init-groups --no-new-privs /opt/patchbay/bin/patchbay serve
