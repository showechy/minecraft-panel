import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { I18nProvider } from './i18n.jsx';
import { getToken } from './api.js';
import { PermsProvider } from './perms.jsx';
import LoginPage from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import ServerDetail from './pages/ServerDetail.jsx';
import Users from './pages/Users.jsx';
import Roles from './pages/Roles.jsx';
import Layout from './components/Layout.jsx';
import './styles.css';

function RequireAuth({ children }) {
  if (!getToken()) return <Navigate to="/login" replace />;
  return children;
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        path="/"
        element={
          <RequireAuth>
            <PermsProvider>
              <Layout />
            </PermsProvider>
          </RequireAuth>
        }
      >
        <Route index element={<Dashboard />} />
        {/* the /* lets ServerDetail's own <Routes> handle the tab sub-paths */}
        <Route path="servers/:id/*" element={<ServerDetail />} />
        <Route path="users" element={<Users />} />
        <Route path="roles" element={<Roles />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

function App() {
  return (
    <I18nProvider>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </I18nProvider>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
