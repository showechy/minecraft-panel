import React from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useI18n } from '../i18n.jsx';
import { getUser, clearSession } from '../api.js';

export default function Layout() {
  const { t } = useI18n();
  const user = getUser();
  const navigate = useNavigate();

  const logout = () => {
    clearSession();
    navigate('/login');
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="cube" />
          {t('app.title')}
        </div>
        <NavLink to="/" end className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}>
          {t('nav.servers')}
        </NavLink>
        {user?.role === 'admin' && (
          <NavLink to="/users" className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}>
            {t('nav.users')}
          </NavLink>
        )}
        <div className="spacer" />
        <div className="user-box">
          <span>{user?.username}</span>
          <button className="btn secondary small" onClick={logout}>{t('nav.logout')}</button>
        </div>
      </aside>
      <main className="main">
        <Outlet />
      </main>
    </div>
  );
}
