import { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { adminApi } from '../../lib/api';

const PHRASE = 'RESET';

const TARGETS = [
  {
    id: 'sales',
    label: 'Sales',
    detail: 'All orders and passes (old tickets stop scanning), sold counts back to 0, recovery limits, bot carts.',
  },
  {
    id: 'scans',
    label: 'Gate scans',
    detail: 'The scan log, each scanner’s history and staff scan counts. Staff logins are kept.',
  },
  { id: 'analytics', label: 'Analytics', detail: 'Page visits, clicks and the checkout funnel.' },
  {
    id: 'bot',
    label: 'Telegram bot users',
    detail: 'Bot chats, the bot user count and saved buyer details.',
  },
  { id: 'images', label: 'Website images', detail: 'Banner and logo back to the originals.' },
  {
    id: 'settings',
    label: 'Settings',
    detail: 'Service fee, scanner auto-sleep and pass recovery back to their defaults.',
  },
];

const describe = (result) =>
  Object.entries(result)
    .map(([target, r]) => {
      if (target === 'sales') return `${r.orders} orders and ${r.passes} passes`;
      if (target === 'scans') return `${r.scanLogs} scan log entries`;
      if (target === 'analytics') return `${r.analyticsEvents} analytics events`;
      if (target === 'bot') return `${r.botUsers} bot users`;
      if (target === 'images') return 'website images';
      return 'settings';
    })
    .join(', ');

/** Admin → Config → Reset data: clear chosen data (e.g. after testing, or after the event). */
export default function AdminDangerZone({ onDone, onNotify, onError }) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState([]);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);

  const allSelected = selected.length === TARGETS.length;
  const toggle = (id) =>
    setSelected((prev) => (prev.includes(id) ? prev.filter((t) => t !== id) : [...prev, id]));

  const close = () => {
    setOpen(false);
    setSelected([]);
    setTyped('');
  };

  const reset = async () => {
    setBusy(true);
    try {
      const { result } = await adminApi.reset(selected, typed);
      onNotify?.(`Reset done: ${describe(result)}.`);
      close();
      onDone?.();
    } catch (err) {
      onError?.(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-inner-panel bg-white border border-red-300 p-4 space-y-3 shadow-culture-card">
      <div className="flex items-start gap-3">
        <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
        <div>
          <h2 className="text-base font-semibold text-ink">Reset data</h2>
          <p className="text-xs text-muted">
            Clear what you choose, for example after testing or once the event is over. Event details,
            ticket types and prices, and admin and staff logins are always kept.
          </p>
        </div>
      </div>

      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="h-10 px-4 rounded-action border border-red-300 text-red-700 hover:bg-red-50 text-sm font-semibold"
        >
          Reset data…
        </button>
      ) : (
        <div className="space-y-3 rounded-inner-panel bg-red-50 border border-red-200 p-3 text-sm text-red-950">
          <label className="flex items-center gap-2 font-semibold">
            <input
              type="checkbox"
              checked={allSelected}
              onChange={() => setSelected(allSelected ? [] : TARGETS.map((t) => t.id))}
              className="w-4 h-4 accent-red-600"
            />
            Select all (reset everything)
          </label>

          <ul className="space-y-2 pl-1">
            {TARGETS.map((t) => (
              <li key={t.id}>
                <label className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    checked={selected.includes(t.id)}
                    onChange={() => toggle(t.id)}
                    className="w-4 h-4 mt-0.5 accent-red-600 shrink-0"
                  />
                  <span>
                    <span className="font-semibold">{t.label}</span>
                    <span className="block text-xs text-red-900/80">{t.detail}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>

          {selected.includes('sales') && (
            <p className="text-xs font-semibold">
              No money is refunded on Paystack. Do any refunds in the Paystack dashboard.
            </p>
          )}

          <label className="block text-xs font-medium">
            This can’t be undone. Type <span className="font-mono font-bold">{PHRASE}</span> to confirm
            <input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              className="mt-1 w-full h-10 px-3 rounded-[6px] bg-white border border-red-300 text-ink font-mono focus:outline-none focus:ring-2 focus:ring-red-300"
            />
          </label>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={reset}
              disabled={!selected.length || typed !== PHRASE || busy}
              className="h-10 px-4 rounded-action bg-red-600 hover:bg-red-700 disabled:opacity-40 text-white text-sm font-semibold"
            >
              {busy ? 'Resetting…' : `Reset ${selected.length || ''} selected`.replace('  ', ' ')}
            </button>
            <button
              type="button"
              onClick={close}
              disabled={busy}
              className="h-10 px-4 rounded-action border border-rule bg-white text-ink text-sm"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
