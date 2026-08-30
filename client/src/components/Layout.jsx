import React from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useI18n } from '../i18n.jsx';
import { clearSession } from '../api.js';
import { usePerms } from '../perms.jsx';

export default function Layout() {
  const { t } = useI18n();
  const { user, can } = usePerms();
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
        {can('servers.view') && (
          <NavLink to="/" end className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}>
            {t('nav.servers')}
          </NavLink>
        )}
        {can('users.manage') && (
          <NavLink to="/users" className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}>
            {t('nav.users')}
          </NavLink>
        )}
        {can('roles.manage') && (
          <NavLink to="/roles" className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}>
            {t('nav.roles')}
          </NavLink>
        )}
        <div className="spacer" />
        <div className="user-box">
          <span title={user?.roleName}>{user?.username} · {user?.roleName}</span>
          <button className="btn secondary small" onClick={logout}>{t('nav.logout')}</button>
        </div>
      </aside>
      <main className="main">
        <Outlet />
      </main>
    </div>
  );
}
