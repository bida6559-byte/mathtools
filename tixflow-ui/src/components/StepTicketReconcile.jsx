import { useEffect, useRef, useState } from 'react';
import { Mail, MailCheck, ArrowRight, RotateCcw } from 'lucide-react';
import {
  sendSignInLinkToEmail,
  signInWithEmailLink,
  signOut,
} from 'firebase/auth';
import { auth, isRecoveryLink } from '../lib/firebase';
import { recoverPasses } from '../lib/api';

const EMAIL_KEY = 'gpm_recover_email';
const LINK_PARAMS = ['apiKey', 'oobCode', 'mode', 'continueUrl', 'lang', 'tenantId', 'recover'];

function clearLinkParams() {
  const url = new URL(window.location.href);
  LINK_PARAMS.forEach((p) => url.searchParams.delete(p));
  window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
}

const inputClass =
  'w-full h-12 pl-10 pr-4 rounded-[6px] bg-white border border-input-edge text-ink text-base focus:outline-none focus:border-active-green focus:ring-2 focus:ring-neon/40';
const primaryButton =
  'w-full h-12 rounded-action bg-neon hover:bg-neon-hover disabled:opacity-60 text-ink font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors';

export default function StepTicketReconcile({ onPassesRecovered, onNotify, onBack }) {
  const fromLink = isRecoveryLink();
  // 'email' → 'sent' (check inbox) ; arriving from the link → 'confirm'
  const [stage, setStage] = useState(fromLink ? 'confirm' : 'email');
  const [email, setEmail] = useState(() => localStorage.getItem(EMAIL_KEY) || '');
  const [busy, setBusy] = useState(false);
  const autoTried = useRef(false);

  const sendLink = async () => {
    setBusy(true);
    try {
      await sendSignInLinkToEmail(auth, email.trim(), {
        url: `${window.location.origin}/?recover=1`,
        handleCodeInApp: true,
      });
      localStorage.setItem(EMAIL_KEY, email.trim());
      setStage('sent');
      onNotify?.(`Link sent to ${email.trim()}`, 'success');
    } catch (err) {
      onNotify?.(
        err.code === 'auth/invalid-email'
          ? 'Please enter a valid email address.'
          : 'Could not send the link. Please try again shortly.',
        'error'
      );
    } finally {
      setBusy(false);
    }
  };

  const completeSignIn = async (address) => {
    setBusy(true);
    try {
      const cred = await signInWithEmailLink(auth, address.trim(), window.location.href);
      const idToken = await cred.user.getIdToken();
      const { passes } = await recoverPasses(idToken);
      localStorage.removeItem(EMAIL_KEY);
      clearLinkParams();
      if (passes.length === 0) {
        onNotify?.(`No tickets found for ${address.trim()}. Check the email used at checkout.`, 'error');
        setStage('email');
        return;
      }
      onPassesRecovered(passes);
      onNotify?.(`Found ${passes.length} ${passes.length === 1 ? 'ticket' : 'tickets'}!`, 'success');
    } catch (err) {
      const expired = err.code === 'auth/invalid-action-code' || err.code === 'auth/expired-action-code';
      onNotify?.(
        expired
          ? 'This link has expired or was already used. Please request a new one.'
          : err.code === 'auth/invalid-email'
            ? 'That email does not match the one the link was sent to.'
            : err.message || 'Could not verify the link.',
        'error'
      );
      if (expired) {
        clearLinkParams();
        setStage('email');
      }
    } finally {
      // The buyer doesn't keep a session; the token was only needed once.
      signOut(auth).catch(() => {});
      setBusy(false);
    }
  };

  // Opened the link on the same device: we already know the email, finish automatically.
  useEffect(() => {
    if (stage === 'confirm' && email && !autoTried.current) {
      autoTried.current = true;
      completeSignIn(email);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage]);

  if (!auth) {
    return (
      <div className="py-8 text-center text-sm text-muted">
        Pass recovery is not available right now.
      </div>
    );
  }

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!email.trim() || !email.includes('@')) {
      onNotify?.('Please enter a valid email address.', 'error');
      return;
    }
    if (stage === 'confirm') completeSignIn(email);
    else sendLink();
  };

  const headings = {
    email: ['Find Your Pass', 'Can’t find your downloaded ticket? Enter the email you used at checkout and we’ll send you a secure sign-in link.'],
    sent: ['Check Your Inbox', `We sent a link to ${email.trim()}. Open it on this device to see your passes. Check spam if it doesn’t arrive within a minute.`],
    confirm: ['Confirm Your Email', busy ? 'Verifying your link…' : 'Enter the email address the link was sent to.'],
  };
  const [title, description] = headings[stage];

  return (
    <div className="py-2 space-y-4">
      <section className="rounded-outer-shell bg-white border border-rule p-5 sm:p-6 space-y-5 shadow-culture-card">
        <div className="space-y-1.5">
          <span className="inline-block px-2.5 py-0.5 rounded-full bg-mint text-active-green text-[11px] font-semibold uppercase tracking-wide">
            Ticket Reconciliation
          </span>
          <h1 className="font-display text-3xl uppercase tracking-tight text-ink">{title}</h1>
          <p className="text-sm text-body/80 leading-relaxed">{description}</p>
        </div>

        {stage === 'sent' ? (
          <div className="space-y-4">
            <div className="flex justify-center py-2">
              <MailCheck className="w-10 h-10 text-active-green" aria-hidden="true" />
            </div>
            <div className="flex items-center justify-between text-xs pt-1">
              <button
                type="button"
                onClick={() => setStage('email')}
                className="text-muted hover:text-ink font-medium transition-colors"
              >
                Change email
              </button>
              <button
                type="button"
                onClick={sendLink}
                disabled={busy}
                className="inline-flex items-center gap-1 text-active-green font-semibold hover:underline disabled:opacity-60"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Resend link</span>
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
              <span>
                {stage === 'confirm'
                  ? busy
                    ? 'Verifying…'
                    : 'Verify & Fetch Tickets'
                  : busy
                    ? 'Sending…'
                    : 'Email Me a Link'}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        )}

        <div className="pt-2 border-t border-rule text-center">
          <button
            type="button"
            onClick={() => {
              if (stage === 'confirm') clearLinkParams();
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
