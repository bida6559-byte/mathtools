import { useState } from 'react';
import { Mail, MailCheck, ArrowRight, RotateCcw, Send } from 'lucide-react';
import { recoverPassesByEmail } from '../lib/api';
import { useCatalogSync } from '../lib/syncEngine';

const EMAIL_KEY = 'gpm_recover_email';
// Older recovery emails used a Firebase sign-in link; strip its parameters if one is opened.
const LINK_PARAMS = ['apiKey', 'oobCode', 'mode', 'continueUrl', 'lang', 'tenantId', 'recover'];

function clearLinkParams() {
  const url = new URL(window.location.href);
  if (!LINK_PARAMS.some((p) => url.searchParams.has(p))) return;
  LINK_PARAMS.forEach((p) => url.searchParams.delete(p));
  window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
}

const inputClass =
  'w-full h-12 pl-10 pr-4 rounded-[6px] bg-white border border-input-edge text-ink text-base focus:outline-none focus:border-active-green focus:ring-2 focus:ring-neon/40';
const primaryButton =
  'w-full h-12 rounded-action bg-neon hover:bg-neon-hover disabled:opacity-60 text-ink font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors';

/**
 * Pass recovery: the buyer enters their checkout email and we email them
 * every pass bought with it. Only the inbox owner sees the passes.
 */
export default function StepTicketReconcile({ onNotify, onBack }) {
  const [stage, setStage] = useState('email'); // 'email' → 'sent'
  const [email, setEmail] = useState(() => localStorage.getItem(EMAIL_KEY) || '');
  const [busy, setBusy] = useState(false);
  const { catalog } = useCatalogSync();
  const telegramBotUrl = catalog?.telegramBotUrl;

  const sendPasses = async () => {
    const address = email.trim();
    if (!address || !address.includes('@')) {
      onNotify?.('Please enter a valid email address.', 'error');
      return;
    }
    setBusy(true);
    try {
      await recoverPassesByEmail(address);
      localStorage.setItem(EMAIL_KEY, address);
      clearLinkParams();
      setStage('sent');
    } catch (err) {
      onNotify?.(err.message || 'Could not send the email. Please try again shortly.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    sendPasses();
  };

  const headings = {
    email: [
      'Find Your Pass',
      'Lost your ticket? Enter the email you used at checkout and we’ll email your passes to you again.',
    ],
    sent: [
      'Check Your Inbox',
      `We found your tickets and emailed your passes to ${email.trim()}. Check your spam folder if nothing arrives within a few minutes.`,
    ],
  };
  const [title, description] = headings[stage];

  return (
    <div className="py-2 space-y-4">
      <section className="rounded-outer-shell bg-white border border-rule p-5 sm:p-6 space-y-5 shadow-culture-card">
        <div className="space-y-1.5">
          <span className="inline-block px-2.5 py-0.5 rounded-full bg-mint text-active-green text-[11px] font-semibold uppercase tracking-wide">
            Ticket Recovery
          </span>
          <h1 className="font-display text-3xl uppercase tracking-tight text-ink">{title}</h1>
          <p className="text-sm text-body/80 leading-relaxed">{description}</p>
        </div>

        {stage === 'sent' ? (
          <div className="space-y-4">
            <div className="flex justify-center py-2">
              <MailCheck className="w-10 h-10 text-active-green" aria-hidden="true" />
            </div>
            <p className="text-xs text-muted text-center leading-relaxed">
              Open the email and tap <strong>Open my passes online</strong> to save them on this device again, or
              show the QR code from the email at the gate.
            </p>
            <div className="flex items-center justify-between text-xs pt-1">
              <button
                type="button"
                onClick={() => setStage('email')}
                className="text-muted hover:text-ink font-medium transition-colors"
              >
                Use a different email
              </button>
              <button
                type="button"
                onClick={sendPasses}
                disabled={busy}
                className="inline-flex items-center gap-1 text-active-green font-semibold hover:underline disabled:opacity-60"
              >
                <RotateCcw className="w-3 h-3" />
                <span>{busy ? 'Sending…' : 'Send again'}</span>
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="reconcile-email" className="block text-xs font-medium text-muted mb-1">
                Checkout Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="reconcile-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className={inputClass}
                />
              </div>
            </div>

            <button type="submit" disabled={busy} className={primaryButton}>
              <span>{busy ? 'Sending…' : 'Email My Passes'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        )}

        {telegramBotUrl && (
          <a
            href={`${telegramBotUrl}?start=recover`}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-3 rounded-inner-panel border border-rule bg-paper hover:bg-mint px-4 py-3 transition-colors"
          >
            <span className="w-9 h-9 rounded-full bg-[#229ED9] text-white flex items-center justify-center shrink-0">
              <Send className="w-4 h-4" />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-ink">Recover on Telegram instead</span>
              <span className="block text-xs text-muted">
                No email needed. Share the phone number you used at checkout and the bot sends your passes.
              </span>
            </span>
          </a>
        )}

        <div className="pt-2 border-t border-rule text-center">
          <button
            type="button"
            onClick={() => {
              clearLinkParams();
              onBack();
            }}
            className="text-xs font-medium text-muted hover:text-ink transition-colors"
          >
            Back to Ticket Selection
          </button>
        </div>
      </section>
    </div>
  );
}
