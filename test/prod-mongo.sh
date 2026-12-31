#!/usr/bin/env bash
# Runs the test suite against a chosen MongoDB server version and feature
# compatibility, in a throwaway container with no published port beyond
# localhost. Set PROD_MONGO_VERSION and PROD_MONGO_FCV to match the server
# you deploy to: the in-memory server that npm test uses may be newer and
# accept queries an older server or feature compatibility refuses.
#
# The server runs with access control. The suite connects as a user with
# data rights on any database but no server or user administration
# (the tests make scratch databases of their own); then the app-user
# suite runs as a user with only readWrite on users, the narrowest role
# the web app needs.
#
# Usage: test/prod-mongo.sh [TEST_FILES pattern]
#   PROD_MONGO_VERSION  server image tag (default 5.0.11)
#   PROD_MONGO_FCV      feature compatibility (default: the version's own)
#   PROD_MONGO_PORT     port on 127.0.0.1 (default 27091)
#   DOCKER=podman works too.
set -euo pipefail
DOCKER="${DOCKER:-docker}"
VERSION="${PROD_MONGO_VERSION:-5.0.11}"
FCV="${PROD_MONGO_FCV:-$(echo "$VERSION" | cut -d. -f1,2)}"
PORT="${PROD_MONGO_PORT:-27091}"
name="web-test-mongo-$$"
cleanup() { "$DOCKER" rm -f -v "$name" >/dev/null 2>&1 || true; }
trap cleanup EXIT
# Throwaway passwords, hexadecimal so they need no quoting anywhere. The
# root one reaches the container through its environment only
MONGO_INITDB_ROOT_PASSWORD=$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')
app_password=$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')
tests_password=$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')
export MONGO_INITDB_ROOT_PASSWORD
"$DOCKER" run -d --rm --name "$name" -p "127.0.0.1:$PORT:27017" \
  -e MONGO_INITDB_ROOT_USERNAME=root -e MONGO_INITDB_ROOT_PASSWORD \
  "docker.io/library/mongo:$VERSION" >/dev/null
# 6.0 and later ship only mongosh; 5.0 has both
shell=$("$DOCKER" exec "$name" sh -c 'command -v mongosh || command -v mongo')
# Runs the script on standard input as root. The root password goes to
# the shell on standard input, never on a command line
as_root() {
  { printf 'if (!db.getSiblingDB("admin").auth("root", "%s")) quit(1);\n' "$MONGO_INITDB_ROOT_PASSWORD"; cat; } |
    "$DOCKER" exec -i "$name" "$shell" --quiet --norc admin
}
# The image's entrypoint starts the server twice: first on the
# container's localhost only, to create the root user, then for real.
# Wait for the entrypoint's line that the first one is done, then until
# the root user can sign in to the second
ready=0
for _ in $(seq 1 120); do
  case "$("$DOCKER" logs "$name" 2>&1)" in
    *'MongoDB init process complete'*) ;;
    *) sleep 0.5; continue ;;
  esac
  # Captured first: with pipefail, grep -q stopping early would fail the pipe
  out=$(echo 'print("ready: " + db.runCommand({ ping: 1 }).ok)' | as_root 2>/dev/null) || true
  if printf '%s\n' "$out" | grep -q 'ready: 1$'; then
    ready=1
    break
  fi
  sleep 0.5
done
[ "$ready" = 1 ] || { echo "MongoDB $VERSION did not start" >&2; exit 1; }
major=${FCV%%.*}
confirm=""
[ "$major" -ge 7 ] && confirm=", confirm: true"
setup=$(as_root <<EOF
var r = db.adminCommand({ setFeatureCompatibilityVersion: "$FCV"$confirm });
if (r.ok !== 1) { print("setFeatureCompatibilityVersion: " + r.errmsg); quit(1); }
print("fcv: " + db.adminCommand({ getParameter: 1, featureCompatibilityVersion: 1 }).featureCompatibilityVersion.version);
db.getSiblingDB("users").createUser({ user: "web", pwd: "$app_password", roles: [{ role: "readWrite", db: "users" }] });
db.getSiblingDB("admin").createUser({ user: "tests", pwd: "$tests_password", roles: ["readWriteAnyDatabase", "dbAdminAnyDatabase"] });
print("user: web");
EOF
) || true
# mongosh echoes a prompt before each line it reads: match the line ends
if ! printf '%s\n' "$setup" | grep -q "fcv: $FCV\$" || ! printf '%s\n' "$setup" | grep -q "user: web\$"; then
  printf '%s\n' "$setup" | grep -v -i password >&2
  echo "could not set up MongoDB $VERSION at feature compatibility $FCV" >&2
  exit 1
fi
echo "MongoDB $VERSION at feature compatibility $FCV"
status=0
TEST_MONGO_URI="mongodb://tests:$tests_password@127.0.0.1:$PORT/?authSource=admin" \
  TEST_MONGO_ROLES="dbAdminAnyDatabase@admin,readWriteAnyDatabase@admin" \
  TEST_FILES="${1:-${TEST_FILES:-}}" node "$(dirname "$0")/run.js" || status=1
# The app's own user: readWrite on users only
echo "The app-user suite, as a user with readWrite on users only"
TEST_MONGO_URI="mongodb://web:$app_password@127.0.0.1:$PORT" \
  TEST_MONGO_ROLES="readWrite@users" SUITES=app-user TEST_FILES= node "$(dirname "$0")/run.js" || status=1
exit "$status"
