# MC Panel

A self-hosted web panel for managing Minecraft servers on your own machine.

## Features

- **Multi-user with roles** — admin sees and manages every server; regular users manage only their own
- **Server lifecycle** — create, start, stop, force-kill, delete
- **Bring your own `server.jar`** — download it from minecraft.net and upload it through the panel
- **Live console** — read the log and type commands in the browser (WebSocket)
- **Online players** — see who is currently on each server
- **Config editor** — friendly `server.properties` editor (key/value table)
- **File manager** — browse, edit, upload, and delete files in the server directory
- **Backups** — one-click zip backup, restore, download, delete
- **Resource monitoring** — per-server CPU/RAM plus machine-wide stats
- **English + فارسی** — language switch with full RTL layout

See `deploy/README.md` for step-by-step deployment on a Debian server (systemd,
firewall, HTTPS) and `deploy/mc-panel.service` for the systemd unit.

## Requirements

- Node.js 18+
- Java (for the Minecraft servers themselves)

## Setup

```bash
# 1. backend
cd server
npm install

# 2. frontend
cd ../client
npm install

# 3. build the frontend (optional — for production-style serving)
npm run build
```

## Run

Development (hot-reloading frontend on :5173, API on :3001):

```bash
# terminal 1
cd server && npm run dev

# terminal 2
cd client && npm run dev
# open http://localhost:5173
```

Production (backend serves the built frontend on :3001):

```bash
cd server && npm start
# open http://localhost:3001
```

On first launch the panel asks you to create the admin account.

## Configuration (environment variables)

| Variable          | Default            | Description                          |
| ----------------- | ------------------ | ------------------------------------ |
| `PORT`            | `3001`             | HTTP port of the panel               |
| `PANEL_DATA_DIR`  | `server/data`      | Where users/servers/backups are kept |
| `PANEL_JWT_SECRET`| generated + stored | JWT signing secret                   |

## Where things live

```
server/data/
├── panel.json        # users + server metadata
├── servers/<id>/     # each Minecraft server (world, server.jar, server.properties, …)
└── backups/<id>/     # zip backups per server
```

## Notes

- Creating a server writes `eula.txt` with `eula=true` — you accept the Minecraft EULA by using the panel.
- `server.properties` and `server.jar` can only be changed while the server is stopped.
- The panel must run on the same Linux machine as the Minecraft servers (it reads `/proc` for stats).
