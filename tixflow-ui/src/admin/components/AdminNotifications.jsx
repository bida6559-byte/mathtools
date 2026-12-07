import { useCallback, useEffect, useState } from 'react';
import { BellRing, Copy, Send, Trash2, UserPlus } from 'lucide-react';
import { adminApi } from '../../lib/api';

/**
 * Admin → Config → Order notices: Telegram contacts who get a message for
 * every paid order. They join through a one-time invite link.
 */
export default function AdminNotifications({ onNotify, onError }) {
  const [state, setState] = useState(null); // { botReady, contacts }
  const [invite, setInvite] = useState(null); // { link, expiresAt }
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setState(await adminApi.notifyContacts());
    } catch (err) {
      onError?.(err);
    }
  }, [onError]);

  useEffect(() => {
    load();
  }, [load]);

  const run = async (fn) => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      onError?.(err);
    } finally {
      setBusy(false);
    }
  };

  const createInvite = () =>
    run(async () => {
      setInvite(await adminApi.createNotifyInvite());
    });

  const copyInvite = async () => {
    try {
      await navigator.clipboard.writeText(invite.link);
      onNotify?.('Invite link copied');
    } catch {
      onNotify?.('Select the link and copy it');
    }
  };

  const remove = (c) => {
    if (!window.confirm(`Stop sending order notices to ${c.name}?`)) return;
    run(async () => {
      await adminApi.removeNotifyContact(c.chatId);
      onNotify?.(`${c.name} will no longer get order notices`);
      load();
    });
  };

  const test = () =>
    run(async () => {
      const { sent } = await adminApi.testNotify();
      onNotify?.(sent ? `Test notice sent to ${sent} ${sent === 1 ? 'contact' : 'contacts'}` : 'No contacts to send to yet');
    });

  const saveSetting = (patch, message) =>
    run(async () => {
      await adminApi.updateSettings(patch);
      setState((prev) => ({ ...prev, ...patch }));
      onNotify?.(message);
    });

  const summaryNow = () =>
    run(async () => {
      const { sent } = await adminApi.sendSummaryNow();
      onNotify?.(sent ? `Summary sent to ${sent} ${sent === 1 ? 'contact' : 'contacts'}` : 'No contacts to send to yet');
    });

  return (
    <section className="rounded-inner-panel bg-white border border-rule p-4 space-y-3 shadow-culture-card">
      <div className="flex items-start gap-3">
        <BellRing className="w-5 h-5 text-active-green shrink-0 mt-0.5" />
        <div>
          <h2 className="text-base font-semibold text-ink">Order notices on Telegram</h2>
          <p className="text-xs text-muted">
            These people get a Telegram message for every paid order (website and bot): buyer, tickets,
            amount and running total.
          </p>
        </div>
      </div>

      {!state ? (
        <p className="text-sm text-muted">Loading…</p>
      ) : !state.botReady ? (
        <p className="text-sm text-muted rounded-inner-panel bg-paper border border-rule p-3">
          Set up the Telegram bot first: add <span className="font-mono">TELEGRAM_BOT_TOKEN</span> on the
          server (see DEPLOY.md, section 6c).
        </p>
      ) : (
        <>
          {state.contacts.length === 0 ? (
            <p className="text-sm text-muted">No contacts yet.</p>
          ) : (
            <ul className="divide-y divide-rule">
              {state.contacts.map((c) => (
                <li key={c.chatId} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink truncate">
                      {c.name}
                      {c.username ? <span className="font-normal text-muted"> @{c.username}</span> : null}
                    </p>
                    <p className="text-xs text-muted">
                      Added {c.addedAt || 'recently'}
                      {c.addedBy ? ` via ${c.addedBy}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => remove(c)}
                    disabled={busy}
                    title="Remove"
                    className="w-8 h-8 rounded-full inline-flex items-center justify-center text-muted hover:text-red-700 hover:bg-red-50 disabled:opacity-50"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="rounded-inner-panel bg-paper border border-rule p-3 space-y-3">
            <label className="flex flex-wrap items-center justify-between gap-2">
              <span>
                <span className="block text-sm font-semibold text-ink">Live gate scans</span>
                <span className="block text-xs text-muted">
                  For event day: a message for each scan at the gate, with who scanned it.
                </span>
              </span>
              <select
                value={state.scanNotices || 'off'}
                disabled={busy}
                onChange={(e) =>
                  saveSetting(
                    { scanNotices: e.target.value },
                    {
                      off: 'Gate scan notices turned off',
                      problems: 'You will get repeat and rejected scans',
                      all: 'You will get every gate scan',
                    }[e.target.value]
                  )
                }
                className="h-10 px-3 rounded-[6px] bg-white border border-input-edge text-sm text-ink"
              >
                <option value="off">Off</option>
                <option value="problems">Only problems (repeat or rejected)</option>
                <option value="all">Every scan</option>
              </select>
            </label>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                <span className="block text-sm font-semibold text-ink">Daily summary at 10:00 PM</span>
                <span className="block text-xs text-muted">
                  Today’s sales (website and bot), totals, tickets left, site visits and check-ins.
                </span>
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  role="switch"
                  aria-checked={state.dailySummary !== false}
                  disabled={busy}
                  onClick={() =>
                    saveSetting(
                      { dailySummary: state.dailySummary === false },
                      state.dailySummary === false ? 'Daily summary turned on' : 'Daily summary turned off'
                    )
                  }
                  className={`h-9 px-3 rounded-full text-xs font-semibold ${
                    state.dailySummary !== false ? 'bg-neon text-ink' : 'bg-white border border-rule text-muted'
                  }`}
                >
                  {state.dailySummary !== false ? 'On' : 'Off'}
                </button>
                <button
                  type="button"
                  onClick={summaryNow}
                  disabled={busy || state.contacts.length === 0}
                  className="h-9 px-3 rounded-full border border-rule bg-white text-xs font-medium text-ink disabled:opacity-50"
                >
                  Send now
                </button>
              </div>
            </div>
          </div>

          {invite && (
            <div className="rounded-inner-panel bg-mint border border-active-green/30 p-3 text-sm space-y-2">
              <p className="font-semibold text-ink">Send this link to the person who should get notices:</p>
              <div className="flex gap-2">
                <input
                  readOnly
                  value={invite.link}
                  onFocus={(e) => e.target.select()}
                  className="flex-1 min-w-0 h-10 px-3 rounded-[6px] bg-white border border-rule text-xs font-mono text-ink"
                />
                <button
                  type="button"
                  onClick={copyInvite}
                  className="h-10 px-3 rounded-action bg-forest text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Copy
                </button>
              </div>
              <p className="text-xs text-muted">
                They open it in Telegram and tap Start. It works once and expires {invite.expiresAt}.
              </p>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={createInvite}
              disabled={busy}
              className="h-10 px-4 rounded-action bg-neon hover:bg-neon-hover disabled:opacity-60 text-ink text-sm font-semibold inline-flex items-center gap-2"
            >
              <UserPlus className="w-4 h-4" />
              Add a contact
            </button>
            {state.contacts.length > 0 && (
              <button
                type="button"
                onClick={test}
                disabled={busy}
                className="h-10 px-4 rounded-action border border-rule bg-white hover:bg-paper disabled:opacity-60 text-ink text-sm font-medium inline-flex items-center gap-2"
              >
                <Send className="w-4 h-4" />
                Send test notice
              </button>
            )}
            <button
              type="button"
              onClick={load}
              disabled={busy}
              className="h-10 px-4 rounded-action text-muted hover:text-ink text-sm"
            >
              Refresh
            </button>
          </div>
        </>
      )}
    </section>
  );
}
