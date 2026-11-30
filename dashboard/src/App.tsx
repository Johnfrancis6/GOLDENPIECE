import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router';
import type { Client as SupabaseClient } from './lib/supabase';
import { AuthProvider } from './auth/AuthProvider';
import { Guard } from './auth/Guard';
import { LangContext, initialLang, type Lang } from './i18n';
import { Layout } from './shell/Layout';
import { Login } from './screens/Login';
import { QueuePage } from './queue/QueuePage';
import { applyTheme, type Scheme } from './theme';
import { ThemeContext, initialScheme } from './theme/ThemeContext';

// Tabs other than the queue load on demand (B9.5: keeps the first load small).
const OpsPage = lazy(() => import('./ops/OpsPage').then((m) => ({ default: m.OpsPage })));
const SettingsPage = lazy(() => import('./settings/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const Legal = lazy(() => import('./screens/Legal').then((m) => ({ default: m.Legal })));

export function App({ client }: { client: SupabaseClient }) {
  const [lang, setLangState] = useState<Lang>(initialLang);
  const [scheme, setSchemeState] = useState<Scheme>(initialScheme);

  useEffect(() => {
    applyTheme(scheme);
  }, [scheme]);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const langCtx = useMemo(() => ({
    lang,
    setLang: (l: Lang) => {
      setLangState(l);
      try { localStorage.setItem('gp.lang', l); } catch { /* storage blocked */ }
    },
  }), [lang]);
  const themeCtx = useMemo(() => ({
    scheme,
    setScheme: (s: Scheme) => {
      setSchemeState(s);
      try { localStorage.setItem('gp.theme', s); } catch { /* storage blocked */ }
    },
  }), [scheme]);

  return (
    <LangContext.Provider value={langCtx}>
      <ThemeContext.Provider value={themeCtx}>
        <AuthProvider client={client}>
          <BrowserRouter>
            <Suspense fallback={null}>
            <Routes>
              <Route path="/login" element={<Login />} />
              <Route path="/legal" element={<Legal />} />
              <Route element={<Guard><Layout /></Guard>}>
                <Route index element={<QueuePage />} />
                <Route path="alerts/:id" element={<QueuePage />} />
                <Route path="settings" element={<SettingsPage />} />
                <Route path="ops" element={<OpsPage />} />
              </Route>
            </Routes>
            </Suspense>
          </BrowserRouter>
        </AuthProvider>
      </ThemeContext.Provider>
    </LangContext.Provider>
  );
}
