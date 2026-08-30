import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, NavLink, Route, Routes, useNavigate } from 'react-router-dom';
import { api, getLiveSocket } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { usePerms } from '../perms.jsx';

function fmtBytes(n) {
  if (n == null) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(i ? 1 : 0)} ${units[i]}`;
}

export default function ServerDetail() {
  const { id } = useParams();
  const { t } = useI18n();
  const { can } = usePerms();
  const [server, setServer] = useState(null);
  const [error, setError] = useState('');

  const TABS = [
    { key: 'overview', perm: null },
    { key: 'console', perm: 'console.read' },
    { key: 'players', perm: 'players.view' },
    { key: 'config', perm: 'config.read' },
    { key: 'files', perm: 'files.read' },
    { key: 'backups', perm: 'backups.view' },
    { key: 'settings', perm: 'servers.settings' },
  ].filter((tab) => !tab.perm || can(tab.perm));

  const refresh = useCallback(async () => {
    try {
      const data = await api.get('/api/servers');
      const found = data.servers.find((s) => s.id === id);
      if (!found) return setError('not found');
      setServer(found);
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, [id]);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 10000);
    return () => clearInterval(timer);
  }, [refresh]);

  // live status/players/stats
  useEffect(() => {
    const sock = getLiveSocket();
    sock.subscribe(id);
    const off = sock.on((msg) => {
      if (msg.serverId !== id) return;
      if (['status', 'players', 'stats'].includes(msg.type)) {
        setServer((prev) => (prev ? { ...prev, [msg.type]: msg.payload } : prev));
      }
    });
    return () => {
      off();
      sock.unsubscribe(id);
    };
  }, [id]);

  if (error) return <div className="error-box">{error}</div>;
  if (!server) return <div className="muted">{t('common.loading')}</div>;

  const base = `/servers/${id}`;
  return (
    <>
      <div className="page-title">
        <h1>
          {server.name}{' '}
          <span className={`badge ${server.status}`}>{t(`status.${server.status}`)}</span>
        </h1>
        <ServerActions server={server} t={t} can={can} onChanged={refresh} />
      </div>
      <div className="tabs">
        {TABS.map((tab) => (
          <NavLink key={tab.key} to={`${base}/${tab.key}`} end className={({ isActive }) => (isActive ? 'active' : '')}>
            {t(`tab.${tab.key}`)}
          </NavLink>
        ))}
      </div>
      <Routes>
        <Route index element={<Overview server={server} t={t} can={can} />} />
        <Route path="overview" element={<Overview server={server} t={t} can={can} />} />
        <Route path="console" element={<Console serverId={id} t={t} status={server.status} can={can} />} />
        <Route path="players" element={<Players players={server.players || []} t={t} />} />
        <Route path="config" element={<Config serverId={id} t={t} status={server.status} can={can} />} />
        <Route path="files" element={<Files serverId={id} t={t} status={server.status} can={can} />} />
        <Route path="backups" element={<Backups serverId={id} t={t} status={server.status} can={can} />} />
        <Route path="settings" element={<Settings server={server} t={t} can={can} onChanged={refresh} />} />
      </Routes>
    </>
  );
}

function ServerActions({ server, t, can, onChanged }) {
  const running = server.status === 'running' || server.status === 'starting';
  const act = async (a) => {
    try {
      await api.post(`/api/servers/${server.id}/${a}`);
      onChanged();
    } catch (e) {
      alert(e.message);
    }
  };
  const fileRef = useRef(null);

  const uploadJar = async (file) => {
    const fd = new FormData();
    fd.append('jar', file);
    try {
      await api.upload(`/api/servers/${server.id}/jar`, fd);
      onChanged();
    } catch (e) {
      alert(e.message);
    }
  };

  return (
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      {can('files.upload') && !server.hasJar && !running && (
        <>
          <button className="btn small" onClick={() => fileRef.current?.click()}>{t('server.uploadJar')}</button>
          <input ref={fileRef} type="file" accept=".jar" style={{ display: 'none' }}
            onChange={(e) => e.target.files[0] && uploadJar(e.target.files[0])} />
        </>
      )}
      {can('servers.control') && server.hasJar && !running && server.status !== 'stopping' && (
        <button className="btn small" onClick={() => act('start')}>{t('server.start')}</button>
      )}
      {can('servers.control') && running && server.status !== 'stopping' && (
        <>
          <button className="btn secondary small" onClick={() => act('stop')}>{t('server.stop')}</button>
          <button className="btn danger small" onClick={() => act('kill')}>{t('server.kill')}</button>
        </>
      )}
    </div>
  );
}

function Overview({ server: s, t, can }) {
  return (
    <>
      <div className="stat-row">
        <div className="stat-tile">
          <div className="label">{t('server.memUsage')}</div>
          <div className="value">{s.stats?.mem ? fmtBytes(s.stats.mem) : '—'} / {s.maxMemory} MB</div>
        </div>
        {can('system.view') && (
          <div className="stat-tile">
            <div className="label">{t('server.cpuUsage')}</div>
            <div className="value">{s.stats?.cpu ? `${s.stats.cpu.toFixed(1)}%` : '—'}</div>
          </div>
        )}
        {can('players.view') && (
          <div className="stat-tile">
            <div className="label">{t('players.count')}</div>
            <div className="value">{s.players?.length ?? 0}</div>
          </div>
        )}
      </div>
      <div className="card">
        <div className="meta" style={{ display: 'flex', gap: 24, flexWrap: 'wrap', color: 'var(--muted)', fontSize: 14 }}>
          <span>{t('server.owner')}: <strong style={{ color: 'var(--text)' }}>{s.ownerName}</strong></span>
          <span>{t('server.createdAt')}: <strong style={{ color: 'var(--text)' }}>{new Date(s.createdAt).toLocaleString()}</strong></span>
          <span>{t('create.maxMem')}: <strong style={{ color: 'var(--text)' }}>{s.maxMemory} MB</strong></span>
          <span>server.jar: <strong style={{ color: 'var(--text)' }}>{s.hasJar ? t('server.jarOk') : '—'}</strong></span>
        </div>
      </div>
    </>
  );
}

function Console({ serverId, t, status, can }) {
  const [logs, setLogs] = useState(null);
  const [cmd, setCmd] = useState('');
  const boxRef = useRef(null);

  useEffect(() => {
    api.get(`/api/servers/${serverId}/logs`).then((d) => setLogs(d.logs)).catch(() => setLogs([]));
  }, [serverId]);

  useEffect(() => {
    const sock = getLiveSocket();
    const off = sock.on((msg) => {
      if (msg.serverId === serverId && msg.type === 'log') {
        setLogs((prev) => [...(prev || []), msg.payload].slice(-1000));
      }
    });
    return off;
  }, [serverId]);

  useEffect(() => {
    if (boxRef.current) boxRef.current.scrollTop = boxRef.current.scrollHeight;
  }, [logs]);

  const send = async (e) => {
    e.preventDefault();
    if (!cmd.trim()) return;
    await api.post(`/api/servers/${serverId}/command`, { command: cmd }).catch(() => {});
    setCmd('');
  };

  return (
    <div className="card">
      <div className="console-box" ref={boxRef}>
        {logs === null ? t('common.loading') : logs.map((line, i) => (
          <div key={i} className="console-line">
            {line.startsWith('[panel]') ? <span className="panel-cmd">{line}</span> : line}
          </div>
        ))}
      </div>
      {can('console.command') && (
        <form className="console-form" onSubmit={send}>
          <input
            value={cmd}
            onChange={(e) => setCmd(e.target.value)}
            placeholder={t('console.placeholder')}
            dir="ltr"
            disabled={status !== 'running'}
          />
          <button className="btn" disabled={status !== 'running' || !cmd.trim()}>{t('console.send')}</button>
        </form>
      )}
    </div>
  );
}

function Players({ players, t }) {
  return (
    <div className="card">
      {players.length === 0 ? (
        <span className="muted">{t('players.none')}</span>
      ) : (
        <div className="player-list">
          {players.map((p) => (
            <div key={p} className="player-chip"><span className="dot" />{p}</div>
          ))}
        </div>
      )}
    </div>
  );
}

function Config({ serverId, t, status, can }) {
  const [props, setProps] = useState(null);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');

  useEffect(() => {
    api.get(`/api/servers/${serverId}/properties`).then((d) => setProps(d.properties)).catch((e) => setError(e.message));
  }, [serverId]);

  const set = (k, v) => setProps({ ...props, [k]: v });
  const addKey = () => {
    const k = prompt(t('config.key'));
    if (k && k.trim()) setProps({ ...props, [k.trim()]: '' });
  };

  const save = async () => {
    setOk(''); setError('');
    try {
      await api.put(`/api/servers/${serverId}/properties`, { properties: props });
      setOk('✓');
    } catch (e) {
      setError(e.message);
    }
  };

  if (error) return <div className="error-box">{error}</div>;
  if (!props) return <div className="muted">{t('common.loading')}</div>;

  const stopped = status === 'stopped' || status === 'crashed';
  const writable = can('config.write') && stopped;

  return (
    <div className="card">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
        <div>
          <strong>{t('config.title')}</strong>
          <div className="muted" style={{ fontSize: 13 }}>{t('config.desc')}</div>
        </div>
        {writable && (
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn secondary small" onClick={addKey}>+ {t('config.addKey')}</button>
            <button className="btn small" onClick={save}>{t('common.save')}</button>
          </div>
        )}
      </div>
      {ok && <div className="ok-box">{ok}</div>}
      <table className="props-table">
        <thead>
          <tr><th>{t('config.key')}</th><th>{t('config.value')}</th></tr>
        </thead>
        <tbody>
          {Object.entries(props).map(([k, v]) => (
            <tr key={k}>
              <td className="mono" style={{ width: '35%' }}>{k}</td>
              <td><input value={v} disabled={!writable} onChange={(e) => set(k, e.target.value)} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Files({ serverId, t, status, can }) {
  const [path, setPath] = useState('');
  const [entries, setEntries] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null); // file path being edited
  const [fileContent, setFileContent] = useState('');
  const fileRef = useRef(null);

  const load = useCallback(async (p) => {
    setError('');
    try {
      const d = await api.get(`/api/servers/${serverId}/files?path=${encodeURIComponent(p)}`);
      setEntries(d.entries);
      setPath(p);
    } catch (e) {
      setError(e.message);
    }
  }, [serverId]);

  useEffect(() => { load(''); }, [load]);

  const openFile = async (p) => {
    setError('');
    try {
      const d = await api.get(`/api/servers/${serverId}/file?path=${encodeURIComponent(p)}`);
      setEditing(p);
      setFileContent(d.content);
    } catch (e) {
      setError(e.message);
    }
  };

  const saveFile = async () => {
    try {
      await api.put(`/api/servers/${serverId}/file`, { path: editing, content: fileContent });
      setEditing(null);
    } catch (e) {
      setError(e.message);
    }
  };

  const uploadFiles = async (files) => {
    const fd = new FormData();
    fd.append('path', path);
    for (const f of files) fd.append('files', f);
    try {
      await api.upload(`/api/servers/${serverId}/files/upload`, fd);
      load(path);
    } catch (e) {
      setError(e.message);
    }
  };

  const mkdir = async () => {
    const name = prompt(t('files.folderName'));
    if (!name) return;
    try {
      await api.post(`/api/servers/${serverId}/files/mkdir`, { path, name });
      load(path);
    } catch (e) {
      setError(e.message);
    }
  };

  const del = async (p) => {
    if (!confirm(t('common.confirm'))) return;
    try {
      await api.post(`/api/servers/${serverId}/files/delete`, { path: p });
      load(path);
    } catch (e) {
      setError(e.message);
    }
  };

  const crumbs = path ? path.split('/') : [];

  if (editing !== null) {
    return (
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12, gap: 10, flexWrap: 'wrap' }}>
          <div><strong>{t('files.editFile')}:</strong> <span className="mono">{editing}</span></div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn secondary small" onClick={() => setEditing(null)}>{t('common.close')}</button>
            {can('files.write') && (
              <button className="btn small" onClick={saveFile}>{t('common.save')}</button>
            )}
          </div>
        </div>
        <textarea
          className="editor-area"
          value={fileContent}
          onChange={(e) => setFileContent(e.target.value)}
          disabled={!can('files.write')}
          spellCheck={false}
        />
      </div>
    );
  }

  return (
    <div className="card">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
        <div className="breadcrumb">
          <a onClick={() => load('')}>/</a>
          {crumbs.map((c, i) => (
            <React.Fragment key={i}>
              {' / '}
              <a onClick={() => load(crumbs.slice(0, i + 1).join('/'))}>{c}</a>
            </React.Fragment>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {can('files.write') && (
            <button className="btn secondary small" onClick={mkdir}>{t('files.mkdir')}</button>
          )}
          {can('files.upload') && (
            <>
              <button className="btn secondary small" onClick={() => fileRef.current?.click()}>{t('files.upload')}</button>
              <input
                ref={fileRef}
                type="file"
                multiple
                style={{ display: 'none' }}
                onChange={(e) => e.target.files.length && uploadFiles([...e.target.files])}
              />
            </>
          )}
        </div>
      </div>
      {error && <div className="error-box">{error}</div>}
      {entries === null ? (
        <div className="muted">{t('common.loading')}</div>
      ) : entries.length === 0 ? (
        <div className="muted">{t('files.empty')}</div>
      ) : (
        <table className="file-table">
          <tbody>
            {entries.map((e) => {
              const full = path ? `${path}/${e.name}` : e.name;
              return (
                <tr key={e.name}>
                  <td>
                    <span className="fname" onClick={() => (e.dir ? load(full) : openFile(full))}>
                      <span>{e.dir ? '📁' : '📄'}</span>
                      <span className="mono">{e.name}</span>
                    </span>
                  </td>
                  <td style={{ width: 90, color: 'var(--muted)' }}>{e.dir ? '' : fmtBytes(e.size)}</td>
                  <td style={{ width: 60, textAlign: 'end' }}>
                    {can('files.delete') && (
                      <button className="btn danger small" onClick={() => del(full)}>✕</button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}

function Backups({ serverId, t, status, can }) {
  const [backups, setBackups] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const d = await api.get(`/api/servers/${serverId}/backups`);
      setBackups(d.backups);
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, [serverId]);

  useEffect(() => { load(); }, [load]);

  const create = async () => {
    setBusy(true);
    setError('');
    try {
      await api.post(`/api/servers/${serverId}/backups`);
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const restore = async (name) => {
    if (!confirm(t('common.confirm'))) return;
    try {
      await api.post(`/api/servers/${serverId}/backups/${encodeURIComponent(name)}/restore`);
      load();
    } catch (e) {
      setError(e.message);
    }
  };

  const del = async (name) => {
    if (!confirm(t('common.confirm'))) return;
    try {
      await api.del(`/api/servers/${serverId}/backups/${encodeURIComponent(name)}`);
      load();
    } catch (e) {
      setError(e.message);
    }
  };

  const running = status === 'running' || status === 'starting';

  return (
    <div className="card">
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
        <strong>{t('tab.backups')}</strong>
        {can('backups.create') && (
          <button className="btn small" onClick={create} disabled={busy}>{busy ? t('backups.creating') : t('backups.create')}</button>
        )}
      </div>
      {error && <div className="error-box">{error}</div>}
      {backups === null ? (
        <div className="muted">{t('common.loading')}</div>
      ) : backups.length === 0 ? (
        <div className="muted">{t('backups.empty')}</div>
      ) : (
        backups.map((b) => (
          <div key={b.name} className="backup-row">
            <div>
              <div className="mono">{b.name}</div>
              <div className="muted" style={{ fontSize: 13 }}>
                {new Date(b.createdAt).toLocaleString()} · {fmtBytes(b.size)}
              </div>
            </div>
            <div className="actions">
              <a
                className="btn secondary small"
                href={`/api/servers/${serverId}/backups/${encodeURIComponent(b.name)}/download?token=${encodeURIComponent(localStorage.getItem('mcpanel_token'))}`}
              >
                {t('backups.download')}
              </a>
              {can('backups.restore') && (
                <button className="btn small" disabled={running} onClick={() => restore(b.name)}>{t('backups.restore')}</button>
              )}
              {can('backups.delete') && (
                <button className="btn danger small" onClick={() => del(b.name)}>✕</button>
              )}
            </div>
          </div>
        ))
      )}
    </div>
  );
}

function Settings({ server: s, t, can, onChanged }) {
  const navigate = useNavigate();
  const [name, setName] = useState(s.name);
  const [minMemory, setMin] = useState(String(s.minMemory));
  const [maxMemory, setMax] = useState(String(s.maxMemory));
  const [javaArgs, setJavaArgs] = useState(s.javaArgs || '');
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');

  const save = async (e) => {
    e.preventDefault();
    setError(''); setOk('');
    try {
      await api.patch(`/api/servers/${s.id}`, { name, minMemory: +minMemory, maxMemory: +maxMemory, javaArgs });
      setOk('✓');
      onChanged();
    } catch (err) {
      setError(err.message);
    }
  };

  const del = async () => {
    if (!confirm(t('settings.deleteWarn') + '\n\n' + t('common.confirm'))) return;
    try {
      await api.del(`/api/servers/${s.id}`);
      navigate('/');
    } catch (e) {
      setError(e.message);
    }
  };

  return (
    <>
      <div className="card" style={{ maxWidth: 560 }}>
        <h3 style={{ marginTop: 0 }}>{t('settings.title')}</h3>
        {error && <div className="error-box">{error}</div>}
        {ok && <div className="ok-box">{ok}</div>}
        <form onSubmit={save}>
          <label className="field">
            <span>{t('settings.name')}</span>
            <input value={name} onChange={(e) => setName(e.target.value)} disabled={!can('servers.settings')} required />
          </label>
          <div style={{ display: 'flex', gap: 12 }}>
            <label className="field" style={{ flex: 1 }}>
              <span>{t('settings.minMem')}</span>
              <input type="number" min="128" step="128" value={minMemory} onChange={(e) => setMin(e.target.value)} disabled={!can('servers.settings')} required />
            </label>
            <label className="field" style={{ flex: 1 }}>
              <span>{t('settings.maxMem')}</span>
              <input type="number" min="128" step="128" value={maxMemory} onChange={(e) => setMax(e.target.value)} disabled={!can('servers.settings')} required />
            </label>
          </div>
          <label className="field">
            <span>{t('settings.javaArgs')}</span>
            <input value={javaArgs} onChange={(e) => setJavaArgs(e.target.value)} disabled={!can('servers.settings')} dir="ltr" />
          </label>
          {can('servers.settings') && <button className="btn">{t('common.save')}</button>}
        </form>
      </div>
      {can('servers.delete') && (
        <div className="card" style={{ maxWidth: 560, marginTop: 16, borderColor: 'var(--danger)' }}>
          <h3 style={{ marginTop: 0, color: 'var(--danger)' }}>{t('settings.deleteServer')}</h3>
          <p className="muted">{t('settings.deleteWarn')}</p>
          <button className="btn danger" onClick={del}>{t('common.delete')}</button>
        </div>
      )}
    </>
  );
}
