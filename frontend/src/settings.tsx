import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { api, AISettings } from './api';

type Ctx = {
  apiKey: string | null;
  hasKey: boolean;
  settings: AISettings;
  loading: boolean;
  saveKey: (key: string) => Promise<void>;
  updateSettings: (s: AISettings) => Promise<void>;
  logout: () => Promise<void>;
};

const SettingsCtx = createContext<Ctx | null>(null);

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const [apiKey, setApiKey] = useState<string | null>(null);
  const [settings, setSettings] = useState<AISettings>({ provider: 'anthropic', model: 'claude-3-5-sonnet-20240620' });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const k = await api.getApiKey();
        const s = await api.getSettings();
        setApiKey(k);
        setSettings(s);
      } catch {
        setApiKey(null);
      } finally { setLoading(false); }
    })();
  }, []);

  const saveKey = useCallback(async (key: string) => {
    await api.setApiKey(key);
    setApiKey(key);
  }, []);

  const updateSettings = useCallback(async (s: AISettings) => {
    await api.saveSettings(s);
    setSettings(s);
  }, []);

  const logout = useCallback(async () => {
    await api.deleteApiKey();
    setApiKey(null);
  }, []);

  const hasKey = !!apiKey;

  return (
    <SettingsCtx.Provider value={{ apiKey, hasKey, settings, loading, saveKey, updateSettings, logout }}>
      {children}
    </SettingsCtx.Provider>
  );
}

export function useSettings() {
  const ctx = useContext(SettingsCtx);
  if (!ctx) throw new Error('useSettings must be inside SettingsProvider');
  return ctx;
}
