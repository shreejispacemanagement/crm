import { type User, onAuthStateChanged } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore/lite';
import {
  BarChart3,
  Bell,
  Building2,
  Calendar,
  Database,
  FileSpreadsheet,
  History,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Plus,
  Settings,
  Sun,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AuditLogsView,
  DeletedLeadsView,
  MastersView,
  ProfileSettingsView,
  UsersView,
} from './components/AdminViews.tsx';
import { AuthScreen } from './components/AuthScreen.tsx';
import { BrandMark } from './components/BrandMark.tsx';
import { CalendarView } from './components/CalendarView.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { ImportView } from './components/ImportView.tsx';
import { LeadDetailView } from './components/LeadDetailView.tsx';
import { LeadFormModal } from './components/LeadFormModal.tsx';
import { LeadsView } from './components/LeadsView.tsx';
import { OnlineOnlyBanner, PWAInstallButton } from './components/PWAInstallButton.tsx';
import { ProjectDetailView } from './components/ProjectDetailView.tsx';
import { ProjectsView } from './components/ProjectsView.tsx';
import { PropertiesView } from './components/PropertiesView.tsx';
import { PropertyDetailView } from './components/PropertyDetailView.tsx';
import { ReportsView } from './components/ReportsView.tsx';
import { apiFetch, formatDateTime, setCurrentCrmUser, setOnUnauthorized } from './lib/api.ts';
import { mapUserDoc, resolveFirebaseSession, signOutFirebase } from './lib/crmAuth.ts';
import { auth, db, withFirestoreRetry } from './lib/firebase.ts';
import type {
  CompanySettings,
  MasterItem,
  NotificationItem,
  ProjectRecord,
  ThemeMode,
  UserProfile,
} from './types.ts';

type NavSection =
  | 'dashboard'
  | 'leads'
  | 'projects'
  | 'properties'
  | 'calendar'
  | 'reports'
  | 'import'
  | 'masters'
  | 'users'
  | 'deleted'
  | 'audit'
  | 'profile';

const INACTIVITY_TIMEOUT_MS = 30 * 60 * 1000;

const APP_VERSION = '1.2.0-20261207';

