import { useCallback, useEffect, useMemo, useState } from 'react';
import { ExternalLink, KeyRound, Moon, Plus, RefreshCw, Trash2, UserCheck, UserX } from 'lucide-react';
import { adminApi } from '../../lib/api';

const inputClass =
  'w-full h-11 px-3 rounded-[6px] bg-white border border-input-edge text-base text-ink focus:outline-none focus:border-active-green';

const STATUS_STYLE = {
  valid: 'bg-mint text-active-green',
  duplicate: 'bg-amber-100 text-amber-900',
  invalid: 'bg-red-100 text-red-800',
};
const STATUS_LABEL = { valid: 'Admitted', duplicate: 'Already in', invalid: 'Rejected' };

const SLEEP_OPTIONS = [
  { value: 30, label: 'After 30 seconds' },
  { value: 60, label: 'After 1 minute' },
  { value: 120, label: 'After 2 minutes' },
  { value: 300, label: 'After 5 minutes' },
  { value: 600, label: 'After 10 minutes' },
  { value: 0, label: 'Never' },
];

function generatePassword() {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

/**
 * Admin → Gate Staff: create scanner-portal logins for the people at the door,
 * disable/reset/remove them, and read the scan log (who scanned whom, when).
 */
export default function AdminGateStaff({ onNotify, onError }) {
  const [staff, setStaff] = useState([]);
  const [logs, setLogs] = useState([]);
  const [filter, setFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ name: '', username: '', password: generatePassword() });
  const [justCreated, setJustCreated] = useState(null);
  const [sleepSeconds, setSleepSeconds] = useState(60);

  const load = useCallback(async () => {
    try {
      const [s, l] = await Promise.all([adminApi.listStaff(), adminApi.scanLogs()]);
      setStaff(s.staff);
      if (typeof s.scannerSleepSeconds === 'number') setSleepSeconds(s.scannerSleepSeconds);
      setLogs(l.logs);
    } catch (err) {
      onError?.(err);
    } finally {
      setLoading(false);
    }
  }, [onError]);

  useEffect(() => {
    load();
  }, [load]);

  const visibleLogs = useMemo(
    () => (filter ? logs.filter((l) => l.scannerUid === filter) : logs),
    [logs, filter]
  );

  const handleCreate = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { staff: created } = await adminApi.createStaff({
        name: form.name.trim(),
        username: form.username.trim().toLowerCase(),
        password: form.password,
      });
      setJustCreated({ ...created, password: form.password });
      setForm({ name: '', username: '', password: generatePassword() });
      onNotify?.(`Created scanner login for ${created.name}`);
      load();
    } catch (err) {
      onError?.(err);
    } finally {
      setBusy(false);
    }
  };

  const act = async (fn, message) => {
    try {
      await fn();
      if (message) onNotify?.(message);
      load();
    } catch (err) {
      onError?.(err);
    }
  };

  const changeSleep = async (value) => {
    const previous = sleepSeconds;
    setSleepSeconds(value);
    try {
      await adminApi.updateSettings({ scannerSleepSeconds: value });
      onNotify?.(
        value
          ? `Scanners now sleep after ${SLEEP_OPTIONS.find((o) => o.value === value)?.label.replace('After ', '')} idle`
          : 'Scanners will never sleep'
      );
    } catch (err) {
      setSleepSeconds(previous);
      onError?.(err);
    }
  };

  const resetPassword = (member) => {
    const password = window.prompt(
      `New password for ${member.name} (at least 8 characters):`,
      generatePassword()
    );
    if (!password) return;
    act(
      () => adminApi.updateStaff(member.uid, { password }),
      `Password reset for ${member.name}. They have been signed out.`
    );
  };

  return (
    <div className="space-y-5">
      {/* Portal link */}
      <section className="rounded-inner-panel bg-forest text-white p-4 flex items-center justify-between gap-3 shadow-culture-card">
        <div>
          <h2 className="text-base font-semibold">Gate scanner portal</h2>
          <p className="text-xs text-sage">
            Door staff sign in at <span className="font-mono text-neon">/scan</span> with the
            username and password you create below.
          </p>
        </div>
        <a
          href="/scan"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-neon text-ink text-xs font-semibold shrink-0"
        >
          <span>Open</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </section>

      {/* Auto-sleep */}
      <section className="rounded-inner-panel bg-white border border-rule p-4 flex flex-wrap items-center justify-between gap-3 shadow-culture-card">
        <div className="flex items-start gap-3">
          <Moon className="w-5 h-5 text-active-green mt-0.5 shrink-0" />
          <div>
            <h3 className="text-base font-semibold text-ink">Scanner auto-sleep</h3>
            <p className="text-xs text-muted">
              Turns the scanner camera off when nobody scans or taps for this long, to save
              battery. Staff tap once to wake it. Applies to open scanners within about 10 seconds.
            </p>
          </div>
        </div>
        <select
          value={sleepSeconds}
          onChange={(e) => changeSleep(Number(e.target.value))}
          className="h-10 px-3 rounded-[6px] bg-white border border-input-edge text-sm text-ink"
        >
          {!SLEEP_OPTIONS.some((o) => o.value === sleepSeconds) && (
            <option value={sleepSeconds}>After {sleepSeconds} seconds</option>
          )}
          {SLEEP_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </section>

      {/* Create */}
      <form
        onSubmit={handleCreate}
        className="rounded-inner-panel bg-white border border-rule p-4 space-y-3 shadow-culture-card"
      >
        <h3 className="text-base font-semibold text-ink">Add gate staff</h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            required
            minLength={2}
            placeholder="Full name (e.g. Ama Boateng)"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            className={inputClass}
          />
          <input
            required
            pattern="[A-Za-z0-9._\-]{3,30}"
            title="3–30 letters, numbers, dots, dashes or underscores"
            autoCapitalize="none"
            placeholder="Username (e.g. ama)"
            value={form.username}
            onChange={(e) => setForm({ ...form, username: e.target.value })}
            className={inputClass}
          />
          <div className="flex gap-2">
            <input
              required
              minLength={8}
              placeholder="Password"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              className={`${inputClass} font-mono`}
            />
            <button
              type="button"
              onClick={() => setForm({ ...form, password: generatePassword() })}
              title="Generate a new password"
              className="h-11 w-11 shrink-0 rounded-[6px] border border-input-edge text-muted hover:text-ink inline-flex items-center justify-center"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        </div>
        <button
          type="submit"
          disabled={busy}
          className="w-full sm:w-auto h-11 px-5 rounded-action bg-neon hover:bg-neon-hover disabled:opacity-60 text-ink font-semibold text-sm inline-flex items-center justify-center gap-2"
        >
          <Plus className="w-4 h-4" />
          <span>{busy ? 'Creating…' : 'Create scanner login'}</span>
        </button>

        {justCreated && (
          <div className="rounded-inner-panel bg-mint border border-active-green/30 p-3 text-sm text-ink space-y-1">
            <p className="font-semibold">Give these details to {justCreated.name}:</p>
            <p>
              Portal: <span className="font-mono">{window.location.origin}/scan</span>
            </p>
            <p>
              Username: <span className="font-mono">{justCreated.username}</span> · Password:{' '}
              <span className="font-mono">{justCreated.password}</span>
            </p>
            <p className="text-xs text-muted">The password isn&apos;t shown again. Reset it any time.</p>
          </div>
        )}
      </form>

      {/* Staff list */}
      <section className="rounded-inner-panel bg-white border border-rule p-4 space-y-3 shadow-culture-card">
        <h3 className="text-base font-semibold text-ink">Gate staff ({staff.length})</h3>
        {loading ? (
          <p className="text-sm text-muted">Loading…</p>
        ) : staff.length === 0 ? (
          <p className="text-sm text-muted">No gate staff yet. Add the people working the door above.</p>
        ) : (
          <ul className="divide-y divide-rule">
            {staff.map((m) => (
              <li key={m.uid} className="py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className={`font-semibold ${m.disabled ? 'text-muted line-through' : 'text-ink'}`}>
                    {m.name}
                  </p>
                  <p className="text-xs text-muted">
                    @{m.username} · {m.admittedCount} admitted · {m.scanCount} scans
                    {m.lastScanAt ? ` · last ${m.lastScanAt}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      act(
                        () => adminApi.updateStaff(m.uid, { disabled: !m.disabled }),
                        m.disabled ? `${m.name} can scan again` : `${m.name} is disabled and signed out`
                      )
                    }
                    className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold ${
                      m.disabled ? 'bg-mint text-active-green' : 'bg-paper border border-rule text-ink'
                    }`}
                  >
                    {m.disabled ? <UserCheck className="w-3.5 h-3.5" /> : <UserX className="w-3.5 h-3.5" />}
                    <span>{m.disabled ? 'Enable' : 'Disable'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => resetPassword(m)}
                    title="Reset password"
                    className="w-8 h-8 rounded-full inline-flex items-center justify-center text-muted hover:text-ink hover:bg-paper"
                  >
                    <KeyRound className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm(`Remove ${m.name}'s scanner login? Their scan history is kept.`)) {
                        act(() => adminApi.deleteStaff(m.uid), `Removed ${m.name}`);
                      }
                    }}
                    title="Remove login"
                    className="w-8 h-8 rounded-full inline-flex items-center justify-center text-muted hover:text-red-700 hover:bg-red-50"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Scan log */}
      <section className="rounded-inner-panel bg-white border border-rule p-4 space-y-3 shadow-culture-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-semibold text-ink">Scan log</h3>
          <div className="flex items-center gap-2">
            <select
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              className="h-9 px-2 rounded-[6px] bg-white border border-input-edge text-sm text-ink"
            >
              <option value="">All scanners</option>
              {[...new Map(logs.map((l) => [l.scannerUid, l.scannerName])).entries()].map(
                ([uid, name]) => (
                  <option key={uid} value={uid}>
                    {name}
                  </option>
                )
              )}
            </select>
            <button
              type="button"
              onClick={load}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-rule text-xs font-medium text-ink hover:bg-mint"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {visibleLogs.length === 0 ? (
          <p className="text-sm text-muted">No scans yet.</p>
        ) : (
          <div className="overflow-x-auto -mx-1">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted uppercase tracking-wide">
                  <th className="px-1 py-2 font-medium">Time</th>
                  <th className="px-1 py-2 font-medium">Scanned by</th>
                  <th className="px-1 py-2 font-medium">Attendee</th>
                  <th className="px-1 py-2 font-medium">Ticket</th>
                  <th className="px-1 py-2 font-medium">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule">
                {visibleLogs.map((l) => (
                  <tr key={l.id}>
                    <td className="px-1 py-2 whitespace-nowrap text-muted">{l.at}</td>
                    <td className="px-1 py-2 whitespace-nowrap text-ink">{l.scannerName}</td>
                    <td className="px-1 py-2 text-ink">
                      {l.attendee || '—'}
                      {l.tierName ? <span className="text-muted"> · {l.tierName}</span> : null}
                    </td>
                    <td className="px-1 py-2 font-mono text-xs text-ink whitespace-nowrap">
                      {l.refCode || '—'}
                      {l.method === 'manual' ? <span className="text-muted"> (typed)</span> : null}
                    </td>
                    <td className="px-1 py-2">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${STATUS_STYLE[l.status]}`}
                      >
                        {STATUS_LABEL[l.status]}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
