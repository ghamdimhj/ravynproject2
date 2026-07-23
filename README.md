# Huddle — Webapp

A social fitness challenge webapp: join a challenge with friends, log activity,
watch a live leaderboard, and earn badges. Built for the Ravyn Academy Summer
Bootcamp 2026, Project 2 (Pocket Foundry client engagement).

This is a **real, functional full-stack app** — not a mockup:
- Node.js backend (built-in `http` module, zero external dependencies)
- **SQLite database** (Node's built-in `node:sqlite`) — data persists across
  restarts and survives a page refresh
- Vanilla JS frontend, no build step required

## Run it locally

Requires **Node.js 22.5 or newer** (for built-in SQLite support).

```bash
node server.js
```

Then open **http://localhost:3000** in your browser. The database file
(`huddle.db`) is created automatically on first run, seeded with 5 demo users,
3 challenges, and some starter activity.

There's no login system by design (see the Scope of Work for why) — use the
"You're viewing as" dropdown in the top bar to switch between the 5 demo
users and see the social/leaderboard features from different angles.

## Deploying it to a public URL

This app has **zero npm dependencies**, so any Node host works with no build
configuration. Three easy options:

### Option A — Render.com (recommended, free tier)
1. Push this folder to a GitHub repository.
2. On [render.com](https://render.com), click **New > Web Service** and
   connect the repo.
3. Set:
   - **Build command:** (leave blank — nothing to install)
   - **Start command:** `node server.js`
   - **Node version:** 22 or newer (set `NODE_VERSION=22` under Environment)
4. Deploy. Render gives you a public URL like `https://huddle-xxxx.onrender.com`.

### Option B — Railway.app
1. Push this folder to GitHub, then **New Project > Deploy from GitHub repo**
   on [railway.app](https://railway.app).
2. Railway auto-detects Node and runs `npm start`. No extra config needed.
3. Under Settings, generate a public domain.

### Option C — Fly.io
1. Install the `flyctl` CLI and run `fly launch` in this folder.
2. Accept the defaults (it will detect a Node app).
3. `fly deploy` — you'll get a `https://your-app.fly.dev` URL.

**Note on the database:** `huddle.db` is a file on disk. Render/Railway/Fly's
free tiers use ephemeral disks by default, meaning the file resets on
redeploys (not on normal restarts). That's fine for a bootcamp demo. For a
real production launch, the natural next step (documented in the Design &
Architecture doc) is swapping in a managed Postgres instance — the code is
structured so only the data-access layer in `server.js` would need to change.

## Project structure

```
huddle-app/
├── server.js        # backend: HTTP server + SQLite + REST API
├── package.json
├── public/
│   ├── index.html   # single-page app shell
│   ├── styles.css
│   └── app.js       # frontend logic (fetch calls to /api/*)
└── huddle.db        # created automatically on first run
```

## API reference

| Method | Path                        | Description                              |
|--------|-----------------------------|-------------------------------------------|
| GET    | `/api/users`                 | List demo users (for the persona switcher) |
| GET    | `/api/profile?userId=1`      | Profile stats + badges for a user          |
| GET    | `/api/challenges?userId=1`   | All challenges, with join/rank status      |
| POST   | `/api/challenges/:id/join`   | Join a challenge (`{ userId }`)            |
| POST   | `/api/activity`               | Log activity (`{ userId, type, value }`)  |
| GET    | `/api/feed`                   | Recent friend activity feed                |
