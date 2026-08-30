// Every permission the panel checks. Keep keys stable — they are stored in the DB.
export const PERMISSIONS = [
  'servers.view',
  'servers.create',
  'servers.settings',
  'servers.delete',
  'servers.control',
  'console.read',
  'console.command',
  'players.view',
  'config.read',
  'config.write',
  'files.read',
  'files.write',
  'files.upload',
  'files.delete',
  'backups.view',
  'backups.create',
  'backups.restore',
  'backups.delete',
  'system.view',
  'users.manage',
  'roles.manage',
];

export const VIEW_ONLY_PERMS = [
  'servers.view',
  'console.read',
  'players.view',
  'config.read',
  'files.read',
  'backups.view',
  'system.view',
];
