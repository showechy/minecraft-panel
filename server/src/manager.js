import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { ServerInstance } from './instance.js';
import { DB } from './db.js';

export class Manager extends EventEmitter {
  constructor(dataDir) {
    super();
    this.dataDir = dataDir;
    this.serversDir = path.join(dataDir, 'servers');
    this.backupsDir = path.join(dataDir, 'backups');
    fs.mkdirSync(this.serversDir, { recursive: true });
    fs.mkdirSync(this.backupsDir, { recursive: true });

    this.db = new DB(path.join(dataDir, 'panel.json'), { users: [], servers: [] });
    this.instances = new Map();

    for (const meta of this.db.data.servers) {
      const inst = new ServerInstance(meta, this.serversDir);
      this._wire(inst);
      this.instances.set(meta.id, inst);
    }
  }

  _wire(inst) {
    const relay = (event) => (payload) => {
      this.emit('server-event', { serverId: inst.meta.id, event, payload });
    };
    inst.on('log', relay('log'));
    inst.on('status', relay('status'));
    inst.on('players', relay('players'));
    inst.on('stats', relay('stats'));
  }

  // ---- users ----
  get users() {
    return this.db.data.users;
  }

  set users(v) {
    this.db.data.users = v;
    this.db.save();
  }

  // ---- servers ----
  listServers(user) {
    return this.db.data.servers
      .filter((s) => user.role === 'admin' || s.ownerId === user.id)
      .map((s) => this._summary(s));
  }

  getServer(id, user) {
    const meta = this.db.data.servers.find((s) => s.id === id);
    if (!meta) return null;
    if (user.role !== 'admin' && meta.ownerId !== user.id) return null;
    return meta;
  }

  _summary(meta) {
    const inst = this.instances.get(meta.id);
    return {
      ...meta,
      status: inst.status,
      players: inst.players,
      hasJar: inst.hasJar(),
      stats: inst.stats,
    };
  }

  createServer(user, { name, minMemory, maxMemory, javaArgs }) {
    const safeName = String(name || '').trim();
    if (!/^[\w\-. ]{1,48}$/.test(safeName)) throw new Error('invalid name');
    if (this.db.data.servers.some((s) => s.name === safeName)) {
      throw new Error('a server with this name already exists');
    }
    const min = parseInt(minMemory, 10) || 512;
    const max = parseInt(maxMemory, 10) || 2048;
    if (max < min) throw new Error('max memory must be >= min memory');
    const meta = {
      id: crypto.randomUUID(),
      name: safeName,
      ownerId: user.id,
      ownerName: user.username,
      createdAt: Date.now(),
      minMemory: min,
      maxMemory: max,
      javaArgs: String(javaArgs || '').trim(),
    };
    const dir = path.join(this.serversDir, meta.id);
    fs.mkdirSync(dir, { recursive: true });
    // Minecraft refuses to start without this; the user accepted the EULA by creating a server here.
    fs.writeFileSync(path.join(dir, 'eula.txt'), 'eula=true\n');
    fs.writeFileSync(path.join(dir, 'server.properties'), '# created by mc-panel\n');
    this.db.data.servers.push(meta);
    this.db.save();
    const inst = new ServerInstance(meta, this.serversDir);
    this._wire(inst);
    this.instances.set(meta.id, inst);
    return meta;
  }

  updateServer(id, user, patch) {
    const meta = this.getServer(id, user);
    if (!meta) throw new Error('not found');
    const allowed = ['name', 'minMemory', 'maxMemory', 'javaArgs'];
    for (const key of allowed) {
      if (patch[key] !== undefined) meta[key] = key === 'name' ? String(patch[key]).trim() : patch[key];
    }
    if (!/^[\w\-. ]{1,48}$/.test(meta.name)) throw new Error('invalid name');
    if (parseInt(meta.maxMemory, 10) < parseInt(meta.minMemory, 10)) throw new Error('max memory must be >= min memory');
    this.db.save();
    return meta;
  }

  deleteServer(id, user) {
    const meta = this.getServer(id, user);
    if (!meta) throw new Error('not found');
    const inst = this.instances.get(id);
    if (inst?.proc) inst.kill();
    this.instances.delete(id);
    this.db.data.servers = this.db.data.servers.filter((s) => s.id !== id);
    this.db.save();
    fs.rmSync(path.join(this.serversDir, id), { recursive: true, force: true });
    fs.rmSync(path.join(this.backupsDir, id), { recursive: true, force: true });
  }

  instance(id, user) {
    const meta = this.getServer(id, user);
    if (!meta) throw new Error('not found');
    return this.instances.get(id);
  }

  shutdown() {
    for (const inst of this.instances.values()) {
      if (inst.proc) inst.kill();
    }
    this.db.flushSync();
  }
}
