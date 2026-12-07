import { useState, useEffect, useCallback } from 'react';
import {
  LayoutDashboard,
  Users,
  BarChart3,
  SlidersHorizontal,
  ShieldCheck,
  ExternalLink,
  LogOut,
} from 'lucide-react';
import ToastBanner from '../components/ToastBanner';
import AdminOverview from './components/AdminOverview';
import AdminBuyers from './components/AdminBuyers';
import AdminAnalytics from './components/AdminAnalytics';
import AdminTicketConfig from './components/AdminTicketConfig';
import AdminGateStaff from './components/AdminGateStaff';
import AdminSiteImages from './components/AdminSiteImages';
import AdminDangerZone from './components/AdminDangerZone';
import AdminServiceFee from './components/AdminServiceFee';
import AdminSalesToggle from './components/AdminSalesToggle';
import AdminNotifications from './components/AdminNotifications';
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { adminApi } from '../lib/api';
import { auth } from '../lib/firebase';

const TABS = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'buyers', label: 'Buyers', icon: Users },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'config', label: 'Config', icon: SlidersHorizontal },
  { id: 'staff', label: 'Gate Staff', icon: ShieldCheck },
];

const EDITABLE_TIER_FIELDS = ['name', 'price', 'capacity', 'description', 'soldOut'];

function useToast() {
  const [toast, setToast] = useState(null);
  const showToast = useCallback((message, type = 'success') => {
    setToast({ message, type, id: Date.now() });
  }, []);
  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(timer);
  }, [toast]);
  return { toast, showToast, dismiss: () => setToast(null) };
}

export default function AdminApp() {
  // 'loading' | 'signedOut' | 'notAdmin' | 'admin'
  const [status, setStatus] = useState(auth ? 'loading' : 'unconfigured');
  const [email, setEmail] = useState('');

  useEffect(() => {
    if (!auth) return undefined;
    return onAuthStateChanged(auth, async (user) => {
      if (!user) {
        setStatus('signedOut');
        return;
      }
      setEmail(user.email || '');
      // Force refresh so a newly granted admin claim is picked up immediately.
      const { claims } = await user.getIdTokenResult(true);
      setStatus(claims.admin === true ? 'admin' : 'notAdmin');
    });
  }, []);

  const handleSignOut = () => signOut(auth);

  if (status === 'unconfigured') {
    return <AdminShell>Firebase is not configured for this site (VITE_FIREBASE_* variables).</AdminShell>;
  }
  if (status === 'loading') return <AdminShell>Loading…</AdminShell>;
  if (status === 'signedOut') return <AdminLogin />;
  if (status === 'notAdmin') {
    return (
      <AdminShell>
        <p className="text-sm text-body">
          <strong>{email}</strong> is signed in but does not have admin access.
        </p>
        <button
          type="button"
          onClick={handleSignOut}
          className="w-full h-11 rounded-action bg-neon hover:bg-neon-hover text-ink font-semibold text-sm"
        >
          Sign in with another account
        </button>
      </AdminShell>
    );
  }
  return <AdminConsole onSignOut={handleSignOut} />;
}

function AdminShell({ children }) {
  return (
    <div className="min-h-screen w-full bg-forest flex items-center justify-center px-4">
      <div className="w-full max-w-sm rounded-outer-shell bg-white p-6 space-y-4 shadow-culture-card">
        <div className="flex items-center gap-2.5">
          <img src="/logo.jpg" alt="" className="w-10 h-10 rounded-full object-contain" />
          <div>
            <p className="font-display text-lg uppercase tracking-tight text-ink leading-none">
              GPM Dinner
            </p>
            <p className="text-[11px] font-medium text-muted uppercase tracking-wider">
              Admin Console
            </p>
          </div>
        </div>
        {typeof children === 'string' ? <p className="text-sm text-muted">{children}</p> : children}
      </div>
    </div>
  );
}

const inputClass =
  'w-full h-12 px-4 rounded-[6px] bg-white border border-input-edge text-ink text-base focus:outline-none focus:border-active-green focus:ring-2 focus:ring-neon/40';

