import { X } from 'lucide-react';

export default function StepUssdProcessing({
  order,
  currency,
  timedOut,
  onCheckNow,
  onCancel,
}) {
  const isMomo = order?.paymentMethod === 'momo';
  const amount = order ? `${order.currency || currency} ${order.total.toFixed(2)} ` : '';

  return (
    <div className="py-4">
      <section className="relative overflow-hidden rounded-outer-shell bg-white border border-rule shadow-form-lift">
        {/* Top Illustrated Banner with Curved Bottom */}
        <div className="relative bg-paper pt-4 pb-2 overflow-hidden">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              aria-label="Close"
              className="absolute top-3.5 right-3.5 z-20 w-8 h-8 rounded-full flex items-center justify-center text-muted hover:text-ink hover:bg-white/70 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          )}

          {/* Playful Geometric Characters Illustration */}
          <svg
            viewBox="0 0 360 175"
            className="w-full h-44 block"
            aria-hidden="true"
          >
            {/* Left peeking orange circle */}
            <g transform="translate(-18, 22)">
              <circle cx="42" cy="52" r="52" fill="#d96b1f" />
              <path
                d="M28 42 Q34 48 40 42"
                fill="none"
                stroke="#122314"
                strokeWidth="2.8"
                strokeLinecap="round"
              />
              <path
                d="M48 42 Q54 48 60 42"
                fill="none"
                stroke="#122314"
                strokeWidth="2.8"
                strokeLinecap="round"
              />
              <path
                d="M22 58 Q44 68 66 56"
                fill="none"
                stroke="#122314"
                strokeWidth="2.8"
                strokeLinecap="round"
              />
            </g>

            {/* Right peeking orange circle */}
            <g transform="translate(278, 22)">
              <circle cx="52" cy="52" r="52" fill="#d96b1f" />
              <path
                d="M24 42 Q30 48 36 42"
                fill="none"
                stroke="#122314"
                strokeWidth="2.8"
                strokeLinecap="round"
              />
              <path
                d="M44 42 Q50 48 56 42"
                fill="none"
                stroke="#122314"
                strokeWidth="2.8"
                strokeLinecap="round"
              />
              <path
                d="M16 58 Q40 68 64 56"
                fill="none"
                stroke="#122314"
                strokeWidth="2.8"
                strokeLinecap="round"
              />
            </g>

            {/* Top-left pink circle */}
            <g transform="translate(86, 6)">
              <circle cx="44" cy="44" r="42" fill="#e59ac7" />
              <path
                d="M28 32 Q34 38 40 32"
                fill="none"
                stroke="#122314"
                strokeWidth="2.6"
                strokeLinecap="round"
              />
              <path
                d="M48 32 Q54 38 60 32"
                fill="none"
                stroke="#122314"
                strokeWidth="2.6"
                strokeLinecap="round"
              />
              <path
                d="M32 46 Q44 54 56 46"
                fill="none"
                stroke="#122314"
                strokeWidth="2.6"
                strokeLinecap="round"
              />
            </g>

            {/* Center bright blue rounded triangle */}
            <g transform="translate(166, 46) rotate(12)">
              <path
                d="M46 6 C54 -2, 66 2, 72 12 L94 64 C99 75, 92 86, 80 86 L16 86 C4 86, -2 75, 4 64 Z"
                fill="#0b86db"
              />
              {/* Eyes */}
              <circle cx="42" cy="42" r="8" fill="#ffffff" />
              <circle cx="58" cy="42" r="8" fill="#ffffff" />
              <circle cx="43" cy="42" r="3.2" fill="#122314" />
              <circle cx="57" cy="42" r="3.2" fill="#122314" />
              {/* Smile */}
              <path
                d="M32 56 Q50 68 68 56"
                fill="none"
                stroke="#122314"
                strokeWidth="3"
                strokeLinecap="round"
              />
            </g>

            {/* Bottom-left yellow pill */}
            <g transform="translate(54, 102) rotate(12)">
              <rect x="0" y="0" width="110" height="44" rx="22" fill="#e8ba00" />
              <path
                d="M36 16 Q42 22 48 16"
                fill="none"
                stroke="#122314"
                strokeWidth="2.6"
                strokeLinecap="round"
              />
              <path
                d="M58 16 Q64 22 70 16"
                fill="none"
                stroke="#122314"
                strokeWidth="2.6"
                strokeLinecap="round"
              />
              <path
                d="M40 28 Q53 35 66 28"
                fill="none"
                stroke="#122314"
                strokeWidth="2.6"
                strokeLinecap="round"
              />
            </g>

            {/* Soft upward white curve at the bottom */}
            <path
              d="M0 156 Q180 132 360 156 L360 175 L0 175 Z"
              fill="#ffffff"
            />
          </svg>
        </div>

        {/* Minimal User-Friendly Content */}
        <div className="px-6 pt-3 pb-7 text-center space-y-6" aria-live="polite">
          <div className="space-y-2.5">
            <h1 className="text-xl font-bold text-ink tracking-tight">
              {timedOut ? 'Still waiting for confirmation' : 'Confirming your payment'}
            </h1>
            <p className="text-sm text-body/80 max-w-[280px] mx-auto leading-relaxed">
              {timedOut
                ? 'If you approved the payment, it can take a few minutes to arrive. Check again shortly — your passes will also be recoverable by email.'
                : isMomo
                  ? `Approve the ${amount}prompt on your phone if you have not yet. We will show your passes as soon as Paystack confirms.`
                  : `Waiting for Paystack to confirm your ${amount}payment. This usually takes a few seconds.`}
            </p>
          </div>

          {!timedOut && (
            <div className="flex justify-center" aria-hidden="true">
              <span className="w-6 h-6 rounded-full border-2 border-rule border-t-active-green animate-spin" />
            </div>
          )}

          <button
            type="button"
            onClick={onCheckNow}
            className="w-full h-12 rounded-full bg-neon hover:bg-neon-hover text-ink font-semibold text-sm transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-neon/60"
          >
            Check again
          </button>
        </div>
      </section>
    </div>
  );
}
