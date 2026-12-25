#!/usr/bin/env bash
# The nightly backup (.github/workflows/backup.yml): copies the live database,
# proves the copy restores, encrypts it, saves it to a private R2 bucket, and
# clears out old ones. Setup and restoring: docs/BACKUPS.md
#
# THIS REPOSITORY IS PUBLIC, AND SO ARE ITS ACTIONS LOGS. The backup holds emails
# and password hashes. Never print a Postgres tool's own output (its errors can
# quote rows and name the server); say what went wrong with fail() instead, and
# never upload the dump as an artifact.
#
# Needs Docker, age, the aws CLI and node (GitHub's Ubuntu machines have all but age).
set -euo pipefail

: "${BACKUP_DATABASE_URL:=}" "${BACKUP_PUBLIC_KEY:=}" "${R2_ENDPOINT:=}" "${R2_ACCESS_KEY_ID:=}" "${R2_SECRET_ACCESS_KEY:=}"
BUCKET="${R2_BUCKET:-ffa-backups}"
PREFIX=nightly
export PG_IMAGE="${PG_IMAGE:-postgis/postgis:18-3.6}"
here=$(cd "$(dirname "$0")" && pwd)

fail() {
  echo "::error title=backup::$*"
  exit 1
}

# Pasted values pick up spaces and line ends.
trim() { printf '%s' "$1" | tr -d '[:space:]'; }
BACKUP_DATABASE_URL=$(trim "$BACKUP_DATABASE_URL")
BACKUP_PUBLIC_KEY=$(trim "$BACKUP_PUBLIC_KEY")
R2_ENDPOINT=$(trim "$R2_ENDPOINT")
AWS_ACCESS_KEY_ID=$(trim "$R2_ACCESS_KEY_ID")
AWS_SECRET_ACCESS_KEY=$(trim "$R2_SECRET_ACCESS_KEY")
export AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_DEFAULT_REGION=auto
# R2 doesn't take every checksum newer aws versions add on their own.
export AWS_REQUEST_CHECKSUM_CALCULATION=when_required AWS_RESPONSE_CHECKSUM_VALIDATION=when_required

missing=''
for v in BACKUP_DATABASE_URL BACKUP_PUBLIC_KEY R2_ENDPOINT R2_ACCESS_KEY_ID R2_SECRET_ACCESS_KEY; do
  [ -n "${!v}" ] || missing="$missing $v"