export default function App() {
  const [bootLoading, setBootLoading] = useState(true);
  const [bootstrapFirebaseUser, setBootstrapFirebaseUser] = useState<User | null>(null);
  const [settings, setSettings] = useState<CompanySettings>({
    company_name: 'Shreeji Space Management CRM',
    short_name: 'Shreeji Space',
    company_logo: './assets/aistudio/image_b871e6e7.png',
    default_table_columns: [],
  });

  const [user, setUser] = useState<UserProfile | null>(null);
  const [theme, setTheme] = useState<ThemeMode>('light');
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  // App Data
  const [masters, setMasters] = useState<MasterItem[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  // Navigation & UI State
  const [activeNav, setActiveNav] = useState<NavSection>('dashboard');
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [selectedPropertyId, setSelectedPropertyId] = useState<string | null>(null);
  const [preselectedProjectForProperty, setPreselectedProjectForProperty] = useState<ProjectRecord | null>(null);
  const [leadReturnNav, setLeadReturnNav] = useState<NavSection>('leads');
  const [initialReportKey, setInitialReportKey] = useState<string | undefined>(undefined);
  const [showCreateLead, setShowCreateLead] = useState(false);
  const [showNotifPanel, setShowNotifPanel] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);

  // Check and purge stale localStorage on version bump
  useEffect(() => {
    try {
      const storedVersion = window.localStorage.getItem('ssm_app_version');
      if (storedVersion !== APP_VERSION) {
        // Clear stale local settings or preferences that might conflict with schema updates
        const keysToKeep = ['firebase:authUser:'];
        const savedKeys: Record<string, string> = {};
        for (let i = 0; i < window.localStorage.length; i++) {
          const key = window.localStorage.key(i);
          if (key && keysToKeep.some((prefix) => key.startsWith(prefix))) {
            savedKeys[key] = window.localStorage.getItem(key) || '';
          }
        }
        window.localStorage.clear();
        for (const [k, v] of Object.entries(savedKeys)) {
          window.localStorage.setItem(k, v);
        }
        window.localStorage.setItem('ssm_app_version', APP_VERSION);
      }
    } catch {
      // ignore
    }
  }, []);

  const inactivityTimerRef = useRef<number | null>(null);
  const activeUserRef = useRef<UserProfile | null>(null);
  activeUserRef.current = user;

  // Sync dark mode class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  const handleLogout = useCallback(async (notice?: string) => {
    const current = activeUserRef.current;
    try {
      await signOutFirebase(current);
    } catch {
      // ignore if already signed out
    }
    setCurrentCrmUser(null);
    setUser(null);
    setBootstrapFirebaseUser(null);
    setSelectedLeadId(null);
    setSelectedProjectId(null);
    setSelectedPropertyId(null);
    setActiveNav('dashboard');
    if (notice) setSessionNotice(notice);
  }, []);

  useEffect(() => {
    setOnUnauthorized((reason) => {
      setCurrentCrmUser(null);
      setUser(null);
      setBootstrapFirebaseUser(null);
      setSelectedLeadId(null);
      setSelectedProjectId(null);
      setSelectedPropertyId(null);
      setSessionNotice(reason || 'Session expired due to inactivity. Please log in again.');
    });
  }, []);

  // 30-Minute Inactivity Timeout (PRD Section 20)
  useEffect(() => {
    if (!user) return;
    const resetTimer = () => {
      if (inactivityTimerRef.current) window.clearTimeout(inactivityTimerRef.current);
      inactivityTimerRef.current = window.setTimeout(() => {
        handleLogout('Session expired after 30 minutes of inactivity. Please sign in again.');
      }, INACTIVITY_TIMEOUT_MS);
    };
    const events = ['mousedown', 'mousemove', 'keydown', 'scroll', 'touchstart'];
    events.forEach((ev) => window.addEventListener(ev, resetTimer, { passive: true }));
    resetTimer();
    return () => {
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
      if (inactivityTimerRef.current) window.clearTimeout(inactivityTimerRef.current);
    };
  }, [user, handleLogout]);

  // Firebase Auth Session Listener
  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (!active) return;
      if (!fbUser) {
        setCurrentCrmUser(null);
        setUser(null);
        setBootstrapFirebaseUser(null);
        setBootLoading(false);
        return;
      }

      try {
        const res = await resolveFirebaseSession(fbUser);
        if (!active) return;
        if (res.state === 'needs_bootstrap') {
          setCurrentCrmUser(null);
          setUser(null);
          setSettings(res.settings);
          setBootstrapFirebaseUser(res.firebaseUser);
          setSessionNotice(null);
        } else {
          setBootstrapFirebaseUser(null);
          setSettings(res.settings);
          setCurrentCrmUser(res.user);
          setUser(res.user);
          setTheme(res.user.theme_preference || 'light');
          setSessionNotice(null);
        }
      } catch (err) {
        if (!active) return;
        setCurrentCrmUser(null);
        setUser(null);
        setBootstrapFirebaseUser(null);
        setSessionNotice((err as Error).message || 'Unable to sign in.');
      } finally {
        if (active) setBootLoading(false);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  // User Document Sync for Deactivation / Profile Updates
  const userUid = user?.uid || user?.id || null;
  useEffect(() => {
    if (!userUid) return;
    let active = true;
    let lastSyncAt = Date.now();

    const syncUserProfile = async () => {
      if (!active || !auth.currentUser) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastSyncAt < 30000) return;
      lastSyncAt = now;
      try {
        const snap = await withFirestoreRetry(() => getDoc(doc(db, 'users', userUid)), 2);
        if (!active || !auth.currentUser) return;
        if (!snap.exists()) {
          handleLogout('Your account has been removed by Super Admin.');
          return;
        }
        const updated = mapUserDoc(snap.id, snap.data() as Record<string, unknown>);
        if (updated.status !== 'active') {
          handleLogout('Your account has been deactivated by Super Admin.');
          return;
        }
        setCurrentCrmUser(updated);
        setUser(updated);
        setTheme(updated.theme_preference || 'light');
      } catch {
        // ignore transient sync error
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void syncUserProfile();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    const interval = window.setInterval(() => {
      void syncUserProfile();
    }, 120000);

    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(interval);
    };
  }, [userUid, handleLogout]);

  const loadWorkspaceMeta = useCallback(async () => {
    if (!activeUserRef.current) return;
    try {
      const [mRes, uRes, nRes, meRes] = await Promise.all([
        apiFetch<{ masters: MasterItem[] }>('/api/masters'),
        apiFetch<{ users: UserProfile[] }>('/api/users'),
        apiFetch<{ notifications: NotificationItem[]; unreadCount: number }>('/api/notifications'),
        apiFetch<{ user: UserProfile; settings: CompanySettings }>('/api/auth/me'),
      ]);
      setMasters(mRes.masters);
      setUsers(uRes.users);
      setNotifications(nRes.notifications);
      setUnreadCount(nRes.unreadCount);
      setSettings(meRes.settings);
      setWorkspaceError(null);
    } catch (err) {
      setWorkspaceError((err as Error).message || 'Unable to sync workspace data.');
    }
  }, []);

  useEffect(() => {
    if (userUid) {
      loadWorkspaceMeta();
      const interval = window.setInterval(() => {
        if (!activeUserRef.current) return;
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
        apiFetch<{ notifications: NotificationItem[]; unreadCount: number }>('/api/notifications')
          .then((n) => {
            setNotifications(n.notifications);
            setUnreadCount(n.unreadCount);
          })
          .catch(() => {});
      }, 60000);
      return () => window.clearInterval(interval);
    }
  }, [userUid, loadWorkspaceMeta]);

  const handleToggleTheme = async () => {
    const next: ThemeMode = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    if (user) {
      try {
        const res = await apiFetch<{ user: UserProfile }>('/api/profile', {
          method: 'PATCH',
          body: JSON.stringify({ theme_preference: next }),
        });
        setCurrentCrmUser(res.user);
        setUser(res.user);
      } catch {
        // ignore
      }
    }
  };

  const openLead = (leadId: string, fromNav?: NavSection) => {
    if (!selectedLeadId) {
      setLeadReturnNav(fromNav ?? activeNav);
    } else if (fromNav) {
      setLeadReturnNav(fromNav);
    }
    setSelectedLeadId(leadId);
    setSelectedProjectId(null);
    setSelectedPropertyId(null);
    setActiveNav('leads');
    setShowNotifPanel(false);
    setMobileMenuOpen(false);
  };

  const openProject = (projectId: string) => {
    setSelectedLeadId(null);
    setSelectedPropertyId(null);
    setSelectedProjectId(projectId);
    setActiveNav('projects');
    setMobileMenuOpen(false);
  };

  const openProperty = (propertyId: string) => {
    setSelectedLeadId(null);
    setSelectedProjectId(null);
    setSelectedPropertyId(propertyId);
    setActiveNav('properties');
    setMobileMenuOpen(false);
  };

  const openAddPropertyForProject = (project: ProjectRecord) => {
    setSelectedLeadId(null);
    setSelectedProjectId(null);
    setSelectedPropertyId(null);
    setPreselectedProjectForProperty(project);
    setActiveNav('properties');
    setMobileMenuOpen(false);
  };

  const markNotifRead = async (n: NotificationItem) => {
    try {
      if (n.is_read === 0) {
        await apiFetch(`/api/notifications/${n.id}/read`, { method: 'POST' });
        setNotifications((prev) => prev.map((x) => (x.id === n.id ? { ...x, is_read: 1 } : x)));
        setUnreadCount((c) => Math.max(0, c - 1));
      }
      if (n.lead_id) {
        openLead(n.lead_id);
      }
    } catch (err) {
      setWorkspaceError((err as Error).message || 'Unable to update notification.');
    }
  };

  const markAllRead = async () => {
    try {
      await apiFetch('/api/notifications/read-all', { method: 'POST' });
      setNotifications((prev) => prev.map((x) => ({ ...x, is_read: 1 })));
      setUnreadCount(0);
    } catch (err) {
      setWorkspaceError((err as Error).message || 'Unable to mark notifications as read.');
    }
  };

  if (bootLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] dark:bg-[#0C141E]">
        <div className="text-xs font-medium text-[#737373]">Loading Shreeji Space Management CRM...</div>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <AuthScreen
          bootstrapUser={bootstrapFirebaseUser}
          settings={settings}
          theme={theme}
          onToggleTheme={handleToggleTheme}
          sessionNotice={sessionNotice}
          onClearSessionNotice={() => setSessionNotice(null)}
          onBootstrapComplete={async () => {
            if (!auth.currentUser) return;
            const res = await resolveFirebaseSession(auth.currentUser, true);
            if (res.state === 'ready') {
              setBootstrapFirebaseUser(null);
              setSettings(res.settings);
              setCurrentCrmUser(res.user);
              setUser(res.user);
              setTheme(res.user.theme_preference || 'light');
              setSessionNotice(null);
            }
          }}
        />
        <OnlineOnlyBanner />
      </>
    );
  }

  const isAdmin = user.role === 'super_admin';

  type NavItem = {
    key: NavSection;
    label: string;
    icon: React.ReactNode;
    group: 'Workspace' | 'Inventory' | 'Administration';
    adminOnly?: boolean;
  };

  const navItems: NavItem[] = [
    { key: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="h-4 w-4" />, group: 'Workspace' },
    { key: 'leads', label: 'Leads', icon: <Users className="h-4 w-4" />, group: 'Workspace' },
    { key: 'calendar', label: 'Calendar', icon: <Calendar className="h-4 w-4" />, group: 'Workspace' },
    { key: 'reports', label: 'Reports', icon: <BarChart3 className="h-4 w-4" />, group: 'Workspace' },
    { key: 'projects', label: 'Project Master', icon: <Building2 className="h-4 w-4" />, group: 'Inventory' },
    { key: 'properties', label: 'Property Master', icon: <Home className="h-4 w-4" />, group: 'Inventory' },
    { key: 'import', label: 'Excel Import', icon: <FileSpreadsheet className="h-4 w-4" />, group: 'Administration', adminOnly: true },
    { key: 'masters', label: 'Masters', icon: <Database className="h-4 w-4" />, group: 'Administration', adminOnly: true },
    { key: 'users', label: 'Team & Roles', icon: <Users className="h-4 w-4" />, group: 'Administration', adminOnly: true },
    { key: 'deleted', label: 'Deleted Leads', icon: <Trash2 className="h-4 w-4" />, group: 'Administration', adminOnly: true },
    { key: 'audit', label: 'Audit & Logs', icon: <History className="h-4 w-4" />, group: 'Administration' },
    { key: 'profile', label: 'Profile & Settings', icon: <Settings className="h-4 w-4" />, group: 'Administration' },
  ];

  const visibleNav = navItems.filter((item) => !item.adminOnly || isAdmin);
  const navGroups: Array<'Workspace' | 'Inventory' | 'Administration'> = ['Workspace', 'Inventory', 'Administration'];

  const navigateTo = (section: NavSection) => {
    setActiveNav(section);
    setSelectedLeadId(null);
    setSelectedProjectId(null);
    setSelectedPropertyId(null);
    setMobileMenuOpen(false);
    if (section !== 'reports') setInitialReportKey(undefined);
  };

  const currentTitle = selectedLeadId
    ? 'Lead Details'
    : selectedProjectId
    ? 'Project Details'
    : selectedPropertyId
    ? 'Property Details'
    : visibleNav.find((n) => n.key === activeNav)?.label || 'Dashboard';

  return (
    <div className="min-h-screen flex bg-[#F8FAFC] text-[#16273A] dark:bg-[#0C141E] dark:text-[#F1F5F9]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-[#E2E8F0] bg-white dark:border-[#1E3349] dark:bg-[#121E2C]">
        <div className="flex h-16 items-center px-5 border-b border-[#E2E8F0] dark:border-[#1E3349]">
          <BrandMark settings={settings} />
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-4">
          {navGroups.map((group) => {
            const items = visibleNav.filter((item) => item.group === group);
            if (items.length === 0) return null;
            return (
              <div key={group} className="space-y-1">
                <div className="px-3 pb-0.5 text-[10px] font-bold uppercase tracking-wider text-[#737373]">
                  {group}
                </div>
                {items.map((item) => {
                  const active = activeNav === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => navigateTo(item.key)}
                      className={`w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
                        active
                          ? 'bg-[#16273A] text-white dark:bg-[#C99B56] dark:text-[#16273A]'
                          : 'text-[#404040] hover:bg-[#FBF6EE]/70 dark:text-[#D4D4D4] dark:hover:bg-[#1A2C40]'
                      }`}
                    >
                      <span className={active ? 'text-[#C99B56] dark:text-[#16273A]' : 'text-[#737373]'}>
                        {item.icon}
                      </span>
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>

        <div className="border-t border-[#E2E8F0] p-4 dark:border-[#1E3349]">
          <div className="flex items-center gap-2.5">
            {user.profile_photo ? (
              <img
                src={user.profile_photo}
                alt={user.full_name}
                referrerPolicy="no-referrer"
                className="h-8 w-8 rounded-full object-cover border border-[#E2E8F0]"
              />
            ) : (
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#FBF6EE] text-xs font-bold text-[#16273A]">
                {user.full_name.slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-[#16273A] dark:text-white truncate">{user.full_name}</div>
              <div className="text-[11px] text-[#737373] truncate">
                {isAdmin ? 'Super Admin' : 'Sales Executive'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleLogout()}
              title="Sign Out"
              className="rounded-lg p-1.5 text-[#737373] hover:bg-[#FBF6EE] hover:text-[#16273A] dark:hover:bg-[#1A2C40] dark:hover:text-white"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Slide-Over Sidebar */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/50" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative z-10 w-64 max-w-[80vw] bg-white dark:bg-[#121E2C] flex flex-col h-full border-r border-[#E2E8F0] dark:border-[#1E3349]">
            <div className="flex h-16 items-center justify-between px-4 border-b border-[#E2E8F0] dark:border-[#1E3349]">
              <BrandMark settings={settings} />
              <button type="button" onClick={() => setMobileMenuOpen(false)} className="p-1 text-[#737373]">
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-4">
              {navGroups.map((group) => {
                const items = visibleNav.filter((item) => item.group === group);
                if (items.length === 0) return null;
                return (
                  <div key={group} className="space-y-1">
                    <div className="px-3 pb-0.5 text-[10px] font-bold uppercase tracking-wider text-[#737373]">
                      {group}
                    </div>
                    {items.map((item) => (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => navigateTo(item.key)}
                        className={`w-full flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-xs font-medium ${
                          activeNav === item.key
                            ? 'bg-[#16273A] text-white dark:bg-[#C99B56] dark:text-[#16273A]'
                            : 'text-[#404040] dark:text-[#D4D4D4]'
                        }`}
                      >
                        {item.icon}
                        <span>{item.label}</span>
                      </button>
                    ))}
                  </div>
                );
              })}
            </nav>
            <div className="p-4 border-t border-[#E2E8F0] dark:border-[#1E3349]">
              <button
                type="button"
                onClick={() => handleLogout()}
                className="w-full flex items-center justify-center gap-2 rounded-lg border border-[#E2E8F0] py-2 text-xs font-medium dark:border-[#1E3349]"
              >
                <LogOut className="h-3.5 w-3.5" /> Sign Out ({user.full_name})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-[#E2E8F0] bg-white/95 backdrop-blur px-4 sm:px-6 dark:border-[#1E3349] dark:bg-[#121E2C]/95">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden rounded-lg border border-[#E2E8F0] p-1.5 text-[#16273A] dark:border-[#1E3349] dark:text-white"
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="text-xs text-[#737373] dark:text-[#A3A3A3] truncate">
              <span>{settings.short_name || 'SSM CRM'}</span>
              <span className="mx-1.5">/</span>
              <span className="font-semibold text-[#16273A] dark:text-white">{currentTitle}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <PWAInstallButton />

            {/* Notification Bell (PRD 13) */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowNotifPanel(!showNotifPanel)}
                className="relative inline-flex items-center justify-center rounded-lg border border-[#E2E8F0] p-2 text-[#16273A] hover:bg-[#FBF6EE] dark:border-[#1E3349] dark:text-white dark:hover:bg-[#1A2C40]"
                aria-label="Notifications"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#C99B56] px-1 text-[10px] font-bold font-mono-tabular text-[#16273A]">
                    {unreadCount}
                  </span>
                )}
              </button>

              {showNotifPanel && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-xl border border-[#E2E8F0] bg-white shadow-xl z-40 dark:border-[#1E3349] dark:bg-[#121E2C]">
                  <div className="flex items-center justify-between px-4 py-3 border-b border-[#E2E8F0] dark:border-[#1E3349]">
                    <span className="text-xs font-semibold text-[#16273A] dark:text-white">
                      In-App Notifications ({unreadCount} unread)
                    </span>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={markAllRead}
                        className="text-[11px] font-semibold text-[#C99B56] hover:underline"
                      >
                        Mark all read
                      </button>
                    )}
                  </div>
                  <div className="max-h-96 overflow-y-auto divide-y divide-[#E2E8F0]/60 dark:divide-[#1E3349]">
                    {notifications.length === 0 ? (
                      <div className="p-6 text-center text-xs text-[#737373]">No notifications yet.</div>
                    ) : (
                      notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => markNotifRead(n)}
                          className={`w-full text-left px-4 py-3 hover:bg-[#FBF6EE]/40 dark:hover:bg-[#1A2C40] ${
                            n.is_read === 0 ? 'bg-[#FBF6EE]/30 dark:bg-[#2A2318]/50' : ''
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="font-semibold text-[#C99B56]">{n.notif_type}</span>
                            <span className="font-mono-tabular text-[#737373]">{formatDateTime(n.created_at)}</span>
                          </div>
                          <div className="mt-0.5 text-xs font-medium text-[#16273A] dark:text-white">{n.title}</div>
                          <div className="mt-0.5 text-[11px] text-[#525252] dark:text-[#A3A3A3]">{n.message}</div>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleToggleTheme}
              className="inline-flex items-center justify-center rounded-lg border border-[#E2E8F0] p-2 text-[#16273A] hover:bg-[#FBF6EE] dark:border-[#1E3349] dark:text-white dark:hover:bg-[#1A2C40]"
              aria-label="Toggle Light/Dark mode"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4 text-[#C99B56]" /> : <Moon className="h-4 w-4" />}
            </button>

            <button
              type="button"
              onClick={() => setShowCreateLead(true)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                activeNav === 'projects' || activeNav === 'properties'
                  ? 'border border-[#E2E8F0] text-[#16273A] hover:bg-[#FBF6EE] dark:border-[#1E3349] dark:text-white dark:hover:bg-[#1A2C40]'
                  : 'bg-[#16273A] text-white hover:bg-[#20364F] dark:bg-[#C99B56] dark:text-[#16273A]'
              }`}
            >
              <Plus className="h-3.5 w-3.5" /> New Lead
            </button>
          </div>
        </header>

        {/* Active View Viewport */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {workspaceError && (
            <div className="mb-4 rounded-lg border border-red-500/30 bg-red-50 px-3.5 py-2 text-xs text-red-700 dark:bg-red-950/30 dark:text-red-300 flex items-center justify-between gap-3">
              <span>{workspaceError}</span>
              <button
                type="button"
                onClick={() => setWorkspaceError(null)}
                className="font-semibold underline shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}
          {activeNav === 'dashboard' && (
            <DashboardView
              user={user}
              users={users}
              onOpenLead={openLead}
              onCreateLead={() => setShowCreateLead(true)}
              onOpenInactiveReport={() => {
                setInitialReportKey('inactive-leads');
                setActiveNav('reports');
              }}
            />
          )}

          {activeNav === 'leads' && !selectedLeadId && (
            <LeadsView
              user={user}
              users={users}
              masters={masters}
              settings={settings}
              onUserUpdated={(updated) => {
                setCurrentCrmUser(updated);
                setUser(updated);
              }}
              onSettingsUpdated={setSettings}
              onOpenLead={openLead}
              onOpenProperty={openProperty}
              onOpenProject={openProject}
              onCreateLead={() => setShowCreateLead(true)}
              onWorkspaceRefresh={() => {
                loadWorkspaceMeta();
              }}
              refreshSignal={refreshSignal}
            />
          )}

          {activeNav === 'leads' && selectedLeadId && (
            <LeadDetailView
              leadId={selectedLeadId}
              user={user}
              users={users}
              masters={masters}
              backLabel={
                leadReturnNav === 'dashboard'
                  ? 'Back to Dashboard'
                  : leadReturnNav === 'calendar'
                  ? 'Back to Calendar'
                  : leadReturnNav === 'audit'
                  ? 'Back to Audit & Logs'
                  : leadReturnNav === 'deleted'
                  ? 'Back to Deleted Leads'
                  : 'Back to Leads'
              }
              onBack={() => {
                setSelectedLeadId(null);
                setActiveNav(leadReturnNav);
              }}
              onOpenLead={openLead}
              onOpenProperty={openProperty}
              onOpenProject={openProject}
              onMutated={() => {
                setRefreshSignal((s) => s + 1);
                loadWorkspaceMeta();
              }}
            />
          )}

          {activeNav === 'projects' && !selectedProjectId && (
            <ProjectsView
              masters={masters}
              onOpenProject={openProject}
              onAddPropertyForProject={openAddPropertyForProject}
              refreshSignal={refreshSignal}
              onMutated={() => {
                setRefreshSignal((s) => s + 1);
                loadWorkspaceMeta();
              }}
            />
          )}

          {activeNav === 'projects' && selectedProjectId && (
            <ProjectDetailView
              projectId={selectedProjectId}
              user={user}
              masters={masters}
              onBack={() => setSelectedProjectId(null)}
              onOpenProperty={openProperty}
              onAddPropertyForProject={openAddPropertyForProject}
              onMutated={() => {
                setRefreshSignal((s) => s + 1);
                loadWorkspaceMeta();
              }}
            />
          )}

          {activeNav === 'properties' && !selectedPropertyId && (
            <PropertiesView
              masters={masters}
              onOpenProperty={openProperty}
              onOpenProject={openProject}
              onCreateProjectShortcut={() => navigateTo('projects')}
              preselectedProjectForCreate={preselectedProjectForProperty}
              onClearPreselectedProject={() => setPreselectedProjectForProperty(null)}
              refreshSignal={refreshSignal}
              onMutated={() => {
                setRefreshSignal((s) => s + 1);
                loadWorkspaceMeta();
              }}
            />
          )}

          {activeNav === 'properties' && selectedPropertyId && (
            <PropertyDetailView
              propertyId={selectedPropertyId}
              user={user}
              masters={masters}
              onBack={() => setSelectedPropertyId(null)}
              onOpenProject={openProject}
              onOpenProperty={openProperty}
              onMutated={() => {
                setRefreshSignal((s) => s + 1);
                loadWorkspaceMeta();
              }}
            />
          )}

          {activeNav === 'calendar' && <CalendarView user={user} users={users} onOpenLead={openLead} />}

          {activeNav === 'reports' && (
            <ReportsView user={user} users={users} initialReport={initialReportKey} />
          )}

          {activeNav === 'import' && isAdmin && (
            <ImportView
              users={users}
              onImported={() => {
                setRefreshSignal((s) => s + 1);
                loadWorkspaceMeta();
              }}
            />
          )}

          {activeNav === 'masters' && isAdmin && (
            <MastersView masters={masters} onRefresh={loadWorkspaceMeta} />
          )}

          {activeNav === 'users' && isAdmin && (
            <UsersView currentUser={user} users={users} onRefresh={loadWorkspaceMeta} />
          )}

          {activeNav === 'deleted' && isAdmin && (
            <DeletedLeadsView
              onOpenLead={openLead}
              onRestored={() => {
                setRefreshSignal((s) => s + 1);
                loadWorkspaceMeta();
              }}
            />
          )}

          {activeNav === 'audit' && <AuditLogsView user={user} onOpenLead={openLead} />}

          {activeNav === 'profile' && (
            <ProfileSettingsView
              user={user}
              settings={settings}
              onUserUpdated={(updated) => {
                setCurrentCrmUser(updated);
                setUser(updated);
              }}
              onSettingsUpdated={setSettings}
            />
          )}
        </main>
      </div>

      {showCreateLead && (
        <LeadFormModal
          currentUser={user}
          users={users}
          masters={masters}
          onClose={() => setShowCreateLead(false)}
          onCreated={(leadId) => {
            setShowCreateLead(false);
            setRefreshSignal((s) => s + 1);
            loadWorkspaceMeta();
            openLead(leadId);
          }}
          onOpenExistingLead={(leadId) => {
            setShowCreateLead(false);
            openLead(leadId);
          }}
        />
      )}

      <OnlineOnlyBanner />
    </div>
  );
}
