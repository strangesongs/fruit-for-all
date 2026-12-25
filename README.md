# fruit for all

**fruit for all** is an open source, community-built map of street fruit you can actually pick — trees, bushes, and vines on public land where anyone can forage. Find it, pick it, share it.

Live at **[fruitforall.app](https://fruitforall.app)** &nbsp;·&nbsp; questions? **[admin@fruitforall.app](mailto:admin@fruitforall.app)**

---

## what it does

- Browse a live map of user-submitted fruit trees
- Sign up and add fruit near your current location
- Show one kind of fruit at a time
- Anyone (no account required) can browse the map

## stack

| Layer | Tech |
|---|---|
| Frontend | React (class components), React-Leaflet, esbuild |
| Backend | Node.js, Express 5 |
| Database | Postgres + PostGIS (Railway), raw `pg` |
| Auth | JWT 7-day, bcrypt |
| Email | Resend |
| Hosting | Railway |

## documentation

| Doc | What it’s for |
|-----|----------------|
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How the app and API fit together, data model, PWA |
| [docs/SECURITY.md](docs/SECURITY.md) | Reporting vulnerabilities, threat surface, operations |
| [CONTRIBUTING.md](CONTRIBUTING.md) | How to develop, test, and open PRs |
| [docs/README.md](docs/README.md) | Index of all of the above |

## local setup

### prerequisites

- Node.js 22
- A Postgres database with PostGIS (the dev database on Railway, or a local one)
- (Optional) Resend API key for email features

### 1. clone and install

```sh
git clone https://github.com/strangesongs/fruit-for-all.git
cd fruit-for-all
npm install
```

### 2. environment

```sh
cp .env.example .env
```

Edit `.env`:

```
NODE_ENV=development
JWT_SECRET=        # generate: openssl rand -base64 32
DATABASE_URL=      # the dev database, never production
REDIS_URL=         # optional — same rate limits across all Node processes
RESEND_API_KEY=    # optional — emails skipped if absent
APP_URL=http://localhost:3000
ADMIN_EMAIL=       # optional
```

### 3. database

```sh
npm run db:migrate   # applies server/db/migrations/ to DATABASE_URL (prints the host first)
```

`GET /health` returns `{ "status": "ok", "time": "…" }` for load balancers and uptime checks.

### 4. run

```sh
npm run dev        # client (port 3000) + server (port 8080)
npm run build      # production build to dist/
```

## production ops (multi-instance, tiles, cost)

- **Rate limits** — In-memory by default. Set `REDIS_URL` (e.g. Upstash or Redis on Railway) so all replicas share the same per-IP counters for auth, create-pin, and public `GET /api/pins/public`.
- **Stadia + OSM tiles** — The app uses Stadia-served tiles; traffic scales with **map drags and zooms**, not with your API. Monitor Stadia (or your tile provider) quotas and plan for a fallback or self-hosted tiles if usage grows.
- **Postgres** — map boxes use the spatial index on `pins` (`002_pins_box_index.sql`); one pool per process (`PG_POOL_MAX`, default 10).

## project structure

```
server.js
server/
  controllers/        # index.js, auth.js, pinsController.js
  schemas/            # pg/users.js, pg/pins.js, pg/admin.js, zone.js, validation.js, errors.js, schemas.js (re-exports)
  db/                 # postgres.js (pool), migrate.js, migrations/NNN_*.sql
  utils/html.js, utils/profanity.js
client/
  index.js            # esbuild entry
  map.jsx, sidebar.jsx, …
  utils/
  stylesheets/
```

Dependency updates: see [`.github/dependabot.yml`](.github/dependabot.yml). `npm audit` is run in CI (high severity; **warn** only - see [workflow](.github/workflows/ci.yml)).

## contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## license

GPL-3.0 — see [LICENSE](LICENSE). Forks must remain open source.

Place names in `server/data/place-names.csv` are © OpenStreetMap contributors (via Overture Maps), under the [ODbL](https://opendatacommons.org/licenses/odbl/1-0/).
