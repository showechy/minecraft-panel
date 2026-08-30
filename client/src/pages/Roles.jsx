import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { usePerms } from '../perms.jsx';
import Modal from '../components/Modal.jsx';

const PERM_GROUPS = {
  'perm.group.servers': ['servers.view', 'servers.create', 'servers.settings', 'servers.delete', 'servers.control'],
  'perm.group.console': ['console.read', 'console.command'],
  'perm.group.players': ['players.view'],
  'perm.group.config': ['config.read', 'config.write'],
  'perm.group.files': ['files.read', 'files.write', 'files.upload', 'files.delete'],
  'perm.group.backups': ['backups.view', 'backups.create', 'backups.restore', 'backups.delete'],
  'perm.group.system': ['system.view'],
  'perm.group.admin': ['users.manage', 'roles.manage'],
};

export default function Roles() {
  const { t } = useI18n();
  const { user, can } = usePerms();
  const [roles, setRoles] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null); // { id?, name, permissions:Set }
  const [saveError, setSaveError] = useState('');

  const load = useCallback(async () => {
    try {
      const d = await api.get('/api/roles');
      setRoles(d.roles);
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  if (!can('roles.manage')) {
    return <div className="card muted">{t('common.forbidden')}</div>;
  }

  const del = async (role) => {
    if (!confirm(t('common.confirm'))) return;
    try {
      await api.del(`/api/roles/${role.id}`);
      load();
    } catch (e) {
      setError(e.message);
    }
  };

  const save = async () => {
    setSaveError('');
    const perms = [...editing.permissions];
    if (perms.length === 0) return setSaveError(t('roles.selectPerm'));
    try {
      if (editing.id) {
        await api.patch(`/api/roles/${editing.id}`, { name: editing.name, permissions: perms });
      } else {
        await api.post('/api/roles', { name: editing.name, permissions: perms });
      }
      setEditing(null);
      load();
    } catch (e) {
      setSaveError(e.message);
    }
  };

  return (
    <>
      <div className="page-title">
        <h1>{t('roles.title')}</h1>
        <button className="btn" onClick={() => setEditing({ name: '', permissions: new Set() })}>+ {t('roles.new')}</button>
      </div>
      {error && <div className="error-box">{error}</div>}

      <div className="card">
        {roles === null ? (
          <div className="muted">{t('common.loading')}</div>
        ) : (
          <table className="props-table">
            <thead>
              <tr>
                <th>{t('roles.name')}</th>
                <th>{t('roles.permissions')}</th>
                <th style={{ width: 150 }}>{t('users.roleName')} ({t('roles.users')})</th>
                <th style={{ width: 120 }}></th>
              </tr>
            </thead>
            <tbody>
              {roles.map((r) => (
                <tr key={r.id}>
                  <td>
                    <strong>{r.name}</strong>
                    {r.builtin && <span className="badge" style={{ marginInlineStart: 8, background: '#333', color: '#999' }}>{t('roles.builtin')}</span>}
                  </td>
                  <td>
                    <div className="perm-chips">
                      {r.permissions.map((p) => (
                        <span key={p} className="perm-chip">{t(`perm.${p}`)}</span>
                      ))}
                    </div>
                  </td>
                  <td>{r.userCount}</td>
                  <td>
                    <button
                      className="btn secondary small"
                      onClick={() => setEditing({ id: r.id, name: r.name, permissions: new Set(r.permissions), builtin: r.builtin, userCount: r.userCount })}
                    >
                      {t('common.edit')}
                    </button>{' '}
                    {!r.builtin && r.userCount === 0 && (
                      <button className="btn danger small" onClick={() => del(r)}>✕</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {editing && (
        <Modal title={editing.id ? `${t('common.edit')}: ${editing.name}` : t('roles.new')} onClose={() => setEditing(null)}>
          {saveError && <div className="error-box">{saveError}</div>}
          {editing.id === user?.roleId && (
            <div className="ok-box">{t('common.forbidden')} — {t('roles.permissions')}</div>
          )}
          <label className="field">
            <span>{t('roles.name')}</span>
            <input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} autoFocus />
          </label>
          <div className="muted" style={{ marginBottom: 10 }}>{t('roles.permissions')}:</div>
          <div className="perm-grid">
            {Object.entries(PERM_GROUPS).map(([group, perms]) => (
              <div key={group} className="perm-group">
                <div className="perm-group-title">{t(group)}</div>
                {perms.map((p) => (
                  <label key={p} className="perm-check">
                    <input
                      type="checkbox"
                      checked={editing.permissions.has(p)}
                      disabled={editing.id === user?.roleId}
                      onChange={(e) => {
                        const next = new Set(editing.permissions);
                        if (e.target.checked) next.add(p); else next.delete(p);
                        setEditing({ ...editing, permissions: next });
                      }}
                    />
                    {t(`perm.${p}`)}
                  </label>
                ))}
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 16 }}>
            <button className="btn secondary" onClick={() => setEditing(null)}>{t('common.cancel')}</button>
            <button className="btn" onClick={save} disabled={!editing.name.trim() || editing.id === user?.roleId}>{t('common.save')}</button>
          </div>
        </Modal>
      )}
    </>
  );
}
