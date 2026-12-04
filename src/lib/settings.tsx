import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { DEFAULT_SETTINGS, type AllSettings, type SettingsKey } from '../../shared/types';
import { api } from './api';

interface Ctx {
  settings: AllSettings;
  loaded: boolean;
  saving: boolean;
  error: string | null;
  update: <K extends SettingsKey>(key: K, patch: Partial<AllSettings[K]>) => void;
  saveNow: <K extends SettingsKey>(key: K, value: AllSettings[K]) => Promise<void>;
  reload: () => Promise<void>;
}

const SettingsContext = createContext<Ctx | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<AllSettings>(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timers = useRef<Partial<Record<SettingsKey, number>>>({});
  const latest = useRef(settings);
  latest.current = settings;

  const reload = useCallback(async () => {
    try {
      setSettings(await api.get<AllSettings>('/api/settings'));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => { reload(); }, [reload]);

  const saveNow = useCallback(async <K extends SettingsKey>(key: K, value: AllSettings[K]) => {
    setSaving(true);
    try {
      const saved = await api.put<AllSettings[K]>(`/api/settings/${key}`, value);
      setSettings((s) => ({ ...s, [key]: saved }));
      setError(null);
    } catch (e) {
      setError(`Enregistrement impossible : ${(e as Error).message}`);
    } finally {
      setSaving(false);
    }
  }, []);

  // Mise à jour immédiate à l'écran, enregistrement groupé (400 ms) côté serveur.
  const update = useCallback(<K extends SettingsKey>(key: K, patch: Partial<AllSettings[K]>) => {
    setSettings((s) => {
      const next = { ...s, [key]: { ...s[key], ...patch } };
      latest.current = next;
      return next;
    });
    window.clearTimeout(timers.current[key]);
    timers.current[key] = window.setTimeout(() => saveNow(key, latest.current[key]), 400);
  }, [saveNow]);

  return <SettingsContext.Provider value={{ settings, loaded, saving, error, update, saveNow, reload }}>{children}</SettingsContext.Provider>;
}

export function useSettings() {
  const c = useContext(SettingsContext);
  if (!c) throw new Error('SettingsProvider manquant');
  return c;
}
