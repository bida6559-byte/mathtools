import { useState } from 'react';
import { Percent } from 'lucide-react';
import { adminApi } from '../../lib/api';

/**
 * Admin → Config → Service fee: the percentage added to every order at checkout
 * (website and Telegram bot). Stored as basis points (5% = 500).
 */
export default function AdminServiceFee({ currentBps, currency, onSaved, onNotify, onError }) {
  const [percent, setPercent] = useState(String((currentBps ?? 500) / 100));
  const [saving, setSaving] = useState(false);

  const value = Number(percent);
  const valid = percent.trim() !== '' && Number.isFinite(value) && value >= 0 && value <= 20;
  const bps = valid ? Math.round(value * 100) : null;
  const changed = valid && bps !== currentBps;
  const example = 100;

  const save = async () => {
    if (!changed) return;
    setSaving(true);
    try {
      await adminApi.updateSettings({ serviceFeeBps: bps });
      onNotify?.(`Service fee set to ${bps / 100}%. New checkouts use it straight away.`);
      onSaved?.();
    } catch (err) {
      onError?.(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-inner-panel bg-white border border-rule p-4 space-y-3 shadow-culture-card">
      <div className="flex items-start gap-3">
        <Percent className="w-5 h-5 text-active-green shrink-0 mt-0.5" />
        <div>
          <h2 className="text-base font-semibold text-ink">Service fee</h2>
          <p className="text-xs text-muted">
            Added to every order at checkout, on the website and in the Telegram bot. Orders already
            placed keep the fee they were charged.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="block text-xs font-medium text-muted mb-1">Fee (0–20%)</span>
          <div className="relative w-32">
            <input
              type="number"
              inputMode="decimal"
              min="0"
              max="20"
              step="0.1"
              value={percent}
              onChange={(e) => setPercent(e.target.value)}
              className="w-full h-11 pl-3 pr-8 rounded-[6px] bg-white border border-input-edge text-base text-ink focus:outline-none focus:border-active-green"
            />
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted">%</span>
          </div>
        </label>
        <button
          type="button"
          onClick={save}
          disabled={!changed || saving}
          className="h-11 px-5 rounded-action bg-neon hover:bg-neon-hover disabled:opacity-50 text-ink text-sm font-semibold"
        >
          {saving ? 'Saving…' : 'Save fee'}
        </button>
      </div>

      <p className={`text-xs ${valid ? 'text-muted' : 'text-red-700'}`}>
        {valid
          ? `Example: a ${currency} ${example.toFixed(2)} order pays ${currency} ${(example + (example * bps) / 10_000).toFixed(2)}${
              bps === 0 ? ' (no fee)' : ''
            }.`
          : 'Enter a number from 0 to 20.'}
      </p>
    </section>
  );
}
