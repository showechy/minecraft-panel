import express from 'express';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import archiver from 'archiver';
import AdmZip from 'adm-zip';
import { WebSocketServer } from 'ws';
import { Manager } from './src/manager.js';
import { PERMISSIONS } from './src/perms.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const PORT = parseInt(process.env.PORT || '3001', 10);
const DATA_DIR = process.env.PANEL_DATA_DIR || path.join(__dirname, 'data');
const secretFile = path.join(DATA_DIR, '.jwt-secret');
// Prefer an explicit secret from the env; otherwise generate one and persist it
// so sessions survive restarts.
let SECRET = process.env.PANEL_JWT_SECRET || null;
if (!SECRET) {
  if (fs.existsSync(secretFile)) {
    SECRET = fs.readFileSync(secretFile, 'utf8').trim();
  } else {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    SECRET = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretFile, SECRET);
  }
}

const manager = new Manager(DATA_DIR);

const app = express();
app.use(express.json({ limit: '2mb' }));

const upload = multer({
  storage: multer.diskStorage({
    destination: path.join(DATA_DIR, 'tmp'),
    filename: (req, file, cb) => cb(null, crypto.randomBytes(8).toString('hex') + path.extname(file.originalname)),
  }),
  limits: { fileSize: 1024 * 1024 * 1024 },
});
fs.mkdirSync(path.join(DATA_DIR, 'tmp'), { recursive: true });

// ---------------- auth ----------------
function publicUser(user) {
  const role = manager.roleById(user.roleId);
  return {
    id: user.id,
    username: user.username,
    roleId: user.roleId,
    roleName: role ? role.name : '—',
    permissions: manager.userPermissions(user),
  };
}

function makeToken(user) {
  return jwt.sign({ sub: user.id }, SECRET, { expiresIn: '7d' });
}

function auth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : req.query.token;
  if (!token) return res.status(401).json({ error: 'unauthorized' });
  try {
    const payload = jwt.verify(token, SECRET);
    const user = manager.users.find((u) => u.id === payload.sub);
    if (!user) return res.status(401).json({ error: 'unauthorized' });
    req.user = user;
    next();
  } catch {
    res.status(401).json({ error: 'unauthorized' });
  }
}

function requirePerm(perm) {
  return (req, res, next) => {
    if (!manager.userPermissions(req.user).includes(perm)) {
      return res.status(403).json({ error: `forbidden (missing permission: ${perm})` });
    }
    next();
  };
}

