import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { ServerInstance } from './instance.js';
import { DB } from './db.js';
import { PERMISSIONS, VIEW_ONLY_PERMS } from './perms.js';

export class Manager extends EventEmitter {
  constructor(dataDir) {
    super();
    this.dataDir = dataDir;
    this.serversDir = path.join(dataDir, 'servers');
    this.backupsDir = path.join(dataDir, 'backups');
    fs.mkdirSync(this.serversDir, { recursive: true });
    fs.mkdirSync(this.backupsDir, { recursive: true });

    this.db = new DB(path.join(dataDir, 'panel.json'), { users: [], servers: [], roles: [] });
    this.instances = new Map();
    this._migrate();

    for (const meta of this.db.data.servers) {
      const inst = new ServerInstance(meta, this.serversDir);
      this._wire(inst);
      this.instances.set(meta.id, inst);
    }
  }

  // Upgrade old databases (role: 'admin'|'user') to the roles system.
  _migrate() {
    if (!Array.isArray(this.db.data.roles)) this.db.data.roles = [];
    if (this.db.data.roles.length === 0) {
      this.db.data.roles = [
        { id: crypto.randomUUID(), name: 'Administrator', permissions: [...PERMISSIONS], builtin: true },
        { id: crypto.randomUUID(), name: 'Member', permissions: [...VIEW_ONLY_PERMS], builtin: true },
      ];
      const [adminRole, memberRole] = this.db.data.roles;
      for (const u of this.db.data.users) {
        if (!u.roleId) {
          u.roleId = u.role === 'admin' ? adminRole.id : memberRole.id;
        }
        delete u.role;
      }
      this.db.save();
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

  // ---- roles & permissions ----
  get roles() {
    return this.db.data.roles;
  }

  roleById(id) {
    return this.db.data.roles.find((r) => r.id === id) || null;
  }

  userPermissions(user) {
    const role = this.roleById(user.roleId);
    if (!role) return [];
    return role.permissions.filter((p) => PERMISSIONS.includes(p));
  }

  createRole({ name, permissions }) {
    const safeName = String(name || '').trim();
    if (!safeName || safeName.length > 48) throw new Error('invalid role name');
    if (this.db.data.roles.some((r) => r.name === safeName)) throw new Error('role name already exists');
    const perms = [...new Set(permissions || [])].filter((p) => PERMISSIONS.includes(p));
    if (perms.length === 0) throw new Error('role needs at least one permission');
    const role = { id: crypto.randomUUID(), name: safeName, permissions: perms };
    this.db.data.roles.push(role);
    this.db.save();
    return role;
  }

  updateRole(id, patch, actor) {
    const role = this.roleById(id);
    if (!role) throw new Error('not found');
    if (patch.permissions !== undefined && actor && actor.roleId === id) {
      throw new Error('you cannot change permissions of the role assigned to yourself');
    }
    if (patch.name !== undefined) {
      const safeName = String(patch.name).trim();
      if (!safeName || safeName.length > 48) throw new Error('invalid role name');
      if (this.db.data.roles.some((r) => r.name === safeName && r.id !== id)) throw new Error('role name already exists');
      role.name = safeName;
    }
    if (patch.permissions !== undefined) {
      const perms = [...new Set(patch.permissions)].filter((p) => PERMISSIONS.includes(p));
      if (perms.length === 0) throw new Error('role needs at least one permission');
      role.permissions = perms;
    }
    this.db.save();
    return role;
  }

  deleteRole(id) {
    const role = this.roleById(id);
    if (!role) throw new Error('not found');
    if (role.builtin) throw new Error('built-in roles cannot be deleted');
    if (this.db.data.users.some((u) => u.roleId === id)) throw new Error('role still has users — reassign them first');
    this.db.data.roles = this.db.data.roles.filter((r) => r.id !== id);
    this.db.save();
  }

  // ---- servers (visible to every user; actions are gated by permissions) ----
  listServers() {
    return this.db.data.servers.map((s) => this._summary(s));
  }

  getServer(id) {
    return this.db.data.servers.find((s) => s.id === id) || null;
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

  updateServer(id, patch) {
    const meta = this.getServer(id);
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

  deleteServer(id) {
    const meta = this.getServer(id);
    if (!meta) throw new Error('not found');
    const inst = this.instances.get(id);
    if (inst?.proc) inst.kill();
    this.instances.delete(id);
    this.db.data.servers = this.db.data.servers.filter((s) => s.id !== id);
    this.db.save();
    fs.rmSync(path.join(this.serversDir, id), { recursive: true, force: true });
    fs.rmSync(path.join(this.backupsDir, id), { recursive: true, force: true });
  }

  instance(id) {
    if (!this.getServer(id)) throw new Error('not found');
    return this.instances.get(id);
  }

  shutdown() {
    for (const inst of this.instances.values()) {
      if (inst.proc) inst.kill();
    }
    this.db.flushSync();
  }
}
