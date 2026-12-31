#!/usr/bin/env bash
# Runs the test suite against the MongoDB the live service runs: the
# server version and feature compatibility below, in a throwaway
# container with no published port beyond localhost. The in-memory server
# that npm test uses is newer and accepts queries the live database
# refuses.
#
# Usage: test/prod-mongo.sh [TEST_FILES pattern]
# DOCKER=podman works too.
set -euo pipefail
DOCKER="${DOCKER:-docker}"
VERSION="${PROD_MONGO_VERSION:-5.0.11}"
FCV="${PROD_MONGO_FCV:-4.4}"
PORT="${PROD_MONGO_PORT:-27091}"
name="web-test-mongo-$$"
cleanup() { "$DOCKER" rm -f "$name" >/dev/null 2>&1 || true; }
trap cleanup EXIT
"$DOCKER" run -d --rm --name "$name" -p "127.0.0.1:$PORT:27017" "docker.io/library/mongo:$VERSION" >/dev/null
for _ in $(seq 1 30); do
  "$DOCKER" exec "$name" mongo --quiet --eval 'db.runCommand({ping:1}).ok' 2>/dev/null | grep -q 1 && break
  sleep 1
done
"$DOCKER" exec "$name" mongo --quiet admin --eval "db.adminCommand({setFeatureCompatibilityVersion: '$FCV'}).ok" | grep -q 1
echo "MongoDB $VERSION at feature compatibility $FCV"
TEST_MONGO_URI="mongodb://127.0.0.1:$PORT" TEST_FILES="${1:-${TEST_FILES:-}}" node "$(dirname "$0")/run.js"
