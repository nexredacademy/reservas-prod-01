import { useCallback, useEffect, useState } from 'react';
import { ClinicSettings, Doctor, GalleryItem, Specialty } from './types/clinic';
import { LandingPage } from './components/LandingPage';
import { AdminDashboard } from './components/AdminDashboard';

interface LandingPayload {
  settings: ClinicSettings;
  specialties: Specialty[];
  doctors: Doctor[];
  gallery: GalleryItem[];
}

export default function App() {
  const [route, setRoute] = useState<'landing' | 'admin'>(() =>
    window.location.pathname.startsWith('/admin') ? 'admin' : 'landing'
  );
  const [data, setData] = useState<LandingPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const applyThemeTokens = useCallback((settings: ClinicSettings | null) => {
    if (!settings) return;
    const root = document.documentElement;
    root.style.setProperty('--clinic-primary', settings.primaryColor || '#1F5E5B');
    root.style.setProperty('--clinic-accent', settings.accentColor || '#B4693E');
    root.style.setProperty('--clinic-surface', settings.surfaceColor || '#FAF9F6');
    if (settings.clinicName) {
      document.title = `${settings.clinicName} — Reservas Médicas`;
    }
    // Favicon: el logo de la clínica si existe; si no, un icono con la inicial y el color primario.
    let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!link) {
      link = document.createElement('link');
      link.rel = 'icon';
      document.head.appendChild(link);
    }
    if (settings.logoUrl) {
      link.href = settings.logoUrl;
    } else {
      const initial = (settings.clinicName || 'C').trim().charAt(0).toUpperCase().replace(/[<>&"']/g, 'C');
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${settings.primaryColor || '#1F5E5B'}"/><text x="32" y="43" text-anchor="middle" font-family="sans-serif" font-size="34" font-weight="700" fill="#fff">${initial}</text></svg>`;
      link.href = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`;
    }
  }, []);

  const loadLanding = useCallback(async () => {
    try {
      setError('');
      const res = await fetch('/api/public/landing');
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(payload.error || 'No se pudo cargar la información del centro.');
      }
      setData(payload);
      applyThemeTokens(payload.settings);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error de conexión con el servidor.');
    } finally {
      setLoading(false);
    }
  }, [applyThemeTokens]);

  useEffect(() => {
    loadLanding();
  }, [loadLanding]);

  useEffect(() => {
    const onPopState = () => {
      setRoute(window.location.pathname.startsWith('/admin') ? 'admin' : 'landing');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateTo = (target: 'landing' | 'admin') => {
    const nextPath = target === 'admin' ? '/admin' : '/';
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setRoute(target);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (route === 'admin') {
    return (
      <AdminDashboard
        onBackToLanding={() => {
          loadLanding();
          navigateTo('landing');
        }}
        onDataUpdated={loadLanding}
      />
    );
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-[var(--clinic-surface)] flex items-center justify-center p-6">
        <div className="w-full max-w-4xl space-y-6 animate-pulse">
          <div className="h-10 bg-black/5 rounded-lg w-1/3" />
          <div className="h-72 bg-black/5 rounded-lg w-full" />
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="h-28 bg-black/5 rounded-lg" />
            <div className="h-28 bg-black/5 rounded-lg" />
            <div className="h-28 bg-black/5 rounded-lg" />
          </div>
        </div>
      </div>
    );
  }

  if (error || !data || !data.settings) {
    return (
      <div className="min-h-screen bg-[var(--clinic-surface)] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-[var(--clinic-border)] rounded-lg p-8 text-center">
          <h1 className="font-display text-2xl font-semibold mb-2">
            No se pudo cargar el consultorio
          </h1>
          <p className="text-sm text-[var(--clinic-muted)] mb-6">
            {error || 'Ocurrió un problema temporal al consultar la base de datos.'}
          </p>
          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                loadLanding();
              }}
              className="px-5 py-2.5 rounded-lg text-sm font-medium text-white"
              style={{ backgroundColor: 'var(--clinic-primary)' }}
            >
              Reintentar
            </button>
            <button
              type="button"
              onClick={() => navigateTo('admin')}
              className="px-4 py-2.5 rounded-lg border border-[var(--clinic-border)] text-sm font-medium"
            >
              Ir a Administración
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <LandingPage
      settings={data.settings}
      specialties={data.specialties}
      doctors={data.doctors}
      gallery={data.gallery}
      onOpenAdmin={() => navigateTo('admin')}
    />
  );
}
