import { useState } from 'react';
import { Store } from 'lucide-react';
import { adminApi } from '../../lib/api';

/** Admin → Config → Ticket sales: open or close ticket sales everywhere. */
export default function AdminSalesToggle({ salesOpen, onChanged, onNotify, onError }) {
  const [busy, setBusy] = useState(false);

  const toggle = async () => {
    const next = !salesOpen;
    if (
      !next &&
      !window.confirm(
        'Close ticket sales? The website and Telegram bot stop selling tickets. Buyers already paying can still finish, and every issued pass keeps working.'
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      await adminApi.updateSettings({ salesOpen: next });
      onNotify?.(next ? 'Ticket sales are open again.' : 'Ticket sales are now closed.');
      onChanged?.();
    } catch (err) {
      onError?.(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      className={`rounded-inner-panel border p-4 flex flex-wrap items-center justify-between gap-3 shadow-culture-card ${
        salesOpen ? 'bg-white border-rule' : 'bg-amber-50 border-amber-300'
      }`}
    >
      <div className="flex items-start gap-3">
        <Store className={`w-5 h-5 shrink-0 mt-0.5 ${salesOpen ? 'text-active-green' : 'text-amber-700'}`} />
        <div>
          <h2 className="text-base font-semibold text-ink">
            Ticket sales are {salesOpen ? 'open' : 'closed'}
          </h2>
          <p className="text-xs text-muted">
            {salesOpen
              ? 'Buyers can purchase on the website and in the Telegram bot.'
              : 'No new purchases on the website or in the bot. Passes already issued still work.'}
          </p>
        </div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={salesOpen}
        onClick={toggle}
        disabled={busy}
        className={`h-10 px-4 rounded-full text-sm font-semibold disabled:opacity-60 shrink-0 ${
          salesOpen ? 'bg-white border border-amber-400 text-amber-800 hover:bg-amber-50' : 'bg-neon text-ink hover:bg-neon-hover'
        }`}
      >
        {busy ? 'Saving…' : salesOpen ? 'Close sales' : 'Open sales'}
      </button>
    </section>
  );
}
