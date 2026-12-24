#!/usr/bin/env bash
# Restore test for a backup made by backup.sh. Run it where the owner's age
# private key is, never on the production host.
#
#  1. checks SHA256SUMS
#  2. starts a scratch MongoDB (the server version recorded in the backup,
#     no published ports, its own volume)
#  3. streams the decrypted dump into it (no plain-text copy on disk)
#  4. counts collections and documents per database and compares them with
#     the counts mongodump reported when the backup was made
#  5. lists the configuration files in the backup
#  6. deletes the scratch container and its volume, whatever the outcome
#     (only those this run created: a --name already in use is refused)
#
# Usage:
#   scripts/backup/restore-test.sh --identity <age private key file> <backup dir>
# DOCKER=podman works too. Counts are printed only as matched / not matched
# per collection unless --show-counts is given.
set -euo pipefail
umask 077

DOCKER="${DOCKER:-docker}"
AGE="${AGE:-age}"
IDENTITY=
SHOW=0
DIR=
NAME="restore-test-$$"
die() { echo "restore-test: $*" >&2; exit 1; }
say() { echo "[$(date -u +%H:%M:%SZ)] $*"; }
while [ $# -gt 0 ]; do
  case "$1" in
    --identity) IDENTITY="$2"; shift 2 ;;
    --show-counts) SHOW=1; shift ;;
    --name) NAME="$2"; shift 2 ;;
    -h|--help) sed -n '2,/^set -euo/p' "$0" | sed '$d; s/^# \{0,1\}//'; exit 0 ;;
    *) DIR="$1"; shift ;;
  esac
done
[ -n "$DIR" ] && [ -d "$DIR" ] || die "give the backup directory"
[ -r "$IDENTITY" ] || die "--identity <age private key file> is required"

say "checksums"
( cd "$DIR" && sha256sum -c SHA256SUMS ) || die "checksum mismatch: do not use this backup"

# Never reuse (and so never delete) a container or volume this run did not
# create
if "$DOCKER" container inspect "$NAME" >/dev/null 2>&1; then die "a container named $NAME already exists; choose another --name"; fi
if "$DOCKER" volume inspect "$NAME" >/dev/null 2>&1; then die "a volume named $NAME already exists; choose another --name"; fi

WORK=$(mktemp -d)
MADE_CONTAINER=0
MADE_VOLUME=0
cleanup() {
  if [ "$MADE_CONTAINER" = 1 ]; then "$DOCKER" rm -f -v "$NAME" >/dev/null 2>&1 || true; fi
  if [ "$MADE_VOLUME" = 1 ]; then "$DOCKER" volume rm -f "$NAME" >/dev/null 2>&1 || true; fi
  rm -rf -- "$WORK"
}
trap cleanup EXIT

say "manifest and configuration"
"$AGE" -d -i "$IDENTITY" "$DIR/config.tar.gz.age" | tar -xzf - -C "$WORK" MANIFEST.txt
"$AGE" -d -i "$IDENTITY" "$DIR/config.tar.gz.age" | tar -tzf - | grep -v -e '^MANIFEST.txt$' -e '^mongodump.log.txt$' | sed 's/^/  /'
VERSION=$(sed -n 's/^mongodb server: db version v\([0-9.]*\).*/\1/p' "$WORK/MANIFEST.txt")
[ -n "$VERSION" ] || die "no server version in the manifest"
grep -E '^(created|docker|mongodb server):' "$WORK/MANIFEST.txt" | sed 's/^/  /'

say "scratch MongoDB $VERSION ($NAME)"
"$DOCKER" volume create "$NAME" >/dev/null || die "could not create the volume $NAME"
MADE_VOLUME=1
"$DOCKER" run -d --name "$NAME" --network none -v "$NAME":/data/db "docker.io/library/mongo:$VERSION" >/dev/null \
  || die "could not start the scratch MongoDB (if a container $NAME was left behind, remove it with: $DOCKER rm -f -v $NAME)"
MADE_CONTAINER=1
SHELL_BIN=$("$DOCKER" exec "$NAME" sh -c 'command -v mongosh || command -v mongo')
for i in $(seq 60); do "$DOCKER" exec "$NAME" "$SHELL_BIN" --quiet --eval 'db.runCommand({ping:1}).ok' 2>/dev/null | grep -q 1 && break; sleep 1; done

say "restore (decrypted stream, no copy on disk)"
t0=$(date +%s)
"$AGE" -d -i "$IDENTITY" "$DIR/mongodb.archive.gz.age" \
  | "$DOCKER" exec -i "$NAME" mongorestore --archive --gzip --stopOnError --nsExclude 'admin.system.*' 2> "$WORK/restore.log" \
  || { tail -5 "$WORK/restore.log" >&2; die "mongorestore failed"; }
say "  $(grep -o '[0-9]* document(s) restored successfully' "$WORK/restore.log" | tail -1), $(grep -o '[0-9]* document(s) failed to restore' "$WORK/restore.log" | tail -1) in $(( $(date +%s) - t0 ))s"

say "compare collections and documents with the backup"
"$DOCKER" exec "$NAME" "$SHELL_BIN" --quiet --eval '
  db.getMongo().getDBNames().forEach(function (d) {
    if (d === "local" || d === "config") return;
    var x = db.getSiblingDB(d);
    x.getCollectionNames().forEach(function (c) {
      if (c.indexOf("system.") === 0) return;
      print(d + "." + c + " " + x.getCollection(c).countDocuments({}));
    });
  });' > "$WORK/restored.txt"
sed -n 's/^  \([^ ]*\) (\([0-9]*\) documents*)$/\1 \2/p' "$WORK/MANIFEST.txt" | grep -v '^admin\.system\.' | sort > "$WORK/expected.txt"
sort -o "$WORK/restored.txt" "$WORK/restored.txt"
bad=0
while read -r ns n; do
  got=$(awk -v ns="$ns" '$1 == ns {print $2}' "$WORK/restored.txt")
  if [ "$got" = "$n" ]; then r=matched; else r="NOT MATCHED"; bad=1; fi
  if [ "$SHOW" = 1 ]; then echo "  $ns $n -> ${got:-missing} $r"; else echo "  $ns $r"; fi
done < "$WORK/expected.txt"
extra=$(comm -13 <(cut -d' ' -f1 "$WORK/expected.txt") <(cut -d' ' -f1 "$WORK/restored.txt"))
[ -z "$extra" ] || { echo "  not in the backup's list: $extra"; bad=1; }
echo "  $(wc -l < "$WORK/expected.txt") collections in the backup, $(wc -l < "$WORK/restored.txt") restored"
[ "$bad" = 0 ] || die "restore test FAILED"
say "restore test passed; removing the scratch copy"
