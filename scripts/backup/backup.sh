#!/usr/bin/env bash
# Encrypted backup of the service: the MongoDB databases, the configuration
# the containers mount (Compose, Mosquitto with go-auth, nginx), where the TLS
# material lives, and the images in use.
#
# Runs on the Docker host as a member of the docker group. Nothing leaves the
# host in plain text and nothing secret is printed:
#   - mongodump runs inside the MongoDB container and reads the credentials
#     from that container's own environment; the password goes to mongodump in
#     a temporary file inside the container (0600), not on a command line.
#   - the dump streams straight into age, encrypted to the owner's public key;
#     the private key never comes to the host.
#   - the configuration is captured the same way (it holds broker and
#     database passwords, so it is only ever stored encrypted).
#   - TLS keys are not copied: only their locations and expiry dates.
#   - the .env and key files mounted into the web container are not copied;
#     keep those in the owner's password manager.
#
# Output (in --out, one directory per run, named by UTC time):
#   mongodb.archive.gz.age   mongodump --archive --gzip, encrypted
#   config.tar.gz.age        configuration, manifest and dump log, encrypted
#   SHA256SUMS               checksums of the two encrypted files
#
# Usage:
#   scripts/backup/backup.sh --recipients <age public key file> --out <dir>
#       [--compose-dir <dir>] [--mongo <container>] [--mongo-port <port>]
#       [--keep <n>] [--dry-run]
#
# Defaults: --mongo mongodb, --keep 7, --compose-dir from the Compose labels on
# the MongoDB container. Exit code 0 only when every step succeeded.
set -euo pipefail
umask 077

DOCKER="${DOCKER:-docker}"
AGE="${AGE:-age}"
MONGO=mongodb
MONGO_PORT=27017
KEEP=7
OUT=
RECIPIENTS=
COMPOSE_DIR=
DRY_RUN=0
USER_VAR="${MONGO_USER_VAR:-MONGO_INITDB_ROOT_USERNAME}"
PASS_VAR="${MONGO_PASSWORD_VAR:-MONGO_INITDB_ROOT_PASSWORD}"

die() { echo "backup: $*" >&2; exit 1; }
say() { echo "[$(date -u +%H:%M:%SZ)] $*"; }
while [ $# -gt 0 ]; do
  case "$1" in
    --recipients) RECIPIENTS="$2"; shift 2 ;;
    --out) OUT="$2"; shift 2 ;;
    --compose-dir) COMPOSE_DIR="$2"; shift 2 ;;
    --mongo) MONGO="$2"; shift 2 ;;
    --keep) KEEP="$2"; shift 2 ;;
    --mongo-port) MONGO_PORT="$2"; shift 2 ;;
    --dry-run) DRY_RUN=1; shift ;;
    -h|--help) sed -n '2,/^set -euo/p' "$0" | sed '$d; s/^# \{0,1\}//'; exit 0 ;;
    *) die "unknown option $1" ;;
  esac
done
[ -n "$RECIPIENTS" ] && [ -r "$RECIPIENTS" ] || die "--recipients <file with the owner's age public key> is required"
if grep -q 'AGE-SECRET-KEY' "$RECIPIENTS"; then die "$RECIPIENTS holds a private key: only the public key belongs on this host"; fi
grep -q '^age1' "$RECIPIENTS" || die "$RECIPIENTS holds no age public key (age1...)"
[ -n "$OUT" ] || die "--out <directory> is required"
[[ "$KEEP" =~ ^[0-9]+$ ]] && [ "$KEEP" -ge 1 ] || die "--keep must be a number of at least 1"
command -v "$AGE" >/dev/null || die "age is not installed (see the runbook)"
command -v sha256sum >/dev/null || die "sha256sum is missing"
"$DOCKER" inspect "$MONGO" >/dev/null 2>&1 || die "no container named $MONGO"

# The credentials must be in the container's environment; checked there,
# never printed
"$DOCKER" exec -e UV="$USER_VAR" -e PV="$PASS_VAR" "$MONGO" sh -c 'eval "u=\${$UV:-}; p=\${$PV:-}"; [ -n "$u" ] && [ -n "$p" ]' \
  || die "the $MONGO container has no $USER_VAR / $PASS_VAR in its environment"
"$DOCKER" exec "$MONGO" sh -c 'command -v mongodump >/dev/null' || die "mongodump is not in the $MONGO container"

if [ -z "$COMPOSE_DIR" ]; then
  COMPOSE_DIR=$("$DOCKER" inspect -f '{{ index .Config.Labels "com.docker.compose.project.working_dir" }}' "$MONGO" 2>/dev/null || true)
fi

# Configuration the containers mount: every bind mount whose destination is
# configuration (not data, not TLS keys)
mounts() { "$DOCKER" ps --format '{{.Names}}' | while read -r c; do
  "$DOCKER" inspect -f '{{range .Mounts}}{{if eq .Type "bind"}}{{.Source}} {{.Destination}}{{"\n"}}{{end}}{{end}}' "$c" | sed "/^$/d; s#^#$c #"; done; }
CONFIG_PATHS=()
TLS_PATHS=()
while read -r name src dest; do
  [ -n "${src:-}" ] || continue
  case "$dest" in
    /etc/letsencrypt|*/ssl|*/certs) TLS_PATHS+=("$name $src -> $dest") ;;
    */mosquitto.conf|*/conf.d|/etc/nginx/*|*/includes|/etc/mongo|/docker-entrypoint-initdb.d) CONFIG_PATHS+=("$src") ;;
  esac
