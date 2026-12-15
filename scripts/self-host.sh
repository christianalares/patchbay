#!/usr/bin/env bash
set -euo pipefail

fail() {
  printf '%s\n' "$*" >&2
  exit 1
}

read_hidden() (
  terminal_settings=$(stty -g)
  trap 'stty "$terminal_settings"; printf "\n" >&2' EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
  stty -echo
  IFS= read -r -p "$1: " value || exit 1
  printf '%s' "$value"
)

read_origin() {
  local label=$1 origin port
  local hostname='[a-z0-9]+([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]+([a-z0-9-]*[a-z0-9])?)*'
  while true; do
    read -r -p "$label HTTPS origin: " origin || return 1
    origin=$(printf '%s' "${origin%/}" | tr '[:upper:]' '[:lower:]')
    if [[ $origin =~ ^https://$hostname(:([0-9]{1,5}))?$ ]]; then
      port=${BASH_REMATCH[5]:-}
      if [[ -n $port ]]; then
        origin=${origin%:*}
        port=$((10#$port))
      fi
      if [[ -z $port || $port == 443 ]]; then
        port=
      fi
      if [[ $proxy == own || ( -z $port && $origin == *.* ) ]] &&
        [[ -z $port || ( $port -gt 0 && $port -le 65535 ) ]]; then
        printf '%s%s\n' "$origin" "${port:+:$port}"
        return
      fi
    fi
    printf 'Enter an HTTPS origin without a path. Bundled Caddy needs a domain on port 443.\n' >&2
  done
}

read_credential() {
  local label=$1 value
  while true; do
    if [[ ${2:-} == hidden ]]; then
      value=$(read_hidden "$label") || return 1
    else
      read -r -p "$label: " value || return 1
    fi
    if [[ $value =~ ^[A-Za-z0-9._+/=-]+$ ]]; then
      printf '%s\n' "$value"
      return
    fi
    printf 'Enter the value shown by GitHub.\n' >&2
  done
}

upgrade() {
  local channel=$1 current target image container active_image active_revision
  local backup_dir archive backup_secret confirmation LC_ALL=C

  [[ -f .env && ! -L .env ]] || fail 'Run the Docker upgrade from your installation checkout with its private .env file.'
  [[ -z $(git status --porcelain --untracked-files=no) ]] || fail 'Commit or set aside your local source edits before upgrading.'
  current=$(git rev-parse HEAD)
  git fetch origin "$channel"
  target=$(git rev-parse --verify 'FETCH_HEAD^{commit}')
  git merge-base --is-ancestor "$current" "$target" ||
    fail 'Use the manual Docker upgrade guide to switch release channels or install an earlier version.'

  container=$(docker compose ps --status running --quiet patchbay)
  [[ -n $container ]] || fail 'Start your existing Patchbay installation before upgrading.'
  image=$(docker inspect --format '{{.Config.Image}}' "$container")
  active_image=$(docker inspect --format '{{.Image}}' "$container")
  docker compose config --images patchbay | grep -Fx -- "$image" >/dev/null ||
    fail 'The configuration selects a different image. Use the manual Docker upgrade guide.'
  [[ $active_image == "$(docker image inspect --format '{{.Id}}' "$image")" ]] ||
    fail 'The configured image differs from the running image. Use the manual Docker upgrade guide to back up this installation.'
  active_revision=$(docker inspect --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}' "$container")
  if [[ $active_revision == "$target" ]]; then
    printf 'Patchbay is already running revision %s.\n' "${target:0:12}"
    return
  fi

  printf 'Upgrading Patchbay to %s. The server will stay up while Docker builds the update.\n' "${target:0:12}"
  printf 'Choose a backup passphrase of at least 16 characters and keep it separately.\n'
  backup_secret=$(read_hidden 'Backup passphrase (hidden)')
  [[ ${#backup_secret} -ge 16 && ${#backup_secret} -le 1024 ]] || fail 'Use a backup passphrase of 16 to 1024 UTF-8 bytes.'
  confirmation=$(read_hidden 'Confirm backup passphrase (hidden)')
  [[ $backup_secret == "$confirmation" ]] || fail 'Enter the same backup passphrase twice.'
  unset confirmation

  upgrade_image="patchbay-upgrade:${target:0:12}-$(openssl rand -hex 4)"
  git archive "$target" | docker build --tag "$upgrade_image" --build-arg "PATCHBAY_SOURCE_REVISION=$target" -

  mkdir -p .patchbay-backups
  backup_dir=$(mktemp -d .patchbay-backups/upgrade-XXXXXX)
  archive="installation-$(date -u +%Y%m%dT%H%M%SZ)-${backup_dir##*-}.pby"
  previous_branch=$(git symbolic-ref --quiet --short HEAD || true)
  previous_revision=$current
  restart_previous=yes
  docker compose stop patchbay
  printf '%s\n' "$backup_secret" | docker compose run --rm --no-deps -T patchbay backup export \
    --output "/var/lib/patchbay/$archive" --backup-secret-stdin
  unset backup_secret
  docker compose cp "patchbay:/var/lib/patchbay/$archive" "$backup_dir/"
  printf 'Encrypted backup saved to %s/%s/%s\n' "$PWD" "$backup_dir" "$archive"

  git switch --detach "$target"
  docker compose config --images patchbay | grep -Fx -- "$image" >/dev/null ||
    fail 'The release changes the configured image name. Use the manual Docker upgrade guide.'
  docker image tag "$upgrade_image" "$image"
  restart_previous=no

  # Patchbay runs forward migrations at startup. Keep PostgreSQL as it is and
  # leave recovery to the operator if the new version fails after this point.
  docker compose up --detach --no-deps --no-build --wait patchbay ||
    fail "Patchbay needs attention. Check docker compose logs patchbay and keep the backup at $backup_dir/$archive."
  printf 'Patchbay is ready on revision %s.\n' "${target:0:12}"
}

mode=${1:-}
if [[ $mode == upgrade ]]; then
  channel=${2:-main}
  [[ $# -le 2 && ( $channel == main || $channel == staging ) ]] ||
    fail 'Usage: bash scripts/self-host.sh upgrade [main|staging]'
elif [[ $# != 1 || ( $mode != home && $mode != vps ) ]]; then
  fail 'Usage: bash scripts/self-host.sh home|vps|upgrade'
fi
[[ -t 0 && -t 1 ]] || fail 'Run setup in an interactive terminal on the Docker host.'
cd -- "$(dirname -- "$0")/.."
command -v openssl >/dev/null || fail 'Install OpenSSL before running setup.'
docker compose version >/dev/null 2>&1 || fail 'Install Docker with the Compose plugin before running setup.'
docker info >/dev/null 2>&1 || fail 'Start Docker and check that your user can access it.'

umask 077
lock=.env.patchbay-setup.lock
mkdir "$lock" || fail 'Another setup or upgrade may be running. Once it stops, remove any empty .env.patchbay-setup.lock directory and retry.'
restart_previous=no
upgrade_image=
cleanup() {
  if [[ $restart_previous == yes ]]; then
    printf 'Restarting the previous Patchbay container.\n' >&2
    if [[ -n $previous_branch ]]; then
      git switch "$previous_branch" >&2 || true
    else
      git switch --detach "$previous_revision" >&2 || true
    fi
    docker compose start --wait patchbay >&2 || printf 'Check docker compose ps before retrying.\n' >&2
  fi
  if [[ -n $upgrade_image ]]; then
    docker image rm "$upgrade_image" >/dev/null 2>&1 || true
  fi
  rmdir "$lock"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# Compose gives exported variables precedence over .env, including variables
# used by developers of the hosted installation.
unset COMPOSE_FILE COMPOSE_PROJECT_NAME COMPOSE_PROFILES COMPOSE_ENV_FILES COMPOSE_DISABLE_ENV_FILE
unset PATCHBAY_IMAGE PATCHBAY_POSTGRES_PASSWORD AUTH_SECRET PATCHBAY_ORIGIN PATCHBAY_MCP_ORIGIN
unset PATCHBAY_PUBLISH_PORT PATCHBAY_MCP_PUBLISH_PORT PATCHBAY_APP_OWNER_GITHUB_ID
unset GITHUB_CLIENT_ID GITHUB_CLIENT_SECRET PATCHBAY_SLACK_CLIENT_ID ALLOW_SIGNUP SIGNUPS_ENABLED

if [[ $mode == upgrade ]]; then
  upgrade "$channel"
  exit
fi

marker="# Patchbay guided setup ($mode)"
if [[ -e .env || -L .env ]]; then
  [[ -f .env && ! -L .env ]] && grep -Fxq "$marker" .env ||
    fail 'This checkout already has a configuration. Use the Docker reference to manage it, or use a fresh checkout.'
else
  proxy=own
  compose_files=compose.yaml
  if [[ $mode == vps ]]; then
    read -r -p 'Use bundled Caddy for public HTTPS? [Y/n] ' answer
    case $answer in
      '' | y | Y | yes | YES)
        proxy=caddy
        compose_files=compose.yaml:compose.caddy.yaml
        printf 'Point both domains at this server and make TCP ports 80 and 443 available to Caddy.\n'
        ;;
      n | N | no | NO) ;;
      *) fail 'Enter y or n when asked about Caddy.' ;;
    esac
  fi
  if [[ $proxy == own ]]; then
    printf 'Route the dashboard to 127.0.0.1:7331 and MCP to 127.0.0.1:4000 through HTTPS.\n'
  fi

  dashboard_origin=$(read_origin Dashboard)
  mcp_origin=$(read_origin MCP)
  while [[ $mcp_origin == "$dashboard_origin" ]]; do
    printf 'Choose a different hostname or HTTPS port for MCP.\n'
    mcp_origin=$(read_origin MCP)
  done

  printf '\nCreate a GitHub OAuth App at https://github.com/settings/applications/new\n'
  printf 'Homepage URL: %s\nAuthorization callback URL: %s/api/auth/callback/github\n\n' \
    "$dashboard_origin" "$dashboard_origin"
  client_id=$(read_credential 'GitHub Client ID')
  client_secret=$(read_credential 'GitHub Client secret (hidden)' hidden)
  project="patchbay-$(openssl rand -hex 6)"
  postgres_password=$(openssl rand -hex 32)
  app_secret=$(openssl rand -hex 32)
  (
    set -C
    printf '%s\n' "$marker" "COMPOSE_FILE=$compose_files" "COMPOSE_PROJECT_NAME=$project" \
      "PATCHBAY_IMAGE=$project:local" "PATCHBAY_POSTGRES_PASSWORD=$postgres_password" \
      "AUTH_SECRET=$app_secret" "PATCHBAY_ORIGIN=$dashboard_origin" "PATCHBAY_MCP_ORIGIN=$mcp_origin" \
      "GITHUB_CLIENT_ID=$client_id" "GITHUB_CLIENT_SECRET=$client_secret" > .env
  )
fi

project=$(sed -n 's/^COMPOSE_PROJECT_NAME=//p' .env)
[[ $project =~ ^patchbay-[a-f0-9]{12}$ ]] || fail 'The setup project name in .env is invalid.'
dashboard_origin=$(sed -n 's/^PATCHBAY_ORIGIN=//p' .env)
mcp_origin=$(sed -n 's/^PATCHBAY_MCP_ORIGIN=//p' .env)
issued=".env.patchbay-proof-issued-$project"

docker compose config --quiet
if [[ ! -f $issued ]]; then
  revision=$(git rev-parse HEAD)
  docker compose build --build-arg "PATCHBAY_SOURCE_REVISION=$revision" patchbay
  docker compose up --detach --wait postgres
  docker compose run --rm --no-deps patchbay operator setup
  touch "$issued"
else
  printf 'Setup code already issued. Resuming the same installation.\n'
fi
docker compose up --detach --no-build --wait

printf '\nClaim a new installation at %s/setup with the private code and GitHub sign-in.\n' "$dashboard_origin"
printf 'Dashboard sign-in: %s/login\nMCP URL: %s/mcp\n' "$dashboard_origin" "$mcp_origin"
