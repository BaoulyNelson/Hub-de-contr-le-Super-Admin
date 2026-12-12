import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bell,
  ChevronDown,
  FileText,
  FolderGit2,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Settings,
  ShieldCheck,
  UserCircle,
  X,
} from 'lucide-react';
import type {
  AdminProfile,
  AuditLogEntry,
  AuthSessionState,
  HubAlert,
  HubOverview,
  HubProject,
  HubSettings,
  PeriodOption,
  ProjectInput,
  ProjectUpdateInput,
} from './domain/hub.ts';
import { setLockedHandler, setUnauthorizedHandler } from './lib/apiClient.ts';
import { useIdleAutoLock } from './hooks/useIdleAutoLock.ts';
import type { HubDataProvider } from './providers/HubDataProvider.ts';
import { HttpProvider } from './providers/HttpProvider.ts';
import { MockProvider } from './providers/MockProvider.ts';
import { HeaderClock } from './components/HeaderClock.tsx';
import { IdleWarningModal } from './components/IdleWarningModal.tsx';
import { LogoutConfirmModal } from './components/LogoutConfirmModal.tsx';
import { OfflineBanner } from './components/OfflineBanner.tsx';
import { ThemeToggle } from './components/ThemeToggle.tsx';
import { AlertsView } from './features/alerts/AlertsView.tsx';
import { AuditLogView } from './features/audit/AuditLogView.tsx';
import { LockScreenView } from './features/auth/LockScreenView.tsx';
import { LoginView } from './features/auth/LoginView.tsx';
import { DashboardView } from './features/dashboard/DashboardView.tsx';
import { ProfileView } from './features/profile/ProfileView.tsx';
import { ProjectDetailView } from './features/project-detail/ProjectDetailView.tsx';
import { ProjectsAdminView } from './features/projects-admin/ProjectsAdminView.tsx';
import { SettingsView } from './features/settings/SettingsView.tsx';

type NavSection =
  | 'dashboard'
  | 'projects'
  | 'alerts'
  | 'profile'
  | 'audit'
  | 'settings';

