import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, setSession } from '../api.js';
import { useI18n } from '../i18n.jsx';

export default function LoginPage() {
  const { t, lang, setLang } = useI18n();
  const navigate = useNavigate();
  const [needsSetup, setNeedsSetup] = useState(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get('/api/auth/status').then((d) => setNeedsSetup(d.needsSetup)).catch(() => setNeedsSetup(false));
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const endpoint = needsSetup ? '/api/auth/setup' : '/api/auth/login';
      const data = await api.post(endpoint, { username, password });
      setSession(data.token, data.user);
      navigate('/');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (needsSetup === null) return null;

  return (
    <div className="login-wrap">
      <div className="login-card">
        <div className="lang-row">
          <select className="lang-select" value={lang} onChange={(e) => setLang(e.target.value)}>
            <option value="en">English</option>
            <option value="fa">فارسی</option>
          </select>
        </div>
        <h1>{needsSetup ? t('setup.title') : t('login.title')}</h1>
        {needsSetup && <div className="sub">{t('setup.desc')}</div>}
        {error && <div className="error-box">{error}</div>}
        <form onSubmit={submit}>
          <label className="field">
            <span>{t('login.username')}</span>
            <input value={username} onChange={(e) => setUsername(e.target.value)} autoFocus autoComplete="username" />
          </label>
          <label className="field">
            <span>{t('login.password')}</span>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
          </label>
          <button className="btn" style={{ width: '100%' }} disabled={busy || !username || !password}>
            {needsSetup ? t('setup.submit') : t('login.submit')}
          </button>
        </form>
      </div>
    </div>
  );
}
