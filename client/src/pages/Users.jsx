import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';
import Modal from '../components/Modal.jsx';

export default function Users() {
  const { t } = useI18n();
  const [users, setUsers] = useState(null);
  const [error, setError] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState(null); // { user, password, role }

  const load = useCallback(async () => {
    try {
      const d = await api.get('/api/admin/users');
      setUsers(d.users);
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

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
      const body = { role: editing.role };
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
                <span className="badge" style={{ marginInlineStart: 10, background: u.role === 'admin' ? '#4a3d1f' : '#333', color: u.role === 'admin' ? '#e3c66f' : '#aaa' }}>
                  {t(`users.role.${u.role}`)}
                </span>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn secondary small" onClick={() => setEditing({ user: u, password: '', role: u.role })}>
                  {t('common.save')}
                </button>
                <button className="btn danger small" onClick={() => del(u.id)}>✕</button>
              </div>
            </div>
          ))
        )}
      </div>

      {showCreate && (
        <CreateUser t={t} onClose={() => setShowCreate(false)} onDone={() => { setShowCreate(false); load(); }} />
      )}

      {editing && (
        <Modal title={`${editing.user.username}`} onClose={() => setEditing(null)}>
          <label className="field">
            <span>{t('users.setPassword')}</span>
            <input type="password" value={editing.password} onChange={(e) => setEditing({ ...editing, password: e.target.value })} />
          </label>
          <label className="field">
            <span>{t('users.role')}</span>
            <select value={editing.role} onChange={(e) => setEditing({ ...editing, role: e.target.value })}>
              <option value="user">{t('users.role.user')}</option>
              <option value="admin">{t('users.role.admin')}</option>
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

function CreateUser({ t, onClose, onDone }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('user');
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    try {
      await api.post('/api/admin/users', { username, password, role });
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
          <span>{t('users.role')}</span>
          <select value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="user">{t('users.role.user')}</option>
            <option value="admin">{t('users.role.admin')}</option>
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
