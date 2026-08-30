import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { usePerms } from '../perms.jsx';
import Modal from '../components/Modal.jsx';

export default function Users() {
  const { t } = useI18n();
  const { user: me, can } = usePerms();
  const [users, setUsers] = useState(null);
  const [roles, setRoles] = useState([]);
  const [error, setError] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState(null); // { user, password, roleId }

  const load = useCallback(async () => {
    try {
      const [u, r] = await Promise.all([
        api.get('/api/admin/users'),
        api.get('/api/roles'),
      ]);
      setUsers(u.users);
      setRoles(r.roles);
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  if (!can('users.manage')) {
    return <div className="card muted">{t('common.forbidden')}</div>;
  }

  const del = async (id) => {
    if (!confirm(t('common.confirm'))) return;
    try {
      await api.del(`/api/admin/users/${id}`);
      load();
    } catch (e) {
      setError(e.message);
    }
  };

  const saveEdit = async () => {
    try {
      const body = { roleId: editing.roleId };
      if (editing.password) body.password = editing.password;
      await api.patch(`/api/admin/users/${editing.user.id}`, body);
      setEditing(null);
      load();
    } catch (e) {
      setError(e.message);
    }
  };

  return (
    <>
      <div className="page-title">
        <h1>{t('users.title')}</h1>
        <button className="btn" onClick={() => setShowCreate(true)}>+ {t('users.new')}</button>
      </div>
      {error && <div className="error-box">{error}</div>}
      <div className="card">
        {users === null ? (
          <div className="muted">{t('common.loading')}</div>
        ) : (
          users.map((u) => (
            <div key={u.id} className="user-row">
              <div>
                <strong>{u.username}</strong>
                <span className="badge" style={{ marginInlineStart: 10, background: '#4a3d1f', color: '#e3c66f' }}>
                  {u.roleName}
                </span>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  className="btn secondary small"
                  onClick={() => setEditing({ user: u, password: '', roleId: u.roleId })}
                  disabled={u.id === me?.id}
                  title={u.id === me?.id ? t('common.forbidden') : ''}
                >
                  {t('common.edit')}
                </button>
                <button className="btn danger small" onClick={() => del(u.id)} disabled={u.id === me?.id}>✕</button>
              </div>
            </div>
          ))
        )}
      </div>

      {showCreate && (
        <CreateUser t={t} roles={roles} onClose={() => setShowCreate(false)} onDone={() => { setShowCreate(false); load(); }} />
      )}

      {editing && (
        <Modal title={editing.user.username} onClose={() => setEditing(null)}>
          <label className="field">
            <span>{t('users.setPassword')}</span>
            <input type="password" value={editing.password} onChange={(e) => setEditing({ ...editing, password: e.target.value })} />
          </label>
          <label className="field">
            <span>{t('users.roleName')}</span>
            <select value={editing.roleId} onChange={(e) => setEditing({ ...editing, roleId: e.target.value })}>
              {roles.map((r) => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </select>
          </label>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
            <button className="btn secondary" onClick={() => setEditing(null)}>{t('common.cancel')}</button>
            <button className="btn" onClick={saveEdit}>{t('common.save')}</button>
          </div>
        </Modal>
      )}
    </>
  );
}

function CreateUser({ t, roles, onClose, onDone }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [roleId, setRoleId] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!roleId && roles.length > 0) setRoleId(roles.find((r) => r.name === 'Member')?.id || roles[0].id);
  }, [roles, roleId]);

  const submit = async (e) => {
    e.preventDefault();
    try {
      await api.post('/api/admin/users', { username, password, roleId });
      onDone();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <Modal title={t('users.new')} onClose={onClose}>
      {error && <div className="error-box">{error}</div>}
      <form onSubmit={submit}>
        <label className="field">
          <span>{t('login.username')}</span>
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoFocus required />
        </label>
        <label className="field">
          <span>{t('login.password')}</span>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </label>
        <label className="field">
          <span>{t('users.roleName')}</span>
          <select value={roleId} onChange={(e) => setRoleId(e.target.value)}>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>{r.name}</option>
            ))}
          </select>
        </label>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
          <button type="button" className="btn secondary" onClick={onClose}>{t('common.cancel')}</button>
          <button className="btn">{t('common.create')}</button>
        </div>
      </form>
    </Modal>
  );
}
