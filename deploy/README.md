# Deploying mc-panel on a Debian server

## 1. Install requirements (on the server)

```bash
# Node.js 20+ (as root or with sudo)
curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
apt-get install -y nodejs

# Java for the Minecraft servers (Minecraft 1.20.5+ needs Java 21)
apt-get install -y openjdk-21-jre-headless
```

## 2. Transfer the project

From this machine (adjust user/host):

```bash
cd /home/Javad/projects/tmp
tar --exclude='mc-panel/server/node_modules' --exclude='mc-panel/server/data' \
    -czf /tmp/mc-panel.tar.gz mc-panel
scp /tmp/mc-panel.tar.gz root@YOUR_SERVER_IP:/opt/
```

The frontend is already built (`client/dist/`) — no build step needed on the server.

## 3. Set it up on the server

```bash
cd /opt && tar xzf mc-panel.tar.gz

# dedicated unprivileged user to run the panel
useradd -r -m -d /opt/mc-panel mcpanel
chown -R mcpanel:mcpanel /opt/mc-panel

# install backend dependencies
cd /opt/mc-panel/server && npm install --omit=dev
```

## 4. Run it with systemd (starts on boot, restarts on crash)

```bash
cp /opt/mc-panel/deploy/mc-panel.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now mc-panel
systemctl status mc-panel
```

The panel now runs on port 3001. Open http://YOUR_SERVER_IP:3001 and create the admin account.

## 5. Firewall (recommended)

Only expose what you need:

```bash
apt-get install -y ufw
ufw allow 22/tcp      # ssh
ufw allow 3001/tcp    # the panel (skip if only using the Caddy domain below)
ufw allow 25565/tcp   # Minecraft players (repeat for more server ports)
ufw enable
```

## 6. HTTPS with a domain (strongly recommended if public)

The panel itself is password-protected, but login data still travels as plain
HTTP unless you add TLS. With a domain pointing at your server, Caddy gives you
automatic HTTPS in one line:

```bash
apt-get install -y caddy
# in /etc/caddy/Caddyfile:
#   panel.example.com {
#       reverse_proxy localhost:3001
#   }
systemctl reload caddy
```

## Updating later

Repeat step 2, then:

```bash
systemctl restart mc-panel
```

Your servers, users, and backups live in `/opt/mc-panel/server/data` and are
never touched by an update.
