#!/usr/bin/env bash
# Puts a backup into a NEW database beside the existing ones. It never writes to
# a database that already exists, so it's safe to run against any server.
#
#   scripts/restore-db.sh <backup.dump.age> --key <key file> --to <postgres url>
#   scripts/restore-db.sh <backup.dump> --to <postgres url>          (not encrypted)
#
# --name <database>  what to call the new one (default: restored_<date>_<time>)
#
# The URL can point at any database on the server; only its last part changes.
# Needs age, and either Postgres 18+ client tools or Docker.
# Full steps: docs/BACKUPS.md
set -euo pipefail

PG_IMAGE="${PG_IMAGE:-postgis/postgis:18-3.6}"
file='' key='' url='' name="restored_$(date -u +%Y%m%d_%H%M%S)"

die() { echo "restore: $*" >&2; exit 1; }

while [ $# -gt 0 ]; do
  case "$1" in
    --key|--to|--name)
      [ $# -ge 2 ] || die "$1 needs a value"
      case "$1" in --key) key=$2 ;; --to) url=$2 ;; --name) name=$2 ;; esac
      shift 2 ;;
    -*) die "unknown option $1" ;;
    *) file=$1; shift ;;
  esac
done

[ -f "$file" ] || die "no backup file given (or it isn't there)"
[[ "$url" =~ ^postgres(ql)?:// ]] || die "--to must be a postgres:// address"
[[ "$name" =~ ^[a-z_][a-z0-9_]*$ ]] || die "--name: lower case letters, digits and _ only"

# Runs a Postgres tool: the local one if it's new enough, else the one in Docker.
local_major=$(pg_restore --version 2>/dev/null | sed -E 's/^[^0-9]*([0-9]+).*/\1/' || true)
pg() {
  if [ "${local_major:-0}" -ge 18 ]; then
    PGSSLMODE="${PGSSLMODE:-prefer}" "$@"
  else
    docker run --rm -i --network host -e PGSSLMODE="${PGSSLMODE:-prefer}" "$PG_IMAGE" "$@"
  fi
}
if [ "${local_major:-0}" -lt 18 ] && ! command -v docker >/dev/null; then
  die "needs Postgres 18 tools (brew install libpq, then add it to PATH) or Docker"
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
dump=$file
if [[ "$file" == *.age ]]; then
  [ -f "$key" ] || die "--key: the file with the AGE-SECRET-KEY line"
  command -v age >/dev/null || die "needs age (brew install age)"
  dump="$work/backup.dump"
  age --decrypt -i "$key" -o "$dump" "$file"
fi

# The same address with the new database's name in it.
base=${url%%\?*}
query=''
[[ "$url" == *\?* ]] && query="?${url#*\?}"
[[ "$base" =~ ^[a-z]+://[^/]+ ]] || die "couldn't read the address"
target="${BASH_REMATCH[0]}/$name$query"

# template0: an empty database, so nothing in the backup is already there.
pg psql "$url" -X -q -v ON_ERROR_STOP=1 -c "create database $name template template0"
echo "restore: created $name"
pg pg_restore --exit-on-error --no-owner --no-acl -d "$target" < "$dump"

# An empty or half-made copy is a failure, not a restore. The counts go nowhere:
# this also runs in public CI logs.
ok=$(pg psql "$target" -X -At -v ON_ERROR_STOP=1 -c \
  "select exists (select from users) and exists (select from pins where st_x(location::geometry) is not null) and to_regclass('pin_events') is not null and to_regclass('schema_migrations') is not null")
[ "$ok" = t ] || die "$name restored, but it has no people or no finds in it"
echo "restore: $name has its people, finds and history"
