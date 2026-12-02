import { useState } from 'react';
import {
  Clock,
  ChevronDown,
  ChevronUp,
  Smartphone,
  CreditCard,
  Lock,
} from 'lucide-react';

export default function StepExpressCheckout({
  event,
  tiers,
  quantities,
  serviceFee,
  serviceFeeRate,
  total,
  timerFormatted,
  buyer,
  onBuyerChange,
  paymentMethod,
  onPaymentMethodChange,
  submitting,
  onSubmitPayment,
}) {
  const [summaryOpen, setSummaryOpen] = useState(false);

  const selectedLineItems = tiers.filter((t) => (quantities[t.id] || 0) > 0);
  const feePercent = Math.round((serviceFeeRate || 0) * 1000) / 10;

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!submitting) onSubmitPayment();
  };

  return (
    <form onSubmit={handleSubmit} className="pb-10 space-y-4 font-details">
      {/* Reservation Urgency Timer Banner */}
      <div className="flex items-center justify-between gap-2 px-3 sm:px-4 py-2.5 sm:py-3 rounded-inner-panel bg-mint border border-active-green/25 text-ink">
        <div className="flex items-center gap-2.5">
          <Clock className="w-4 h-4 text-active-green shrink-0" />
          <span className="text-sm font-medium">
            Tickets held for your session
          </span>
        </div>
        <span className="px-2.5 py-1 rounded-full bg-forest text-neon font-mono text-xs font-semibold tabular-nums">
          {timerFormatted}
        </span>
      </div>

      {/* Collapsible Order Summary Accordion */}
      <section className="rounded-inner-panel bg-white border border-rule overflow-hidden shadow-culture-card">
        <button
          type="button"
          onClick={() => setSummaryOpen((prev) => !prev)}
          aria-expanded={summaryOpen}
          className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-paper/50 transition-colors"
        >
          <div>
            <p className="text-xs font-medium text-muted uppercase tracking-wide">
              Order Summary
            </p>
            <p className="text-base font-bold text-ink tabular-nums">
              Total Payable: {event.currency} {total.toFixed(2)}
            </p>
          </div>
          <span className="w-8 h-8 rounded-full bg-paper flex items-center justify-center text-ink">
            {summaryOpen ? (
              <ChevronUp className="w-4 h-4" />
            ) : (
              <ChevronDown className="w-4 h-4" />
            )}
          </span>
        </button>

        {summaryOpen && (
          <div className="px-4 pb-4 pt-2 border-t border-rule space-y-2.5 text-sm">
            {selectedLineItems.map((tier) => {
              const qty = quantities[tier.id];
              return (
                <div
                  key={tier.id}
                  className="flex items-center justify-between text-body"
                >
                  <span>
                    {qty} × {tier.name}
                  </span>
                  <span className="font-medium text-ink tabular-nums">
                    {event.currency} {(qty * tier.price).toFixed(2)}
                  </span>
                </div>
              );
            })}
            <div className="flex items-center justify-between text-muted">
              <span>Service Fee ({feePercent}%)</span>
              <span className="tabular-nums">
                {event.currency} {serviceFee.toFixed(2)}
              </span>
            </div>
            <div className="pt-2 border-t border-rule flex items-center justify-between font-semibold text-ink">
              <span>Total</span>
              <span className="tabular-nums">
                {event.currency} {total.toFixed(2)}
              </span>
            </div>
          </div>
        )}
      </section>

      {/* Guest Details Form */}
      <section className="rounded-inner-panel bg-white border border-rule p-3 sm:p-4 space-y-3.5 shadow-culture-card">
        <h2 className="text-base font-semibold text-ink">Attendee Details</h2>

        <div className="space-y-3">
          <div>
            <label
              htmlFor="buyer-name"
              className="block text-xs font-medium text-muted mb-1"
            >
              Attendee Full Name
            </label>
            <input
              id="buyer-name"
              type="text"
              required
              value={buyer.fullName}
              onChange={(e) =>
                onBuyerChange({ ...buyer, fullName: e.target.value })
              }
              placeholder="e.g. Kwame Mensah"
              className="w-full h-12 px-4 rounded-[6px] bg-white border border-input-edge text-ink text-base focus:outline-none focus:border-active-green focus:ring-2 focus:ring-neon/40"
            />
          </div>

          <div>
            <label
              htmlFor="buyer-phone"
              className="block text-xs font-medium text-muted mb-1"
            >
              WhatsApp / SMS Number (+233)
            </label>
            <input
              id="buyer-phone"
              type="tel"
              required
              autoComplete="tel"
              value={buyer.phone}
              onChange={(e) => onBuyerChange({ ...buyer, phone: e.target.value })}
              placeholder="024 892 4410"
              className="w-full h-12 px-4 rounded-[6px] bg-white border border-input-edge text-ink text-base focus:outline-none focus:border-active-green focus:ring-2 focus:ring-neon/40"
            />
          </div>

          <div>
            <label
              htmlFor="buyer-email"
              className="block text-xs font-medium text-muted mb-1"
            >
              Email (for backup pass)
            </label>
            <input
              id="buyer-email"
              type="email"
              required
              value={buyer.email}
              onChange={(e) =>
                onBuyerChange({ ...buyer, email: e.target.value })
              }
              placeholder="kwame.mensah@gmail.com"
              className="w-full h-12 px-4 rounded-[6px] bg-white border border-input-edge text-ink text-base focus:outline-none focus:border-active-green focus:ring-2 focus:ring-neon/40"
            />
          </div>

          <div>
            <span className="block text-xs font-medium text-muted mb-1.5">
              Are you a member?
            </span>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() =>
                  onBuyerChange({ ...buyer, membership: 'member' })
                }
                className={`h-11 px-3 rounded-inner-panel border text-sm font-medium transition-all ${
                  buyer.membership === 'member'
                    ? 'bg-forest text-white border-forest'
                    : 'bg-paper text-ink border-rule hover:border-sage'
                }`}
              >
                Yes, Member
              </button>
              <button
                type="button"
                onClick={() =>
                  onBuyerChange({ ...buyer, membership: 'non-member' })
                }
                className={`h-11 px-3 rounded-inner-panel border text-sm font-medium transition-all ${
                  buyer.membership === 'non-member'
                    ? 'bg-forest text-white border-forest'
                    : 'bg-paper text-ink border-rule hover:border-sage'
                }`}
              >
                No, Non-Member
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Payment Method Switcher */}
      <section className="rounded-inner-panel bg-white border border-rule p-3 sm:p-4 space-y-3.5 shadow-culture-card">
        <h2 className="text-base font-semibold text-ink">Payment Method</h2>

        <div className="grid grid-cols-2 gap-2.5">
          {[
            { id: 'momo', label: 'Mobile Money', Icon: Smartphone },
            { id: 'card', label: 'Card', Icon: CreditCard },
          ].map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => onPaymentMethodChange(id)}
              aria-pressed={paymentMethod === id}
              className={`flex items-center justify-center gap-2 h-12 px-3 rounded-inner-panel border text-sm font-medium transition-all ${
                paymentMethod === id
                  ? 'bg-forest text-white border-forest'
                  : 'bg-paper text-ink border-rule hover:border-sage'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        <p className="flex items-start gap-2 text-xs text-muted leading-relaxed">
          <Lock className="w-3.5 h-3.5 mt-0.5 shrink-0 text-active-green" />
          <span>
            {paymentMethod === 'momo'
              ? 'You will choose your network (MTN, Telecel, AirtelTigo) and approve the prompt on Paystack’s secure checkout.'
              : 'You will enter your card details on Paystack’s secure checkout. We never see or store your card.'}
          </span>
        </p>
      </section>

      {/* Pay CTA */}
      <div>
        <button
          type="submit"
          disabled={submitting}
          className="w-full h-12 rounded-action bg-neon hover:bg-neon-hover disabled:opacity-60 disabled:cursor-wait text-ink font-medium text-base tracking-[-0.001em] transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-neon/60 flex items-center justify-center gap-2"
        >
          <span>
            {submitting
              ? 'Opening secure checkout…'
              : `Pay ${event.currency} ${total.toFixed(2)}`}
          </span>
        </button>
      </div>
    </form>
  );
}
