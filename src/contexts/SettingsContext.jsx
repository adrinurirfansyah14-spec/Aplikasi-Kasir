import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { settingsAPI } from '../api';
import { useAuth } from './AuthContext';
import { useScanner } from './ScannerContext';

const STORE_SETTINGS_STORAGE_KEY = 'pos_store_settings_cache';

const SettingsContext = createContext({
  settings: null,
  refreshSettings: async () => null,
  saveStoreName: async () => null,
  setSettings: () => {},
});

function readCachedSettings() {
  try {
    const raw = localStorage.getItem(STORE_SETTINGS_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeCachedSettings(s) {
  try {
    if (s) {
      localStorage.setItem(STORE_SETTINGS_STORAGE_KEY, JSON.stringify(s));
    }
  } catch {}
}

export function SettingsProvider({ children }) {
  const { user } = useAuth();
  const { socket } = useScanner() || {};
  const [settings, setSettingsState] = useState(() => readCachedSettings());

  const applySettings = useCallback((next) => {
    if (!next) return;
    setSettingsState(next);
    writeCachedSettings(next);
  }, []);

  const refreshSettings = useCallback(async () => {
    if (!user) return null;
    try {
      const s = await settingsAPI.get();
      applySettings(s);
      return s;
    } catch {
      return null;
    }
  }, [user, applySettings]);

  const saveStoreName = useCallback(async (storeName) => {
    const updated = await settingsAPI.updateStoreName(storeName.trim());
    applySettings(updated);
    return updated;
  }, [applySettings]);

  useEffect(() => {
    if (user) {
      refreshSettings();
    }
  }, [user, refreshSettings]);

  useEffect(() => {
    if (!socket) return;
    const handleSettingsUpdated = (updated) => {
      if (updated && typeof updated === 'object') {
        applySettings(updated);
      } else {
        refreshSettings();
      }
    };
    socket.on('settings-updated', handleSettingsUpdated);
    return () => {
      socket.off('settings-updated', handleSettingsUpdated);
    };
  }, [socket, applySettings, refreshSettings]);

  return (
    <SettingsContext.Provider
      value={{ settings, refreshSettings, saveStoreName, setSettings: applySettings }}
    >
      {children}
    </SettingsContext.Provider>
  );
}

export const useSettings = () => useContext(SettingsContext);
