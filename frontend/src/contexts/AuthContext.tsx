import React, { createContext, useContext, useState, useEffect } from 'react';
import { User, UserRole } from '../types';
import { api } from '../services/api';

interface AuthContextType {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
  switchRoleForDemo: (role: UserRole) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(() => {
    const saved = localStorage.getItem('grc_user');
    return saved ? JSON.parse(saved) : null;
  });
  const [token, setToken] = useState<string | null>(() => localStorage.getItem('grc_token'));
  const [isLoading, setIsLoading] = useState<boolean>(true);

  useEffect(() => {
    const initAuth = async () => {
      const storedToken = localStorage.getItem('grc_token');
      if (storedToken) {
        try {
          const res = await api.getMe();
          setUser(res.user);
          localStorage.setItem('grc_user', JSON.stringify(res.user));
        } catch {
          localStorage.removeItem('grc_token');
          localStorage.removeItem('grc_user');
          setUser(null);
          setToken(null);
        }
      }
      setIsLoading(false);
    };

    initAuth();

    const handleUnauthorized = () => {
      setUser(null);
      setToken(null);
    };

    window.addEventListener('grc-unauthorized', handleUnauthorized);
    return () => window.removeEventListener('grc-unauthorized', handleUnauthorized);
  }, []);

  const login = async (email: string, password: string) => {
    const res = await api.login(email, password);
    localStorage.setItem('grc_token', res.token);
    localStorage.setItem('grc_user', JSON.stringify(res.user));
    setToken(res.token);
    setUser(res.user);
  };

  const logout = () => {
    localStorage.removeItem('grc_token');
    localStorage.removeItem('grc_user');
    setToken(null);
    setUser(null);
  };

  const switchRoleForDemo = async (role: UserRole) => {
    if (import.meta.env.VITE_DEMO_MODE !== 'true') {
      throw new Error('Demo quick-switch is disabled in this environment.');
    }
    const roleEmailMap: Record<UserRole, string> = {
      admin: 'admin@grc.local',
      grc_user: 'grc@grc.local',
      bu_user: 'bu@grc.local',
      viewer: 'viewer@grc.local'
    };
    const email = roleEmailMap[role];
    await login(email, 'Password123!');
  };

  return (
    <AuthContext.Provider value={{ user, token, isLoading, login, logout, switchRoleForDemo }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