function AdminLogin() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
      // onAuthStateChanged in AdminApp takes it from here.
    } catch (err) {
      setError(
        err.code === 'auth/too-many-requests'
          ? 'Too many attempts. Try again in a few minutes.'
          : 'Incorrect email or password.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminShell>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="admin-email" className="block text-xs font-medium text-muted mb-1">
            Email
          </label>
          <input
            id="admin-email"
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor="admin-password" className="block text-xs font-medium text-muted mb-1">
            Password
          </label>
          <input
            id="admin-password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={inputClass}
          />
        </div>
        {error && <p className="text-sm text-red-700">{error}</p>}
        <button
          type="submit"
          disabled={busy}
          className="w-full h-12 rounded-action bg-neon hover:bg-neon-hover disabled:opacity-60 text-ink font-semibold text-sm transition-colors"
        >
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </AdminShell>
  );
}

function AdminConsole({ onSignOut }) {
  const [activeTab, setActiveTab] = useState('overview');
  const [data, setData] = useState(null);
  const [draftEvent, setDraftEvent] = useState(null);
  const [draftTiers, setDraftTiers] = useState([]);
  const [saving, setSaving] = useState(false);
  const { toast, showToast, dismiss } = useToast();

  const handleError = useCallback(
    (err) => {
      if (err.status === 401 || err.status === 403) {
        onSignOut();
        return;
      }
      showToast(err.message, 'error');
    },
    [onSignOut, showToast]
  );

  const refresh = useCallback(
    async ({ resetDrafts = false } = {}) => {
      try {
        const next = await adminApi.dashboard();
        setData(next);
        if (resetDrafts) {
          setDraftEvent(next.event);
          setDraftTiers(next.tiers);
        }
        return next;
      } catch (err) {
        handleError(err);
        return null;
      }
    },
    [handleError]
  );

  useEffect(() => {
    refresh({ resetDrafts: true });
  }, [refresh]);

  // Fresh buyer/check-in data whenever staff switch tabs.
  const selectTab = (tabId) => {
    setActiveTab(tabId);
    if (tabId !== 'config') refresh();
  };

  const handleUpdateTier = (tierId, patch) => {
    setDraftTiers((prev) => prev.map((t) => (t.id === tierId ? { ...t, ...patch } : t)));
  };

  const handleAddTier = async (tier) => {
    try {
      await adminApi.addTier(tier);
      const next = await refresh();
      if (next) setDraftTiers((prev) => [...prev, next.tiers.find((t) => !prev.some((p) => p.id === t.id))].filter(Boolean));
      showToast(`Added "${tier.name}" ticket tier`);
    } catch (err) {
      handleError(err);
    }
  };

  const handleDeleteTier = async (tier) => {
    if (!window.confirm(`Delete the "${tier.name}" ticket tier? This cannot be undone.`)) return;
    try {
      await adminApi.deleteTier(tier.id);
      setDraftTiers((prev) => prev.filter((t) => t.id !== tier.id));
      await refresh();
      showToast(`Deleted "${tier.name}"`);
    } catch (err) {
      handleError(err);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await adminApi.updateEvent({
        title: draftEvent.title,
        subtitle: draftEvent.subtitle,
        status: draftEvent.status,
        date: draftEvent.date,
        gatesOpen: draftEvent.gatesOpen,
        venue: draftEvent.venue,
      });
      for (const draft of draftTiers) {
        const saved = data.tiers.find((t) => t.id === draft.id);
        const patch = {};
        for (const key of EDITABLE_TIER_FIELDS) {
          if (!saved || saved[key] !== draft[key]) patch[key] = draft[key];
        }
        if (Object.keys(patch).length) await adminApi.updateTier(draft.id, patch);
      }
      await refresh({ resetDrafts: true });
      showToast('Changes saved — live on the ticket page');
    } catch (err) {
      handleError(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen w-full overflow-x-clip bg-paper text-ink flex flex-col">
      {/* Admin Top Header */}
      <header className="sticky top-0 z-30 w-full bg-forest text-white border-b border-moss">
        <div className="w-full max-w-4xl mx-auto px-3 sm:px-6 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-full bg-white p-0.5 overflow-hidden shrink-0">
              <img
                src="/logo.jpg"
                alt="GPM Dinner Logo"
                className="w-full h-full object-contain rounded-full"
              />
            </div>
            <div>
              <span className="font-display text-lg uppercase tracking-tight leading-none block text-white">
                GPM Dinner
              </span>
              <span className="text-[11px] font-medium text-neon uppercase tracking-wider">
                Admin Console
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <a
              href="/"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/12 hover:bg-white/20 text-xs font-medium text-white transition-colors"
            >
              <span>Ticket Page</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
            <button
              type="button"
              onClick={onSignOut}
              aria-label="Sign out"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/12 hover:bg-white/20 text-xs font-medium text-white transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="w-full max-w-4xl mx-auto px-3 sm:px-6 pb-3">
          <nav
            aria-label="Admin sections"
            className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 bg-white/10 p-1 rounded-inner-panel sm:rounded-action"
          >
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => selectTab(tab.id)}
                  className={`h-10 px-2 rounded-action text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5 transition-colors ${
                    isActive
                      ? 'bg-neon text-ink font-semibold'
                      : 'text-mint/85 hover:text-white hover:bg-white/10'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      <ToastBanner toast={toast} onDismiss={dismiss} />

      <main className="flex-1 w-full max-w-4xl mx-auto px-3 sm:px-6 py-5">
        {!data ? (
          <p className="py-16 text-center text-sm text-muted">Loading dashboard…</p>
        ) : (
          <>
            {activeTab === 'overview' && (
              <AdminOverview
                event={data.event}
                tiers={data.tiers}
                passRecords={data.passRecords}
                revenue={data.revenue}
                channels={data.channels}
              />
            )}

            {activeTab === 'buyers' && (
              <AdminBuyers event={data.event} passRecords={data.passRecords} />
            )}

            {activeTab === 'analytics' && (
              <AdminAnalytics onNotify={(msg) => showToast(msg, 'success')} onError={handleError} />
            )}

            {activeTab === 'config' && draftEvent && (
              <div className="space-y-5">
                <AdminSalesToggle
                  salesOpen={data.salesOpen !== false}
                  onChanged={() => refresh()}
                  onNotify={(msg) => showToast(msg, 'success')}
                  onError={handleError}
                />
                <AdminServiceFee
                  key={data.serviceFeeBps}
                  currentBps={data.serviceFeeBps}
                  currency={data.event.currency}
                  onSaved={() => refresh()}
                  onNotify={(msg) => showToast(msg, 'success')}
                  onError={handleError}
                />
                <AdminNotifications
                  onNotify={(msg) => showToast(msg, 'success')}
                  onError={handleError}
                />
                <AdminSiteImages
                  onNotify={(msg) => showToast(msg, 'success')}
                  onError={handleError}
                />
                <AdminTicketConfig
                  event={draftEvent}
                  onUpdateEvent={setDraftEvent}
                  tiers={draftTiers}
                  onUpdateTier={handleUpdateTier}
                  onAddTier={handleAddTier}
                  onDeleteTier={handleDeleteTier}
                  onSave={handleSave}
                  saving={saving}
                  onDiscard={() => {
                    setDraftEvent(data.event);
                    setDraftTiers(data.tiers);
                    showToast('Unsaved changes discarded', 'info');
                  }}
                  reconciliationEnabled={data.reconciliationEnabled}
                  onToggleReconciliation={async (next) => {
                    try {
                      await adminApi.setReconciliation(next);
                      await refresh();
                      showToast(next ? 'Ticket reconciliation enabled' : 'Ticket reconciliation disabled');
                    } catch (err) {
                      handleError(err);
                    }
                  }}
                />
                <AdminDangerZone
                  onDone={() => refresh({ resetDrafts: true })}
                  onNotify={(msg) => showToast(msg, 'success')}
                  onError={handleError}
                />
              </div>
            )}

            {activeTab === 'staff' && (
              <AdminGateStaff onNotify={(msg) => showToast(msg, 'success')} onError={handleError} />
            )}
          </>
        )}
      </main>
    </div>
  );
}