done < <(mounts)
CONFIG_PATHS=($(printf '%s\n' "${CONFIG_PATHS[@]}" | sed '/^$/d' | sort -u || true))
if [ -n "$COMPOSE_DIR" ]; then
  for f in "$COMPOSE_DIR"/docker-compose.yaml "$COMPOSE_DIR"/docker-compose.yml "$COMPOSE_DIR"/compose.yaml "$COMPOSE_DIR"/compose.yml; do
    [ -f "$f" ] && CONFIG_PATHS+=("$f")
  done
fi

RUN="$OUT/$(date -u +%Y%m%dT%H%M%SZ)"
say "backup to $RUN"
say "MongoDB container: $MONGO ($("$DOCKER" inspect -f '{{.Config.Image}}' "$MONGO"))"
say "configuration: ${#CONFIG_PATHS[@]} path(s)"; printf '  %s\n' "${CONFIG_PATHS[@]}"
say "TLS material (locations only):"; printf '  %s\n' "${TLS_PATHS[@]}"
if [ "$DRY_RUN" = 1 ]; then say "dry run: nothing written"; exit 0; fi

mkdir -p -- "$OUT"
# Exclusive: a second run in the same second stops here and leaves the
# first run's directory alone
mkdir -- "$RUN" 2>/dev/null || die "$RUN already exists (another backup in the same second?); try again"
DONE=0
# A run that does not finish leaves nothing behind: only the directory this
# run created
trap '[ "$DONE" = 1 ] || rm -rf -- "$RUN"' EXIT
need=$("$DOCKER" exec "$MONGO" sh -c 'du -sm /data/db 2>/dev/null | cut -f1' || echo 0)
free=$(df -Pm "$RUN" | awk 'NR==2 {print $4}')
[ "$free" -gt "$((need / 2 + 200))" ] || die "not enough free space in $OUT ($free MB free, data $need MB)"

# 1. MongoDB: every database (the app's, the users, the auth schema) in one
#    archive; oplog not used (standalone server)
say "mongodump (inside the container) | age"
STAGE="$RUN/.stage"; mkdir -p "$STAGE"
"$DOCKER" exec -e UV="$USER_VAR" -e PV="$PASS_VAR" -e PORT="$MONGO_PORT" "$MONGO" sh -c '
  set -e; umask 077
  eval "u=\${$UV}; p=\${$PV}"
  f=$(mktemp)
  trap "rm -f $f" EXIT
  printf "password: \"%s\"\n" "$(printf %s "$p" | sed "s/[\\\\\"]/\\\\&/g")" > "$f"
  mongodump --config "$f" --port "$PORT" --username "$u" --authenticationDatabase admin --archive --gzip
' 2> "$STAGE/mongodump.log" | "$AGE" -R "$RECIPIENTS" -o "$RUN/mongodb.archive.gz.age" \
  || { sed 's/^/  /' "$STAGE/mongodump.log" | tail -5 >&2; die "mongodump failed"; }
grep -q 'done dumping' "$STAGE/mongodump.log" || die "mongodump wrote nothing"
say "  $(grep -c 'done dumping' "$STAGE/mongodump.log") collections, $(du -h "$RUN/mongodb.archive.gz.age" | cut -f1) encrypted"

# 2. Configuration and manifest
say "configuration, image tags and TLS locations | age"
{
  echo "created: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "docker: $("$DOCKER" version --format '{{.Server.Version}}' 2>/dev/null || echo unknown)"
  echo "mongodb container: $MONGO"
  echo "mongodb server: $("$DOCKER" exec "$MONGO" mongod --version 2>/dev/null | head -1)"
  echo "compose dir: ${COMPOSE_DIR:-unknown}"
  echo
  echo "containers (name, image, image id):"
  "$DOCKER" ps --format '{{.Names}}' | while read -r c; do echo "  $c $("$DOCKER" inspect -f '{{.Config.Image}} {{.Image}}' "$c")"; done
  echo
  echo "TLS material (not copied):"
  printf '  %s\n' "${TLS_PATHS[@]}"
  for d in $(printf '%s\n' "${TLS_PATHS[@]}" | awk '{print $2}' | sort -u); do
    find "$d" -name 'fullchain*.pem' -o -name 'cert*.pem' 2>/dev/null | while read -r p; do
      [ -r "$p" ] && echo "  $p $(openssl x509 -noout -enddate -in "$p" 2>/dev/null)"; done
  done
  echo
  echo "collections dumped:"
  sed -n 's/.*done dumping \(.*\)/  \1/p' "$STAGE/mongodump.log"
} > "$STAGE/MANIFEST.txt"
cp "$STAGE/mongodump.log" "$STAGE/mongodump.log.txt"
TAR_ARGS=(-C "$STAGE" MANIFEST.txt mongodump.log.txt)
for p in "${CONFIG_PATHS[@]}"; do TAR_ARGS+=(-C / "${p#/}"); done
tar --warning=no-file-changed -czf - "${TAR_ARGS[@]}" 2> "$STAGE/tar.log" | "$AGE" -R "$RECIPIENTS" -o "$RUN/config.tar.gz.age" \
  || { cat "$STAGE/tar.log" >&2; die "configuration capture failed (unreadable files need sudo, see the runbook)"; }
rm -rf "$STAGE"

# 3. Checksums of what leaves the host
( cd "$RUN" && sha256sum mongodb.archive.gz.age config.tar.gz.age > SHA256SUMS )
say "SHA256SUMS written"

# 4. Local retention: keep the newest --keep runs made by this script
ls -1d "$OUT"/20[0-9][0-9][01][0-9][0-3][0-9]T[0-9][0-9][0-9][0-9][0-9][0-9]Z 2>/dev/null | sort | head -n -"$KEEP" | while read -r old; do
  say "removing old local backup $(basename "$old")"; rm -rf -- "$old"
done
DONE=1
say "done: $RUN (copy it off the host, see the runbook)"
