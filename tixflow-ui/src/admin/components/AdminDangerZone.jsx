import { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { adminApi } from '../../lib/api';

const PHRASE = 'DELETE ALL SALES';

/** Admin → Config → Danger zone: wipe every purchase (e.g. after testing). */
export default function AdminDangerZone({ onDone, onNotify, onError }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);

  const close = () => {
    setOpen(false);
    setTyped('');
  };

  const reset = async () => {
    setBusy(true);
    try {
      const { deleted } = await adminApi.resetSales(typed);
      onNotify?.(
        `All sales cleared: ${deleted.orders} orders, ${deleted.passes} passes and ${deleted.scanLogs} scan logs deleted.`
      );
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
          <h2 className="text-base font-semibold text-ink">Danger zone</h2>
          <p className="text-xs text-muted">
            Clear every purchase to start fresh, for example after testing.
          </p>
        </div>
      </div>

      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="h-10 px-4 rounded-action border border-red-300 text-red-700 hover:bg-red-50 text-sm font-semibold"
        >
          Reset all sales…
        </button>
      ) : (
        <div className="space-y-3 rounded-inner-panel bg-red-50 border border-red-200 p-3 text-sm text-red-950">
          <p className="font-semibold">This permanently deletes:</p>
          <ul className="list-disc pl-5 space-y-0.5 text-xs">
            <li>every order and every issued pass (all tickets stop scanning)</li>
            <li>all gate check-ins and scan logs</li>
            <li>sold counts on every ticket type (set back to 0)</li>
          </ul>
          <p className="text-xs">
            Kept: event details, ticket types and prices, settings, website images, admin and gate staff
            logins, analytics. <strong>No money is refunded on Paystack</strong>; do refunds there.
          </p>
          <label className="block text-xs font-medium">
            Type <span className="font-mono font-bold">{PHRASE}</span> to confirm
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
              disabled={typed !== PHRASE || busy}
              className="h-10 px-4 rounded-action bg-red-600 hover:bg-red-700 disabled:opacity-40 text-white text-sm font-semibold"
            >
              {busy ? 'Deleting…' : 'Delete all sales'}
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