done
[ -z "$missing" ] || fail "these repository secrets aren't set:$missing (docs/BACKUPS.md)"
[[ "$BACKUP_DATABASE_URL" =~ ^postgres(ql)?:// ]] || fail "BACKUP_DATABASE_URL isn't a postgres:// address"
[[ "$BACKUP_DATABASE_URL" != *.railway.internal* ]] || fail "BACKUP_DATABASE_URL is Railway's internal address; use DATABASE_PUBLIC_URL"
[[ "$BACKUP_PUBLIC_KEY" =~ ^age1[a-z0-9]+$ ]] || fail "BACKUP_PUBLIC_KEY should be the public key, which starts with age1"
# Tried before anything else, so a bad key shows up at once.
age --encrypt -r "$BACKUP_PUBLIC_KEY" -o /dev/null < /dev/null 2>/dev/null \
  || fail "age $(age --version) can't use BACKUP_PUBLIC_KEY: it was copied incompletely, or it's from a newer version of age"
# Only the scheme and host: the dashboard also shows the address with the bucket on the end.
[[ "$R2_ENDPOINT" =~ ^https?://[^/]+ ]] || fail "R2_ENDPOINT should look like https://<account id>.r2.cloudflarestorage.com"
R2_ENDPOINT=${BASH_REMATCH[0]}

work=$(mktemp -d)
checker="ffa-backup-check-$$"
cleanup() {
  docker rm -f "$checker" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT

name="ffa-$(date -u +%Y-%m-%dT%H%M%SZ).dump.age"

echo "1/5 copying the database"
docker pull -q "$PG_IMAGE" >/dev/null || fail "couldn't fetch the Postgres tools ($PG_IMAGE)"
export BACKUP_DATABASE_URL
if ! docker run --rm --network host -e BACKUP_DATABASE_URL -e PGSSLMODE="${BACKUP_SSLMODE:-require}" -e PGCONNECT_TIMEOUT=30 \
  "$PG_IMAGE" sh -c 'pg_dump --format=custom --no-owner --no-acl "$BACKUP_DATABASE_URL"' \
  > "$work/db.dump" 2> "$work/dump.err"; then
  case "$(cat "$work/dump.err")" in
    *'password authentication failed'*) fail "the database refused the password in BACKUP_DATABASE_URL" ;;
    *'server version mismatch'*) fail "the database is newer than $PG_IMAGE; update PG_IMAGE" ;;
    *'could not translate host name'*|*'Connection refused'*|*'timeout expired'*|*'timed out'*)
      fail "couldn't reach the database (is public networking still on in Railway?)" ;;
    *) fail "pg_dump failed (its message isn't shown, because this log is public)" ;;
  esac
fi

echo "2/5 restoring the copy into a throwaway database"
docker run -d --name "$checker" -e POSTGRES_PASSWORD=check -p 127.0.0.1::5432 "$PG_IMAGE" >/dev/null
port=$(docker port "$checker" 5432/tcp | head -1 | sed 's/.*://')
# Over TCP: while the image sets itself up it only listens on its socket.
ready=''
for _ in $(seq 60); do
  if docker exec "$checker" pg_isready -q -h 127.0.0.1 -U postgres; then ready=1; break; fi
  sleep 1
done
[ -n "$ready" ] || fail "the throwaway database didn't start"
if ! "$here/restore-db.sh" "$work/db.dump" --to "postgres://postgres:check@127.0.0.1:$port/postgres" --name backup_check \
  > "$work/restore.log" 2>&1; then
  fail "the copy didn't restore, so it wasn't saved (details aren't shown, because this log is public)"
fi

echo "3/5 encrypting"
age --encrypt -r "$BACKUP_PUBLIC_KEY" -o "$work/$name" "$work/db.dump" 2>/dev/null || fail "encrypting the copy failed"
rm -f "$work/db.dump"

echo "4/5 saving to R2"
r2() { aws --endpoint-url "$R2_ENDPOINT" "$@" 2> "$work/r2.err"; }
r2_fail() {
  case "$(cat "$work/r2.err")" in
    *NoSuchBucket*) fail "there's no bucket called $BUCKET at R2_ENDPOINT" ;;
    *AccessDenied*|*InvalidAccessKeyId*|*SignatureDoesNotMatch*|*Unauthorized*|*InvalidArgument*)
      fail "R2 refused the key: check R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY, and that the token has Object Read & Write on $BUCKET" ;;
    *) fail "$1" ;;
  esac
}
r2 s3 cp --only-show-errors "$work/$name" "s3://$BUCKET/$PREFIX/$name" || r2_fail "the upload to R2 failed"
r2 s3 cp --only-show-errors "s3://$BUCKET/$PREFIX/$name" "$work/back" || r2_fail "the backup couldn't be read back from R2"
cmp -s "$work/$name" "$work/back" || fail "what R2 stored doesn't match what was sent"

# Only reached once tonight's copy is safe, so a broken job never clears the shelf.
echo "5/5 clearing out old backups"
r2 s3api list-objects-v2 --bucket "$BUCKET" --prefix "$PREFIX/" --query 'Contents[].Key' --output text > "$work/keys" || r2_fail "couldn't list the backups"
tr '\t' '\n' < "$work/keys" | sed "s|^$PREFIX/||" | node "$here/backup-retention.mjs" > "$work/old"
while read -r old; do
  r2 s3 rm --only-show-errors "s3://$BUCKET/$PREFIX/$old" || r2_fail "couldn't delete an old backup"
done < "$work/old"

echo "saved $name and checked that it restores"
