import React, { createContext, useContext, useEffect, useState } from 'react';
import { api, getUser } from './api.js';

const PermsContext = createContext({ user: null, perms: [], can: () => false });

export function PermsProvider({ children }) {
  const [user, setUser] = useState(() => getUser());

  useEffect(() => {
    // fresh permissions on every page load (roles can change server-side)
    api.get('/api/auth/me')
      .then((d) => {
        setUser(d.user);
        localStorage.setItem('mcpanel_user', JSON.stringify(d.user));
      })
      .catch(() => {});
  }, []);

  const perms = user?.permissions || [];
  const can = (perm) => perms.includes(perm);

  return <PermsContext.Provider value={{ user, perms, can }}>{children}</PermsContext.Provider>;
}

export function usePerms() {
  return useContext(PermsContext);
}