export default function App() {
  const [dark, setDark] = useState(true);
  const [offline, setOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const httpProvider = useMemo(() => new HttpProvider(), []);
  const mockProvider = useMemo(() => new MockProvider(), []);

  const [authState, setAuthState] = useState<AuthSessionState | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [providerMode, setProviderMode] = useState<'demo' | 'live'>('demo');

  const provider: HubDataProvider = providerMode === 'demo' ? mockProvider : httpProvider;

  const [section, setSection] = useState<NavSection>('dashboard');
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [period, setPeriod] = useState<PeriodOption>('7d');

  const [overview, setOverview] = useState<HubOverview | null>(null);
  const [projectsList, setProjectsList] = useState<HubProject[]>([]);
  const [alerts, setAlerts] = useState<HubAlert[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [adminProfile, setAdminProfile] = useState<AdminProfile | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  const [syncingAll, setSyncingAll] = useState(false);
  const [syncingIds, setSyncingIds] = useState<Set<string>>(new Set());
  const [logoutModalOpen, setLogoutModalOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [lockReason, setLockReason] = useState<'manual' | 'idle' | 'server' | null>(null);
  const [sessionAnnouncement, setSessionAnnouncement] = useState('');
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);
  const mainScrollRef = useRef<HTMLDivElement | null>(null);
  const faviconLogo = overview
    ? overview.settings.platform?.logoDataUrl ?? null
    : authState?.platformLogoDataUrl ?? null;

  const wipeSensitiveDataInMemory = useCallback(() => {
    setOverview(null);
    setProjectsList([]);
    setAlerts([]);
    setAuditLogs([]);
    setAdminProfile(null);
    setDataError(null);
    setLogoutModalOpen(false);
    setSidebarOpen(false);
    setProfileMenuOpen(false);
  }, []);

  const resetAllStateInMemory = useCallback(() => {
    wipeSensitiveDataInMemory();
    setSection('dashboard');
    setSelectedProjectId(null);
    setPeriod('7d');
    setLockReason(null);
  }, [wipeSensitiveDataInMemory]);

  useEffect(() => {
    mainScrollRef.current?.scrollTo({ top: 0 });
  }, [section, selectedProjectId]);

  useEffect(() => {
    if (!profileMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setProfileMenuOpen(false);
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [profileMenuOpen]);

  // Thème clair/sombre sans localStorage
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
  }, [dark]);

  // Synchroniser le titre du navigateur avec le nom configuré de la plateforme
  useEffect(() => {
    const customName = overview?.settings.platform?.platformName?.trim();
    document.title = customName || 'Hub de contrôle Super-Admin';
  }, [overview?.settings.platform?.platformName]);

  useEffect(() => {
    if (!faviconLogo) return;

    const mimeType = /^data:(image\/(?:png|jpeg|webp));base64,/i.exec(faviconLogo)?.[1];
    if (!mimeType) return;

    const iconLinks = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]'));
    const originalIcons = iconLinks.map((link) => ({
      link,
      href: link.getAttribute('href'),
      type: link.getAttribute('type'),
    }));

    iconLinks.forEach((link) => {
      link.href = faviconLogo;
      link.type = mimeType;
    });

    return () => {
      originalIcons.forEach(({ link, href, type }) => {
        if (href === null) link.removeAttribute('href');
        else link.setAttribute('href', href);
        if (type === null) link.removeAttribute('type');
        else link.setAttribute('type', type);
      });
    };
  }, [faviconLogo]);

  // Surveillance état réseau navigateur
  useEffect(() => {
    const goOffline = () => setOffline(true);
    const goOnline = () => setOffline(false);
    window.addEventListener('offline', goOffline);
    window.addEventListener('online', goOnline);
    return () => {
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('online', goOnline);
    };
  }, []);

  // Gestion centralisée des 401 et 423 SESSION_LOCKED
  useEffect(() => {
    setUnauthorizedHandler(() => {
      resetAllStateInMemory();
      setAuthState((prev) =>
        prev
          ? {
              ...prev,
              authenticated: false,
              locked: false,
              adminEmail: null,
              adminUsername: null,
              adminDisplayName: null,
              adminAvatarDataUrl: null,
              companyName: null,
              pinEnabled: false,
              expiresAt: null,
            }
          : null,
      );
      setSessionAnnouncement('Session expirée. Veuillez vous reconnecter.');
    });
    setLockedHandler(() => {
      wipeSensitiveDataInMemory();
      setLockReason('server');
      setAuthState((prev) => (prev ? { ...prev, locked: true } : prev));
      setSessionAnnouncement('Session verrouillée côté serveur.');
    });
    return () => {
      setUnauthorizedHandler(null);
      setLockedHandler(null);
    };
  }, [resetAllStateInMemory, wipeSensitiveDataInMemory]);

  // Vérification session au démarrage
  useEffect(() => {
    let cancelled = false;
    httpProvider
      .getAuthState()
      .then((state) => {
        if (!cancelled) {
          setAuthState(state);
          setProviderMode(state.mode);
          if (state.locked) {
            setLockReason('server');
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAuthState({
            authenticated: false,
            locked: false,
            mode: 'demo',
            liveReady: false,
            requiresSetup: false,
            totpEnabled: false,
            demoLoginAllowed: true,
            googleAuthEnabled: false,
            adminEmail: null,
            adminUsername: null,
            adminDisplayName: null,
            companyName: null,
            idleTimeoutMinutes: 10,
            expiresAt: null,
          });
        }
      })
      .finally(() => {
        if (!cancelled) setAuthLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [httpProvider]);

  const isSessionActiveAndUnlocked = Boolean(authState?.authenticated && !authState.locked);

  const handleLockSession = useCallback(
    async (reason: 'manual' | 'idle' = 'manual') => {
      if (!authState?.authenticated || authState.locked) return;
      const capturedAvatar =
        adminProfile?.avatarDataUrl ?? authState.adminAvatarDataUrl ?? null;
      const capturedUsername =
        adminProfile?.username?.trim() || authState.adminUsername || null;
      const capturedDisplayName =
        adminProfile?.fullName?.trim() || authState.adminDisplayName || null;
      // Purge immédiate des données sensibles en mémoire (section/selectedProjectId/period restent en mémoire)
      wipeSensitiveDataInMemory();
      setLockReason(reason);
      setAuthState((prev) =>
        prev
          ? {
              ...prev,
              locked: true,
              adminAvatarDataUrl: prev.adminAvatarDataUrl || capturedAvatar,
              adminUsername: capturedUsername ?? prev.adminUsername,
              adminDisplayName: capturedDisplayName ?? prev.adminDisplayName,
            }
          : prev,
      );
      setSessionAnnouncement(
        reason === 'idle'
          ? 'Session verrouillée automatiquement pour inactivité.'
          : 'Session verrouillée.',
      );

      if (!offline) {
        try {
          const lockedAuth = await httpProvider.lockSession();
          setAuthState((prev) => ({
            ...lockedAuth,
            adminAvatarDataUrl: lockedAuth.adminAvatarDataUrl || capturedAvatar,
            adminUsername:
              providerMode === 'demo' && capturedUsername
                ? capturedUsername
                : lockedAuth.adminUsername,
            adminDisplayName:
              providerMode === 'demo' && capturedDisplayName
                ? capturedDisplayName
                : lockedAuth.adminDisplayName,
            pinEnabled: lockedAuth.pinEnabled || Boolean(prev?.pinEnabled),
            passwordSource:
              lockedAuth.passwordSource === 'unconfigured' && prev?.passwordSource
                ? prev.passwordSource
                : lockedAuth.passwordSource,
          }));
        } catch {
          // Si le serveur renvoie 401 ou est joignable plus tard, le verrou local reste effectif et le serveur sera vérifié au déverrouillage.
        }
      }
    },
    [
      adminProfile?.avatarDataUrl,
      adminProfile?.fullName,
      adminProfile?.username,
      authState?.adminAvatarDataUrl,
      authState?.adminDisplayName,
      authState?.adminUsername,
      authState?.authenticated,
      authState?.locked,
      httpProvider,
      offline,
      providerMode,
      wipeSensitiveDataInMemory,
    ],
  );

  // Raccourci clavier Ctrl+L pour verrouiller immédiatement
  useEffect(() => {
    if (!isSessionActiveAndUnlocked) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        void handleLockSession('manual');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleLockSession, isSessionActiveAndUnlocked]);

  const idleTimeoutMinutes =
    overview?.settings.idleTimeoutMinutes ?? authState?.idleTimeoutMinutes ?? 10;

  const {
    warningOpen: idleWarningOpen,
    secondsLeft: idleSecondsLeft,
    stayConnected: handleStayConnected,
  } = useIdleAutoLock({
    enabled: isSessionActiveAndUnlocked,
    idleTimeoutMinutes,
    onAutoLock: () => {
      void handleLockSession('idle');
    },
  });

  const refreshAllData = useCallback(async () => {
    if (!isSessionActiveAndUnlocked) return;
    setLoadingData(true);
    setDataError(null);
    try {
      const [ov, prj, al, au, prof] = await Promise.all([
        provider.getOverview(period),
        provider.getProjects(),
        provider.getAlerts(),
        provider.getAuditLogs(),
        provider.getProfile(),
      ]);
      setOverview(ov);
      setProjectsList(prj);
      setAlerts(al);
      setAuditLogs(au);
      setAdminProfile(prof);
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Erreur lors du chargement des données.');
    } finally {
      setLoadingData(false);
    }
  }, [isSessionActiveAndUnlocked, provider, period]);

  useEffect(() => {
    void refreshAllData();
  }, [refreshAllData]);

  // Synchro automatique configurable (strictement coupée pendant le verrouillage)
  const intervalMin = Math.max(1, overview?.settings.globalSyncIntervalMinutes ?? 5);
  useEffect(() => {
    if (!isSessionActiveAndUnlocked || offline) return;
    const timer = window.setInterval(() => {
      void provider.syncAll().then(() => refreshAllData());
    }, intervalMin * 60_000);
    return () => window.clearInterval(timer);
  }, [isSessionActiveAndUnlocked, offline, intervalMin, provider, refreshAllData]);

  async function handleSyncAll() {
    if (offline || syncingAll) return;
    setSyncingAll(true);
    try {
      await provider.syncAll();
      await refreshAllData();
    } finally {
      setSyncingAll(false);
    }
  }

  async function handleSyncProject(projectId: string) {
    if (offline || syncingIds.has(projectId)) return;
    setSyncingIds((prev) => new Set(prev).add(projectId));
    try {
      await provider.syncProject(projectId);
      await refreshAllData();
    } finally {
      setSyncingIds((prev) => {
        const next = new Set(prev);
        next.delete(projectId);
        return next;
      });
    }
  }

  async function handleCreateProject(input: ProjectInput) {
    await provider.createProject(input);
    await refreshAllData();
  }

  async function handleUpdateProject(id: string, input: ProjectUpdateInput) {
    await provider.updateProject(id, input);
    await refreshAllData();
  }

  async function handleDeleteProject(id: string) {
    await provider.deleteProject(id);
    if (selectedProjectId === id) {
      setSelectedProjectId(null);
    }
    await refreshAllData();
  }

  async function handleRotateToken(id: string, newToken: string) {
    await provider.rotateProjectToken(id, newToken);
    await refreshAllData();
  }

  async function handleSaveSettings(next: HubSettings) {
    await provider.updateSettings(next);
    await refreshAllData();
  }

  async function handleSaveProfile(next: AdminProfile) {
    const updated = await provider.updateProfile(next);
    setAdminProfile(updated);
    setAuthState((prev) =>
      prev
        ? {
            ...prev,
            adminUsername: updated.username?.trim() || prev.adminUsername,
            adminDisplayName: updated.fullName || prev.adminDisplayName,
            adminEmail: updated.email?.trim()
              ? updated.email.trim().toLowerCase()
              : prev.adminEmail,
            adminAvatarDataUrl: updated.avatarDataUrl ?? null,
          }
        : prev,
    );
    await refreshAllData();
  }

  async function handleChangePassword(input: { currentPassword?: string; newPassword: string }) {
    const updatedAuth = await provider.changePassword(input);
    setAuthState(updatedAuth);
    await refreshAllData();
  }

  async function handleUpdatePin(input: { currentPassword?: string; pin: string | null }) {
    const updatedAuth = await provider.updatePin(input);
    setAuthState(updatedAuth);
    await refreshAllData();
  }

  async function handleRegenerateRecoveryCodes(currentPassword?: string) {
    const res = await provider.regenerateRecoveryCodes(currentPassword);
    setAuthState((prev) =>
      prev ? { ...prev, recoveryCodesRemaining: res.remaining } : prev,
    );
    await refreshAllData();
    return res;
  }

  async function performFullLogout() {
    await httpProvider.logout().catch(() => undefined);
    resetAllStateInMemory();
    const nextAuth = await httpProvider.getAuthState().catch(() => null);
    setAuthState(
      nextAuth ?? {
        authenticated: false,
        locked: false,
        mode: 'demo',
        liveReady: false,
        requiresSetup: false,
        totpEnabled: false,
        demoLoginAllowed: true,
        googleAuthEnabled: false,
        adminEmail: null,
        adminUsername: null,
        adminDisplayName: null,
        adminAvatarDataUrl: null,
        companyName: null,
        idleTimeoutMinutes: 10,
        pinEnabled: false,
        expiresAt: null,
      },
    );
    setSessionAnnouncement('Déconnexion effectuée.');
  }

  async function handleConfirmLogout() {
    setLoggingOut(true);
    try {
      await performFullLogout();
    } finally {
      setLoggingOut(false);
    }
  }

  async function handleUnlockSession(input: {
    password?: string;
    totpCode?: string;
    resumeDemo?: boolean;
  }) {
    const unlockedAuth = await provider.unlockSession(input);
    setLockReason(null);
    setAuthState((prev) => ({
      ...unlockedAuth,
      adminUsername:
        providerMode === 'demo' && prev?.adminUsername
          ? prev.adminUsername
          : unlockedAuth.adminUsername,
      adminDisplayName:
        providerMode === 'demo' && prev?.adminDisplayName
          ? prev.adminDisplayName
          : unlockedAuth.adminDisplayName,
      pinEnabled: unlockedAuth.pinEnabled || Boolean(prev?.pinEnabled && providerMode === 'demo'),
      passwordSource:
        unlockedAuth.passwordSource === 'unconfigured' && prev?.passwordSource && providerMode === 'demo'
          ? prev.passwordSource
          : unlockedAuth.passwordSource,
    }));
    setProviderMode(unlockedAuth.mode);
    setSessionAnnouncement('Session déverrouillée.');
  }

  if (authLoading || !authState) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-600 dark:bg-slate-950 dark:text-slate-300">
        Initialisation du Hub de contrôle…
      </div>
    );
  }

  if (!authState.authenticated) {
    return (
      <LoginView
        authState={authState}
        dark={dark}
        offline={offline}
        onToggleDark={() => setDark((d) => !d)}
        onLogin={async (email, password, totp) => {
          const next = await httpProvider.login(email, password, totp);
          setAuthState(next);
          setProviderMode(next.mode);
          setLockReason(null);
        }}
        onSetup={async (email, password) => {
          const next = await httpProvider.setupAdmin(email, password);
          setAuthState(next);
          setProviderMode(next.mode);
          setLockReason(null);
        }}
        onResetPassword={async (input) => {
          const next = await httpProvider.resetPasswordWithRecoveryCode(input);
          setAuthState(next);
          setProviderMode(next.mode);
          setLockReason(null);
        }}
        onDemoLogin={async () => {
          const next = await httpProvider.demoLogin();
          setAuthState(next);
          setProviderMode('demo');
          setLockReason(null);
        }}
        getGoogleAuthUrl={() => httpProvider.getGoogleAuthUrl()}
        onGoogleAuthSuccess={async () => {
          const next = await httpProvider.getAuthState();
          if (next.authenticated) {
            setAuthState(next);
            setProviderMode(next.mode);
            setLockReason(null);
            return true;
          }
          return false;
        }}
      />
    );
  }

  if (authState.locked) {
    return (
      <LockScreenView
        authState={authState}
        dark={dark}
        offline={offline}
        lockReason={lockReason}
        onToggleDark={() => setDark((d) => !d)}
        onUnlock={handleUnlockSession}
        onSwitchUser={performFullLogout}
      />
    );
  }

  const selectedProjectEntry = selectedProjectId
    ? overview?.projects.find((p) => p.project.id === selectedProjectId) ?? null
    : null;

  const timezone = overview?.settings.timezone ?? 'America/Port-au-Prince';
  const platformName = overview?.settings.platform?.platformName?.trim() || 'Hub Super-Admin';
  const platformLogo = overview?.settings.platform?.logoDataUrl || null;

  const navItems: Array<{ id: NavSection; label: string; Icon: typeof LayoutDashboard; count?: number }> = [
    { id: 'dashboard', label: 'Tableau de bord', Icon: LayoutDashboard },
    { id: 'projects', label: 'Projets connectés', Icon: FolderGit2, count: projectsList.length },
    { id: 'alerts', label: 'Centre d’alertes', Icon: Bell, count: alerts.length },
    { id: 'profile', label: 'Mon profil', Icon: UserCircle },
    { id: 'audit', label: 'Journal d’audit', Icon: FileText },
    { id: 'settings', label: 'Paramètres', Icon: Settings },
  ];

  function navigateTo(nextSection: NavSection) {
    setSelectedProjectId(null);
    setSection(nextSection);
    setSidebarOpen(false);
    setProfileMenuOpen(false);
  }

  const sectionTitles: Record<NavSection, string> = {
    dashboard: 'Tableau de bord consolidé',
    projects: 'Gestion des projets connectés',
    alerts: 'Centre d’alertes',
    profile: 'Mon profil Super-Admin',
    audit: 'Journal d’audit',
    settings: 'Paramètres du Hub',
  };

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Bandeau permanent Mode Démonstration */}
      {providerMode === 'demo' && (
        <div
          role="status"
          className="flex shrink-0 flex-wrap items-center justify-center gap-3 border-b border-amber-300 bg-amber-100 px-4 py-1.5 text-xs font-semibold text-amber-950 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"
        >
          <span>MODE DÉMONSTRATION — données fictives (aucun serveur externe contacté)</span>
          {authState.liveReady && (
            <button
              type="button"
              onClick={() => setProviderMode('live')}
              className="underline hover:no-underline"
            >
              Basculer en mode réel
            </button>
          )}
        </div>
      )}

      <OfflineBanner offline={offline} />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Overlay mobile */}
        {sidebarOpen && (
          <div
            className="fixed inset-0 z-30 bg-slate-950/50 lg:hidden"
            onClick={() => setSidebarOpen(false)}
            aria-hidden="true"
          />
        )}

        {/* Barre latérale à défilement indépendant */}
        <aside
          aria-label="Navigation principale"
          className={`fixed inset-y-0 left-0 z-50 flex w-68 flex-col border-r border-slate-200 bg-white pb-16 transition-transform duration-150 lg:static lg:h-full lg:w-64 lg:shrink-0 lg:translate-x-0 lg:overflow-hidden lg:pb-0 dark:border-slate-800 dark:bg-slate-900 ${
            sidebarOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          <div className="flex h-16 shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-4 dark:border-slate-800">
            <div className="flex min-w-0 items-center gap-2.5">
              {platformLogo ? (
                <img
                  src={platformLogo}
                  alt={`Logo ${platformName}`}
                  className="h-7 w-7 shrink-0 rounded object-contain"
                />
              ) : (
                <ShieldCheck className="h-5 w-5 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              )}
              <span className="line-clamp-2 text-[13px] font-bold leading-tight tracking-tight text-slate-900 dark:text-slate-50">
                {platformName}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              aria-label="Fermer le menu"
              className="rounded p-1 text-slate-500 hover:bg-slate-100 lg:hidden dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto p-3">
            {navItems.map(({ id, label, Icon, count }) => {
              const active = !selectedProjectEntry && section === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => navigateTo(id)}
                  className={`flex h-10 w-full items-center justify-between rounded-md px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-slate-900 text-white dark:bg-blue-600'
                      : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{label}</span>
                  </span>
                  {typeof count === 'number' && (
                    <span
                      className={`font-mono text-[11px] tabular-nums ${
                        active ? 'text-slate-200' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="shrink-0 border-t border-slate-200 p-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => navigateTo('profile')}
              className="flex w-full items-center gap-2.5 rounded-md p-1.5 text-left hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-100 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                {adminProfile?.avatarDataUrl ? (
                  <img
                    src={adminProfile.avatarDataUrl}
                    alt={adminProfile.fullName}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  (adminProfile?.fullName || 'SA').slice(0, 2).toUpperCase()
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {adminProfile?.fullName || 'Super-Administrateur'}
                </div>
                <div className="truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  {adminProfile?.email || authState.adminEmail}
                </div>
              </div>
            </button>
            <div className="mt-2 flex items-center gap-1.5 px-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              <Activity className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{providerMode === 'demo' ? 'Provider : Démo' : 'Provider : Collecteur HTTP'}</span>
            </div>
            <button
              type="button"
              onClick={() => setLogoutModalOpen(true)}
              className="mt-3 inline-flex h-9 w-full items-center justify-center gap-2 rounded-md border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Déconnexion</span>
            </button>
          </div>
        </aside>

        {/* Zone principale à défilement indépendant */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 sm:h-16 sm:px-6 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              {platformLogo && (
                <img
                  src={platformLogo}
                  alt={`Logo ${platformName}`}
                  className="h-6 w-6 shrink-0 rounded object-contain lg:hidden"
                />
              )}
              <h1 className="truncate text-sm font-semibold text-slate-900 sm:text-base dark:text-slate-50">
                {selectedProjectEntry
                  ? `Projets / ${selectedProjectEntry.project.name}`
                  : sectionTitles[section]}
              </h1>
            </div>

            <div className="shrink-0">
              <HeaderClock timezone={timezone} />
            </div>

            <div className="flex shrink-0 items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => void handleLockSession('manual')}
                aria-label="Verrouiller la session (Ctrl+L)"
                title="Verrouiller (Ctrl+L)"
                className="inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="hidden xl:inline">Verrouiller</span>
              </button>

              <ThemeToggle dark={dark} onToggle={() => setDark((d) => !d)} />

              <div ref={profileMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setProfileMenuOpen((open) => !open)}
                  aria-expanded={profileMenuOpen}
                  aria-haspopup="menu"
                  aria-label="Menu profil utilisateur"
                  className="flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-2 py-1 text-left transition-colors hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950 dark:hover:bg-slate-800"
                >
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full border border-slate-200 bg-slate-100 text-[11px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                    {adminProfile?.avatarDataUrl ? (
                      <img
                        src={adminProfile.avatarDataUrl}
                        alt={adminProfile.fullName}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      (adminProfile?.fullName || 'SA').slice(0, 2).toUpperCase()
                    )}
                  </div>
                  <div className="hidden min-w-0 max-w-[160px] sm:block">
                    <div className="truncate text-xs font-semibold leading-tight text-slate-900 dark:text-slate-100">
                      {adminProfile?.fullName || 'Super-Administrateur'}
                    </div>
                    <div className="truncate text-[10px] leading-tight text-slate-500 dark:text-slate-400">
                      {adminProfile?.jobTitle || 'Super-admin'}
                    </div>
                  </div>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                </button>

                {profileMenuOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 z-50 mt-2 w-60 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="border-b border-slate-100 px-3 py-2 dark:border-slate-800">
                      <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {adminProfile?.fullName || 'Super-Administrateur'}
                      </div>
                      <div className="truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {adminProfile?.email || authState.adminEmail}
                      </div>
                    </div>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => navigateTo('profile')}
                      className="mt-1 flex w-full items-center gap-2 rounded-md px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <UserCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Mon profil</span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => navigateTo('settings')}
                      className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <Settings className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Paramètres & Plateforme</span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => void handleLockSession('manual')}
                      className="flex w-full items-center justify-between gap-2 rounded-md px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <span className="flex items-center gap-2">
                        <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>Verrouiller</span>
                      </span>
                      <kbd className="font-mono text-[10px] text-slate-400">Ctrl+L</kbd>
                    </button>

                    <div className="my-1 border-t border-slate-100 dark:border-slate-800" />

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        setLogoutModalOpen(true);
                      }}
                      className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-xs font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/50"
                    >
                      <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Déconnexion</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </header>

          <div ref={mainScrollRef} className="min-h-0 flex-1 overflow-y-auto">
            <main className="mx-auto w-full max-w-[1440px] p-4 pb-24 sm:p-6 lg:pb-6">
            {selectedProjectEntry ? (
              <ProjectDetailView
                project={selectedProjectEntry.project}
                latestSnapshot={selectedProjectEntry.latestSnapshot}
                isStale={selectedProjectEntry.isStale}
                timezone={timezone}
                offline={offline}
                syncing={syncingIds.has(selectedProjectEntry.project.id)}
                loadSnapshots={(id, p) => provider.getProjectSnapshots(id, p)}
                loadSyncLogs={(id) => provider.getProjectSyncLogs(id)}
                onBack={() => setSelectedProjectId(null)}
                onSync={handleSyncProject}
                onUpdateProject={handleUpdateProject}
                onTestConnection={(id, draft) => provider.testProjectConnection(id, draft)}
              />
            ) : section === 'dashboard' ? (
              <DashboardView
                overview={overview}
                loading={loadingData}
                error={dataError}
                period={period}
                offline={offline}
                syncingAll={syncingAll}
                syncingIds={syncingIds}
                nextAutoSyncLabel={`Synchro auto toutes les ${intervalMin} min`}
                onChangePeriod={setPeriod}
                onRetry={() => void refreshAllData()}
                onSyncAll={() => void handleSyncAll()}
                onSyncProject={(id) => void handleSyncProject(id)}
                onOpenProject={(id) => setSelectedProjectId(id)}
                onAddProject={() => navigateTo('projects')}
                onSwitchToDemo={
                  providerMode === 'live' ? () => setProviderMode('demo') : undefined
                }
                onOpenAlerts={() => navigateTo('alerts')}
              />
            ) : section === 'projects' ? (
              <ProjectsAdminView
                projects={projectsList}
                timezone={timezone}
                offline={offline}
                onCreate={handleCreateProject}
                onUpdate={handleUpdateProject}
                onDelete={handleDeleteProject}
                onRotateToken={handleRotateToken}
                onTestConnection={(id, draft) => provider.testProjectConnection(id, draft)}
                onOpenDetail={(id) => setSelectedProjectId(id)}
              />
            ) : section === 'alerts' ? (
              <AlertsView
                alerts={alerts}
                thresholds={
                  overview?.settings.thresholds ?? {
                    offlineMinutes: 10,
                    highLatencyMs: 1200,
                    pendingPaymentsMax: 5,
                    minMfaAdoptionPct: 25,
                    trialsExpiringWarnCount: 3,
                  }
                }
                timezone={timezone}
                onOpenProject={(id) => setSelectedProjectId(id)}
                onOpenSettings={() => navigateTo('settings')}
              />
            ) : section === 'profile' ? (
              adminProfile ? (
                <ProfileView
                  profile={adminProfile}
                  authState={authState}
                  mode={providerMode}
                  timezone={timezone}
                  offline={offline}
                  onSaveProfile={handleSaveProfile}
                  onChangePassword={handleChangePassword}
                  onUpdatePin={handleUpdatePin}
                  onRegenerateRecoveryCodes={handleRegenerateRecoveryCodes}
                />
              ) : (
                <div className="rounded-lg border border-slate-200 bg-white p-6 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                  {dataError || (offline ? 'Vous êtes hors ligne. Impossible de charger le profil Super-Admin.' : 'Chargement du profil Super-Admin…')}
                </div>
              )
            ) : section === 'audit' ? (
              <AuditLogView logs={auditLogs} timezone={timezone} />
            ) : overview ? (
              <SettingsView
                settings={overview.settings}
                authState={authState}
                currentMode={providerMode}
                liveReady={authState.liveReady}
                offline={offline}
                onSaveSettings={handleSaveSettings}
                onSwitchProviderMode={(m) => setProviderMode(m)}
                onChangePassword={handleChangePassword}
                onUpdatePin={handleUpdatePin}
                onRegenerateRecoveryCodes={handleRegenerateRecoveryCodes}
              />
            ) : (
              <div className="rounded-lg border border-slate-200 bg-white p-6 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                {dataError || (offline ? 'Vous êtes hors ligne. Impossible de charger les paramètres.' : 'Chargement des paramètres du Hub…')}
              </div>
            )}
            </main>
          </div>
        </div>
      </div>

      {/* Barre de navigation mobile fixe en bas + bouton burger en bas */}
      <nav
        aria-label="Navigation mobile"
        className="fixed right-0 bottom-0 left-0 z-40 grid h-16 grid-cols-5 items-center border-t border-slate-200 bg-white/95 backdrop-blur-md lg:hidden dark:border-slate-800 dark:bg-slate-900/95"
      >
        {(
          [
            { id: 'dashboard', label: 'Tableau', Icon: LayoutDashboard },
            { id: 'projects', label: 'Projets', Icon: FolderGit2 },
            { id: 'alerts', label: 'Alertes', Icon: Bell },
            { id: 'profile', label: 'Profil', Icon: UserCircle },
          ] as const
        ).map(({ id, label, Icon }) => {
          const active = !selectedProjectEntry && section === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => navigateTo(id)}
              className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
                active
                  ? 'text-blue-600 dark:text-blue-400'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              <Icon className="h-5 w-5" aria-hidden="true" />
              <span>{label}</span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => setSidebarOpen((open) => !open)}
          aria-expanded={sidebarOpen}
          aria-label="Ouvrir le panneau latéral"
          className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
            sidebarOpen
              ? 'text-blue-600 dark:text-blue-400'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
          }`}
        >
          {sidebarOpen ? (
            <X className="h-5 w-5" aria-hidden="true" />
          ) : (
            <Menu className="h-5 w-5" aria-hidden="true" />
          )}
          <span>Menu</span>
        </button>
      </nav>

      <div className="sr-only" aria-live="polite">
        {sessionAnnouncement}
      </div>

      <IdleWarningModal
        open={idleWarningOpen}
        secondsLeft={idleSecondsLeft}
        onStayConnected={handleStayConnected}
        onLockNow={() => void handleLockSession('idle')}
      />

      <LogoutConfirmModal
        open={logoutModalOpen}
        adminEmail={adminProfile?.email || authState.adminEmail}
        adminUsername={adminProfile?.username || authState.adminUsername}
        adminName={adminProfile?.fullName}
        mode={providerMode}
        expiresAt={authState.expiresAt}
        timezone={timezone}
        loading={loggingOut}
        onConfirm={() => void handleConfirmLogout()}
        onCancel={() => setLogoutModalOpen(false)}
      />
    </div>
  );
}
