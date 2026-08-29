import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { I18nProvider, useI18n } from './i18n.jsx';
import { getToken, getUser } from './api.js';
import LoginPage from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import ServerDetail from './pages/ServerDetail.jsx';
import Users from './pages/Users.jsx';
import Layout from './components/Layout.jsx';
import './styles.css';

function RequireAuth({ children }) {
  if (!getToken()) return <Navigate to="/login" replace />;
  return children;
}

function RequireAdmin({ children }) {
  const user = getUser();
  if (!getToken() || user?.role !== 'admin') return <Navigate to="/" replace />;
  return children;
}

function LangSwitch() {
  const { lang, setLang } = useI18n();
  return (
    <select className="lang-select" value={lang} onChange={(e) => setLang(e.target.value)} title="Language">
      <option value="en">EN</option>
      <option value="fa">فا</option>
    </select>
  );
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        path="/"
        element={
          <RequireAuth>
            <Layout />
          </RequireAuth>
        }
      >
        <Route index element={<Dashboard />} />
        {/* the /* lets ServerDetail's own <Routes> handle the tab sub-paths */}
        <Route path="servers/:id/*" element={<ServerDetail />} />
        <Route
          path="users"
          element={
            <RequireAdmin>
              <Users />
            </RequireAdmin>
          }
        />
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