function asyncH(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

app.get('/api/health', (req, res) => res.json({ ok: true }));
app.get('/api/permissions', auth, (req, res) => res.json({ permissions: PERMISSIONS }));

// Simple brute-force protection: per-IP failed-login tracking
const loginAttempts = new Map(); // ip -> { count, firstAt, blockedUntil }
const MAX_LOGIN_FAILURES = 5;
const BLOCK_MS = 10 * 60 * 1000;
const FAIL_WINDOW = 10 * 60 * 1000;

function clientIp(req) {
  return req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket.remoteAddress;
}

function loginBlocked(req) {
  const rec = loginAttempts.get(clientIp(req));
  return rec && rec.blockedUntil > Date.now();
}

function recordLoginFailure(req) {
  const ip = clientIp(req);
  const now = Date.now();
  const rec = loginAttempts.get(ip) || { count: 0, firstAt: now, blockedUntil: 0 };
  if (now - rec.firstAt > FAIL_WINDOW) { rec.count = 0; rec.firstAt = now; }
  rec.count++;
  if (rec.count >= MAX_LOGIN_FAILURES) rec.blockedUntil = now + BLOCK_MS;
  loginAttempts.set(ip, rec);
}

function clearLoginFailures(req) {
  loginAttempts.delete(clientIp(req));
}

app.post('/api/auth/setup', asyncH(async (req, res) => {
  if (manager.users.length > 0) return res.status(400).json({ error: 'setup already completed' });
  const { username, password } = req.body || {};
  if (!username || !/^\w{3,32}$/.test(username)) return res.status(400).json({ error: 'username must be 3-32 word characters' });
  if (!password || password.length < 6) return res.status(400).json({ error: 'password must be at least 6 characters' });
  const adminRole = manager.roles.find((r) => r.name === 'Administrator');
  const user = { id: crypto.randomUUID(), username, hash: await bcrypt.hash(password, 10), roleId: adminRole.id, createdAt: Date.now() };
  manager.users.push(user);
  manager.db.save();
  res.json({ token: makeToken(user), user: publicUser(user) });
}));

app.post('/api/auth/login', asyncH(async (req, res) => {
  if (loginBlocked(req)) {
    return res.status(429).json({ error: 'too many failed attempts — try again in 10 minutes' });
  }
  const { username, password } = req.body || {};
  const user = manager.users.find((u) => u.username === username);
  if (!user || !(await bcrypt.compare(password || '', user.hash))) {
    recordLoginFailure(req);
    return res.status(401).json({ error: 'invalid credentials' });
  }
  clearLoginFailures(req);
  res.json({ token: makeToken(user), user: publicUser(user) });
}));

app.get('/api/auth/me', auth, (req, res) => {
  res.json({ user: publicUser(req.user) });
});

app.get('/api/auth/status', (req, res) => {
  res.json({ needsSetup: manager.users.length === 0 });
});

// ---------------- users (admin) ----------------
app.get('/api/admin/users', auth, requirePerm('users.manage'), (req, res) => {
  res.json({ users: manager.users.map(publicUser) });
});

app.post('/api/admin/users', auth, requirePerm('users.manage'), asyncH(async (req, res) => {
  const { username, password, roleId } = req.body || {};
  if (!username || !/^\w{3,32}$/.test(username)) return res.status(400).json({ error: 'invalid username' });
  if (!password || password.length < 6) return res.status(400).json({ error: 'password must be at least 6 characters' });
  if (manager.users.some((u) => u.username === username)) return res.status(400).json({ error: 'username taken' });
  if (!manager.roleById(roleId)) return res.status(400).json({ error: 'unknown role' });
  const user = { id: crypto.randomUUID(), username, hash: await bcrypt.hash(password, 10), roleId, createdAt: Date.now() };
  manager.users.push(user);
  manager.db.save();
  res.json({ user: publicUser(user) });
}));

app.patch('/api/admin/users/:id', auth, requirePerm('users.manage'), asyncH(async (req, res) => {
  const user = manager.users.find((u) => u.id === req.params.id);
  if (!user) return res.status(404).json({ error: 'not found' });
  const { password, roleId } = req.body || {};
  if (password) {
    if (password.length < 6) return res.status(400).json({ error: 'password must be at least 6 characters' });
    user.hash = await bcrypt.hash(password, 10);
  }
  if (roleId) {
    if (!manager.roleById(roleId)) return res.status(400).json({ error: 'unknown role' });
    if (user.id === req.user.id) return res.status(400).json({ error: 'you cannot change your own role' });
    user.roleId = roleId;
  }
  manager.db.save();
  res.json({ user: publicUser(user) });
}));

app.delete('/api/admin/users/:id', auth, requirePerm('users.manage'), (req, res) => {
  if (req.params.id === req.user.id) return res.status(400).json({ error: 'cannot delete yourself' });
  const user = manager.users.find((u) => u.id === req.params.id);
  if (!user) return res.status(404).json({ error: 'not found' });
  manager.users = manager.users.filter((u) => u.id !== req.params.id);
  manager.db.save();
  res.json({ ok: true });
});

// ---------------- roles ----------------
app.get('/api/roles', auth, (req, res) => {
  res.json({ roles: manager.roles.map((r) => ({ ...r, userCount: manager.users.filter((u) => u.roleId === r.id).length })) });
});

app.post('/api/roles', auth, requirePerm('roles.manage'), (req, res) => {
  try {
    res.json({ role: manager.createRole(req.body || {}) });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.patch('/api/roles/:id', auth, requirePerm('roles.manage'), (req, res) => {
  try {
    res.json({ role: manager.updateRole(req.params.id, req.body || {}, req.user) });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.delete('/api/roles/:id', auth, requirePerm('roles.manage'), (req, res) => {
  try {
    manager.deleteRole(req.params.id);
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ---------------- servers ----------------
app.get('/api/servers', auth, requirePerm('servers.view'), (req, res) => {
  res.json({ servers: manager.listServers() });
});

app.post('/api/servers', auth, requirePerm('servers.create'), (req, res) => {
  try {
    const meta = manager.createServer(req.user, req.body || {});
    res.json({ server: manager._summary(meta) });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.patch('/api/servers/:id', auth, requirePerm('servers.settings'), (req, res) => {
  try {
    res.json({ server: manager.updateServer(req.params.id, req.body || {}) });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.delete('/api/servers/:id', auth, requirePerm('servers.delete'), (req, res) => {
  try {
    manager.deleteServer(req.params.id);
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post('/api/servers/:id/start', auth, requirePerm('servers.control'), (req, res) => {
  try {
    manager.instance(req.params.id).start();
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post('/api/servers/:id/stop', auth, requirePerm('servers.control'), (req, res) => {
  try {
    manager.instance(req.params.id).stop();
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post('/api/servers/:id/kill', auth, requirePerm('servers.control'), (req, res) => {
  try {
    manager.instance(req.params.id).kill();
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post('/api/servers/:id/command', auth, requirePerm('console.command'), (req, res) => {
  try {
    const ok = manager.instance(req.params.id).sendCommand(String(req.body?.command || ''));
    res.json({ ok });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.get('/api/servers/:id/logs', auth, requirePerm('console.read'), (req, res) => {
  try {
    res.json({ logs: manager.instance(req.params.id).logs });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// jar upload
app.post('/api/servers/:id/jar', auth, requirePerm('files.upload'), upload.single('jar'), (req, res) => {
  try {
    const inst = manager.instance(req.params.id);
    if (inst.proc) {
      if (req.file) fs.unlinkSync(req.file.path);
      return res.status(400).json({ error: 'stop the server before replacing server.jar' });
    }
    if (!req.file) return res.status(400).json({ error: 'no file uploaded' });
    fs.renameSync(req.file.path, inst.jarPath);
    res.json({ ok: true });
  } catch (e) {
    if (req.file) fs.unlinkSync(req.file.path);
    res.status(400).json({ error: e.message });
  }
});

// ---------------- server.properties ----------------
app.get('/api/servers/:id/properties', auth, requirePerm('config.read'), (req, res) => {
  try {
    const inst = manager.instance(req.params.id);
    const file = path.join(inst.dir, 'server.properties');
    const props = {};
    if (fs.existsSync(file)) {
      for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
        const m = line.match(/^([^#=][^=]*)=(.*)$/);
        if (m) props[m[1].trim()] = m[2];
      }
    }
    res.json({ properties: props });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.put('/api/servers/:id/properties', auth, requirePerm('config.write'), (req, res) => {
  try {
    const inst = manager.instance(req.params.id);
    if (inst.proc) return res.status(400).json({ error: 'stop the server before editing server.properties' });
    const props = req.body?.properties || {};
    const file = path.join(inst.dir, 'server.properties');
    const lines = [`#Minecraft server properties`, `#edited by mc-panel ${new Date().toISOString()}`];
    for (const [k, v] of Object.entries(props)) lines.push(`${k}=${v}`);
    fs.writeFileSync(file, lines.join('\n') + '\n');
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ---------------- file manager ----------------
function safeResolve(baseDir, relPath) {
  const resolved = path.resolve(baseDir, '.' + path.sep + (relPath || ''));
  if (!resolved.startsWith(baseDir + path.sep) && resolved !== baseDir) {
    throw new Error('path escapes server directory');
  }
  return resolved;
}

app.get('/api/servers/:id/files', auth, requirePerm('files.read'), (req, res) => {
  try {
    const inst = manager.instance(req.params.id);
    const dir = safeResolve(inst.dir, req.query.path);
    const entries = fs.readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.name !== '.panel')
      .map((e) => ({
        name: e.name,
        dir: e.isDirectory(),
        size: e.isDirectory() ? null : fs.statSync(path.join(dir, e.name)).size,
        mtime: fs.statSync(path.join(dir, e.name)).mtimeMs,
      }))
      .sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir ? -1 : 1));
    res.json({ path: req.query.path || '', entries });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.get('/api/servers/:id/file', auth, requirePerm('files.read'), (req, res) => {
  try {
    const inst = manager.instance(req.params.id);
    const file = safeResolve(inst.dir, req.query.path);
    const stat = fs.statSync(file);
    if (stat.isDirectory()) return res.status(400).json({ error: 'is a directory' });
    if (stat.size > 2 * 1024 * 1024) return res.status(400).json({ error: 'file too large to edit (max 2MB)' });
    res.json({ content: fs.readFileSync(file, 'utf8'), size: stat.size });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.put('/api/servers/:id/file', auth, requirePerm('files.write'), (req, res) => {
  try {
    const inst = manager.instance(req.params.id);
    const file = safeResolve(inst.dir, req.body?.path);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, String(req.body?.content ?? ''), 'utf8');
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post('/api/servers/:id/files/mkdir', auth, requirePerm('files.write'), (req, res) => {
  try {
    const inst = manager.instance(req.params.id);
    const dir = safeResolve(inst.dir, path.join(req.body?.path || '', req.body?.name || ''));
    fs.mkdirSync(dir, { recursive: true });
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post('/api/servers/:id/files/upload', auth, requirePerm('files.upload'), upload.array('files', 20), (req, res) => {
  try {
    const inst = manager.instance(req.params.id);
    const dir = safeResolve(inst.dir, req.body?.path || '');
    for (const f of req.files || []) {
      fs.renameSync(f.path, path.join(dir, f.originalname));
    }
    res.json({ ok: true });
  } catch (e) {
    for (const f of req.files || []) fs.unlinkSync(f.path);
    res.status(400).json({ error: e.message });
  }
});

app.post('/api/servers/:id/files/delete', auth, requirePerm('files.delete'), (req, res) => {
  try {
    const inst = manager.instance(req.params.id);
    const target = safeResolve(inst.dir, req.body?.path);
    if (target === inst.dir) return res.status(400).json({ error: 'cannot delete server root' });
    fs.rmSync(target, { recursive: true, force: true });
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ---------------- backups ----------------
function backupDir(id) {
  return path.join(manager.backupsDir, id);
}

app.get('/api/servers/:id/backups', auth, requirePerm('backups.view'), (req, res) => {
  try {
    manager.getServer(req.params.id);
    const dir = backupDir(req.params.id);
    const list = [];
    if (fs.existsSync(dir)) {
      for (const f of fs.readdirSync(dir)) {
        if (!f.endsWith('.zip')) continue;
        list.push({ name: f, size: fs.statSync(path.join(dir, f)).size, createdAt: fs.statSync(path.join(dir, f)).mtimeMs });
      }
    }
    list.sort((a, b) => b.createdAt - a.createdAt);
    res.json({ backups: list });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post('/api/servers/:id/backups', auth, requirePerm('backups.create'), (req, res) => {
  try {
    const inst = manager.instance(req.params.id);
    const dir = backupDir(inst.meta.id);
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const out = path.join(dir, `${stamp}.zip`);
    const archive = archiver('zip', { zlib: { level: 1 } });
    const stream = fs.createWriteStream(out);
    archive.pipe(stream);
    archive.directory(inst.dir, false);
    archive.finalize();
    stream.on('close', () => res.json({ ok: true, name: path.basename(out) }));
    archive.on('error', () => res.status(500).json({ error: 'backup failed' }));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.get('/api/servers/:id/backups/:name/download', auth, requirePerm('backups.view'), (req, res) => {
  try {
    manager.getServer(req.params.id);
    const file = path.join(backupDir(req.params.id), path.basename(req.params.name));
    if (!fs.existsSync(file)) return res.status(404).json({ error: 'not found' });
    res.download(file);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post('/api/servers/:id/backups/:name/restore', auth, requirePerm('backups.restore'), (req, res) => {
  try {
    const inst = manager.instance(req.params.id);
    if (inst.proc) return res.status(400).json({ error: 'stop the server before restoring a backup' });
    const file = path.join(backupDir(req.params.id), path.basename(req.params.name));
    if (!fs.existsSync(file)) return res.status(404).json({ error: 'not found' });
    const zip = new AdmZip(file);
    for (const e of fs.readdirSync(inst.dir)) fs.rmSync(path.join(inst.dir, e), { recursive: true, force: true });
    zip.extractAllTo(inst.dir, true);
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.delete('/api/servers/:id/backups/:name', auth, requirePerm('backups.delete'), (req, res) => {
  try {
    manager.getServer(req.params.id);
    const file = path.join(backupDir(req.params.id), path.basename(req.params.name));
    if (fs.existsSync(file)) fs.unlinkSync(file);
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ---------------- monitoring ----------------
app.get('/api/system', auth, requirePerm('system.view'), (req, res) => {
  const total = os.totalmem();
  const free = os.freemem();
  const load = os.loadavg()[0];
  res.json({
    cpuCount: os.cpus().length,
    load: Math.round(load * 100) / 100,
    memTotal: total,
    memUsed: total - free,
    uptime: os.uptime(),
  });
});

// ---------------- static client (production) ----------------
const clientDist = path.join(__dirname, '..', 'client', 'dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get(/^(?!\/api|\/ws).*/, (req, res) => res.sendFile(path.join(clientDist, 'index.html')));
}

// ---------------- websocket ----------------
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws, req) => {
  const url = new URL(req.url, 'http://x');
  const token = url.searchParams.get('token');
  let user = null;
  try {
    const payload = jwt.verify(token, SECRET);
    user = manager.users.find((u) => u.id === payload.sub);
  } catch { /* invalid */ }
  if (!user) {
    ws.close(4001, 'unauthorized');
    return;
  }
  const perms = manager.userPermissions(user);

  const subscriptions = new Set();
  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'subscribe' && msg.serverId) {
        if (!perms.includes('servers.view')) return;
        if (!manager.getServer(msg.serverId)) return;
        subscriptions.add(msg.serverId);
        const inst = manager.instances.get(msg.serverId);
        ws.send(JSON.stringify({ type: 'snapshot', serverId: msg.serverId, logs: inst.logs, status: inst.status, players: inst.players, stats: inst.stats }));
      }
      if (msg.type === 'unsubscribe' && msg.serverId) {
        subscriptions.delete(msg.serverId);
      }
    } catch { /* ignore malformed */ }
  });

  const listener = ({ serverId, event, payload }) => {
    if (!subscriptions.has(serverId)) return;
    if (event === 'log' && !perms.includes('console.read')) return;
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type: event, serverId, payload }));
  };
  manager.on('server-event', listener);
  ws.on('close', () => manager.off('server-event', listener));
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'internal error' });
});

server.listen(PORT, () => {
  console.log(`mc-panel listening on http://localhost:${PORT} (data: ${DATA_DIR})`);
});

process.on('SIGINT', () => {
  console.log('shutting down…');
  manager.shutdown();
  process.exit(0);
});
process.on('SIGTERM', () => {
  manager.shutdown();
  process.exit(0);
});
