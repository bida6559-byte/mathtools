import { useState } from 'react';
import { Mail, KeyRound, ArrowRight, RotateCcw } from 'lucide-react';
import { requestRecoveryCode, verifyRecoveryCode } from '../lib/api';

export default function StepTicketReconcile({
  onPassesRecovered,
  onNotify,
  onBack,
}) {
  const [stage, setStage] = useState('email'); // 'email' | 'otp'
  const [email, setEmail] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [busy, setBusy] = useState(false);

  const issueOtp = async () => {
    setBusy(true);
    try {
      const res = await requestRecoveryCode(email.trim());
      onNotify?.(res.message, 'success');
      return true;
    } catch (err) {
      onNotify?.(err.message, 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleSendOtp = async (e) => {
    e.preventDefault();
    if (!email.trim() || !email.includes('@')) {
      onNotify?.('Please enter a valid email address.', 'error');
      return;
    }
    if (await issueOtp()) setStage('otp');
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { passes } = await verifyRecoveryCode(email.trim(), otpInput.trim());
      if (passes.length === 0) {
        onNotify?.(`No tickets found for ${email.trim()}. Check the email used at checkout.`, 'error');
        return;
      }
      onPassesRecovered(passes);
      onNotify?.(`Found ${passes.length} ${passes.length === 1 ? 'ticket' : 'tickets'}!`, 'success');
    } catch (err) {
      onNotify?.(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="py-2 space-y-4">
      <section className="rounded-outer-shell bg-white border border-rule p-5 sm:p-6 space-y-5 shadow-culture-card">
        <div className="space-y-1.5">
          <span className="inline-block px-2.5 py-0.5 rounded-full bg-mint text-active-green text-[11px] font-semibold uppercase tracking-wide">
            Ticket Reconciliation
          </span>
          <h1 className="font-display text-3xl uppercase tracking-tight text-ink">
            {stage === 'email' ? 'Find Your Pass' : 'Enter Email OTP'}
          </h1>
          <p className="text-sm text-body/80 leading-relaxed">
            {stage === 'email'
              ? 'Can’t find your downloaded ticket? Enter the email you used at checkout and we’ll send a one-time code.'
              : `Enter the 6-digit verification code sent to ${email.trim()}.`}
          </p>
        </div>

        {stage === 'email' ? (
          <form onSubmit={handleSendOtp} className="space-y-4">
            <div>
              <label
                htmlFor="reconcile-email"
                className="block text-xs font-medium text-muted mb-1"
              >
                Checkout Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="reconcile-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="kwame.mensah@gmail.com"
                  className="w-full h-12 pl-10 pr-4 rounded-[6px] bg-white border border-input-edge text-ink text-base focus:outline-none focus:border-active-green focus:ring-2 focus:ring-neon/40"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full h-12 rounded-action bg-neon hover:bg-neon-hover disabled:opacity-60 text-ink font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors"
            >
              <span>Send OTP</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            <div>
              <label
                htmlFor="reconcile-otp"
                className="block text-xs font-medium text-muted mb-1"
              >
                6-Digit Verification Code
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="reconcile-otp"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={otpInput}
                  onChange={(e) => setOtpInput(e.target.value)}
                  placeholder="Enter 6-digit OTP"
                  className="w-full h-12 pl-10 pr-4 rounded-[6px] bg-white border border-input-edge text-ink font-mono tracking-widest text-base focus:outline-none focus:border-active-green focus:ring-2 focus:ring-neon/40"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full h-12 rounded-action bg-neon hover:bg-neon-hover disabled:opacity-60 text-ink font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors"
            >
              <span>Verify &amp; Fetch Ticket</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <div className="flex items-center justify-between text-xs pt-1">
              <button
                type="button"
                onClick={() => {
                  setOtpInput('');
                  setStage('email');
                }}
                className="text-muted hover:text-ink font-medium transition-colors"
              >
                Change email
              </button>
              <button
                type="button"
                onClick={issueOtp}
                disabled={busy}
                className="inline-flex items-center gap-1 text-active-green font-semibold hover:underline"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Resend OTP</span>
              </button>
            </div>
          </form>
        )}

        <div className="pt-2 border-t border-rule text-center">
          <button
            type="button"
            onClick={onBack}
            className="text-xs font-medium text-muted hover:text-ink transition-colors"
          >
            Back to Ticket Selection
          </button>
        </div>
      </section>
    </div>
  );
}

