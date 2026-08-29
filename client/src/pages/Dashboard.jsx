import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, getLiveSocket } from '../api.js';
import { useI18n } from '../i18n.jsx';
import Modal from '../components/Modal.jsx';

function fmtBytes(n) {
  if (n == null) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(i ? 1 : 0)} ${units[i]}`;
}

function fmtUptime(s) {
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export default function Dashboard() {
  const { t } = useI18n();
  const [servers, setServers] = useState([]);
  const [system, setSystem] = useState(null);
  const [showCreate, setShowCreate] = useState(false);
  const [error, setError] = useState('');
  const wsSubscribed = useRef(new Set());

  const refresh = useCallback(async () => {
    try {
      const [s, sys] = await Promise.all([
        api.get('/api/servers'),
        api.get('/api/system'),
      ]);
      setServers(s.servers);
      setSystem(sys);
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 8000);
    return () => clearInterval(timer);
  }, [refresh]);

  // live updates for every visible server
  useEffect(() => {
    const sock = getLiveSocket();
    const off = sock.on((msg) => {
      if (msg.type === 'status' || msg.type === 'players' || msg.type === 'stats') {
        setServers((prev) =>
          prev.map((s) =>
            s.id === msg.serverId
              ? { ...s, [msg.type]: msg.payload, ...(msg.type === 'status' ? {} : {}) }
              : s
          )
        );
      }
    });
    return off;
  }, []);

  // subscribe to newly appearing servers
  useEffect(() => {
    const sock = getLiveSocket();
    for (const s of servers) {
      if (!wsSubscribed.current.has(s.id)) {
        wsSubscribed.current.add(s.id);
        sock.subscribe(s.id);
      }
    }
  }, [servers]);

  const action = async (id, act) => {
    try {
      await api.post(`/api/servers/${id}/${act}`);
      refresh();
    } catch (e) {
      setError(e.message);
    }
  };

  const uploadJar = async (id, file) => {
    const fd = new FormData();
    fd.append('jar', file);
    try {
      await api.upload(`/api/servers/${id}/jar`, fd);
      refresh();
    } catch (e) {
      setError(e.message);
    }
  };

  return (
    <>
      <div className="page-title">
        <h1>{t('dashboard.title')}</h1>
        <button className="btn" onClick={() => setShowCreate(true)}>+ {t('dashboard.new')}</button>
      </div>

      {error && <div className="error-box">{error}</div>}

      {system && (
        <div className="stat-row">
          <div className="stat-tile">
            <div className="label">{t('system.cpu')}</div>
            <div className="value">{system.cpuCount}</div>
          </div>
          <div className="stat-tile">
            <div className="label">{t('system.load')}</div>
            <div className="value">{system.load}</div>
          </div>
          <div className="stat-tile">
            <div className="label">{t('system.ram')}</div>
            <div className="value">{fmtBytes(system.memUsed)} / {fmtBytes(system.memTotal)}</div>
          </div>
          <div className="stat-tile">
            <div className="label">{t('system.uptime')}</div>
            <div className="value">{fmtUptime(system.uptime)}</div>
          </div>
        </div>
      )}

      {servers.length === 0 ? (
        <div className="card muted">{t('dashboard.empty')}</div>
      ) : (
        <div className="server-grid">
          {servers.map((s) => (
            <ServerCard key={s.id} server={s} t={t} onAction={action} onUploadJar={uploadJar} />
          ))}
        </div>
      )}

      {showCreate && (
        <CreateModal
          t={t}
          onClose={() => setShowCreate(false)}
          onCreated={() => { setShowCreate(false); refresh(); }}
        />
      )}
    </>
  );
}

function ServerCard({ server: s, t, onAction, onUploadJar }) {
  const fileRef = React.useRef(null);
  const running = s.status === 'running' || s.status === 'starting';
  return (
    <div className="card server-card">
      <div className="head">
        <Link to={`/servers/${s.id}`}><h3>{s.name}</h3></Link>
        <span className={`badge ${s.status}`}>{t(`status.${s.status}`)}</span>
      </div>
      <div className="meta">
        <span>👤 {s.players?.length ?? 0} {t('players.count')}</span>
        <span>💾 {s.stats?.mem ? fmtBytes(s.stats.mem) : '—'} / {s.maxMemory} MB</span>
        <span>⚙ {s.stats?.cpu ? `${s.stats.cpu.toFixed(1)}%` : '—'}</span>
      </div>
      {!s.hasJar && <div className="muted">{t('server.noJar')}</div>}
      <div className="actions">
        {s.hasJar && !running && s.status !== 'stopping' && (
          <button className="btn small" onClick={() => onAction(s.id, 'start')}>{t('server.start')}</button>
        )}
        {running && s.status !== 'stopping' && (
          <button className="btn secondary small" onClick={() => onAction(s.id, 'stop')}>{t('server.stop')}</button>
        )}
        {running && s.status !== 'stopping' && (
          <button className="btn danger small" onClick={() => onAction(s.id, 'kill')}>{t('server.kill')}</button>
        )}
        {!s.hasJar && !running && (
          <>
            <button className="btn small" onClick={() => fileRef.current?.click()}>{t('server.uploadJar')}</button>
            <input
              ref={fileRef}
              type="file"
              accept=".jar"
              style={{ display: 'none' }}
              onChange={(e) => e.target.files[0] && onUploadJar(s.id, e.target.files[0])}
            />
          </>
        )}
        <Link className="btn secondary small" to={`/servers/${s.id}`}>{t('tab.overview')} →</Link>
      </div>
    </div>
  );
}

function CreateModal({ t, onClose, onCreated }) {
  const [name, setName] = useState('');
  const [minMemory, setMin] = useState('512');
  const [maxMemory, setMax] = useState('2048');
  const [javaArgs, setJavaArgs] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.post('/api/servers', { name, minMemory: +minMemory, maxMemory: +maxMemory, javaArgs });
      onCreated();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={t('create.title')} onClose={onClose}>
      {error && <div className="error-box">{error}</div>}
      <form onSubmit={submit}>
        <label className="field">
          <span>{t('create.name')}</span>
          <input value={name} onChange={(e) => setName(e.target.value)} autoFocus required />
        </label>
        <div style={{ display: 'flex', gap: 12 }}>
          <label className="field" style={{ flex: 1 }}>
            <span>{t('create.minMem')}</span>
            <input type="number" min="128" step="128" value={minMemory} onChange={(e) => setMin(e.target.value)} required />
          </label>
          <label className="field" style={{ flex: 1 }}>
            <span>{t('create.maxMem')}</span>
            <input type="number" min="128" step="128" value={maxMemory} onChange={(e) => setMax(e.target.value)} required />
          </label>
        </div>
        <label className="field">
          <span>{t('create.javaArgs')}</span>
          <input value={javaArgs} onChange={(e) => setJavaArgs(e.target.value)} placeholder="--enable-preview" />
        </label>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
          <button type="button" className="btn secondary" onClick={onClose}>{t('common.cancel')}</button>
          <button className="btn" disabled={busy || !name}>{t('common.create')}</button>
        </div>
      </form>
    </Modal>
  );
}
