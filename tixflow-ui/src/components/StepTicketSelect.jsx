import { Calendar, MapPin, Minus, Plus, ArrowRight, Sparkles } from 'lucide-react';
import { useSiteImages } from '../lib/siteImages';

export default function StepTicketSelect({
  event,
  tiers,
  quantities,
  onUpdateQuantity,
  subtotal,
  totalTickets,
  onProceed,
  salesOpen = true,
  reconciliationEnabled,
  onRecoverPass,
}) {
  const images = useSiteImages();
  return (
    <div className="pb-28 space-y-5">
      {/* Event Hero Banner */}
      <section className="relative overflow-hidden rounded-outer-shell bg-forest text-white min-h-[320px] flex flex-col justify-end p-6 shadow-culture-card">
        {/* Background Photo */}
        <img
          src={images.hero}
          crossOrigin="anonymous"
          alt={event.title}
          className="absolute inset-0 w-full h-full object-cover object-top"
        />

        {/* Blended Forest Gradient Scrim */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'linear-gradient(180deg, rgba(18, 35, 20, 0.22) 0%, rgba(18, 35, 20, 0.65) 52%, rgba(18, 35, 20, 0.94) 100%)',
          }}
        />

        <div className="relative z-10 space-y-3 pt-28">
          <div className="space-y-1.5">
            <h1 className="font-display text-4xl leading-[0.95] tracking-tight uppercase text-white">
              {event.title}
            </h1>
            <p className="font-serif italic text-lg text-sage">
              {event.subtitle}
            </p>
          </div>

          <div className="pt-2 flex flex-col gap-2 text-sm text-mint/90">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-neon shrink-0" />
              <span>{event.date}</span>
            </div>
            <div className="flex items-center gap-2">
              <MapPin className="w-4 h-4 text-neon shrink-0" />
              <span>{event.venue}</span>
            </div>
          </div>
        </div>

        {reconciliationEnabled && (
          <div className="rounded-inner-panel bg-mint/70 border border-active-green/30 px-3.5 py-2.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-2.5 h-2.5 rounded-full bg-active-green animate-pulse shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-ink truncate">
                  Pass Recovery Available
                </p>
                <p className="text-[11px] text-body/80 truncate">
                  Can&apos;t find your ticket? We&apos;ll email it to you
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onRecoverPass}
              className="px-3 py-1.5 rounded-full bg-forest text-neon text-xs font-semibold hover:bg-moss transition-colors shrink-0"
            >
              Recover Pass
            </button>
          </div>
        )}
      </section>

      {/* Ticket Tiers */}
      <section className="space-y-3" aria-label="Ticket tiers">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-base font-semibold text-ink tracking-tight">
            Select Tickets
          </h2>
          <span className="text-xs font-medium text-muted">
            Instant QR Pass · {event.currency}
          </span>
        </div>

        {!salesOpen && (
          <div
            role="status"
            className="rounded-inner-panel bg-forest text-white px-4 py-3 text-sm"
          >
            <p className="font-semibold">Ticket sales are closed</p>
            <p className="text-xs text-mint/90 mt-0.5">
              Already bought? Your passes still work. Use Recover Pass below if you can&apos;t find them.
            </p>
          </div>
        )}

        <div className="space-y-3">
          {tiers.map((tier) => {
            const qty = quantities[tier.id] || 0;
            const isSelected = qty > 0 && !tier.soldOut;

            return (
              <div
                key={tier.id}
                className={`rounded-inner-panel p-4 transition-all border ${
                  tier.soldOut
                    ? 'bg-paper/80 border-rule opacity-70'
                    : isSelected
                    ? 'bg-white border-active-green ring-2 ring-neon/50 shadow-culture-card'
                    : 'bg-white border-rule hover:border-sage shadow-culture-card'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-base font-semibold text-ink">
                        {tier.name}
                      </h3>
                      {tier.soldOut && (
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold uppercase tracking-wide bg-rule text-muted">
                          Sold Out
                        </span>
                      )}
                      {tier.id === 'vip' && !tier.soldOut && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-mint text-active-green">
                          <Sparkles className="w-3 h-3" />
                          Best View
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-body/80 leading-snug">
                      {tier.description}
                    </p>
                    <p className="pt-1 text-lg font-bold text-ink">
                      {event.currency} {tier.price.toFixed(2)}
                    </p>
                  </div>

                  {/* Stepper Controls */}
                  <div className="flex items-center gap-2 shrink-0 pt-1">
                    <button
                      type="button"
                      disabled={tier.soldOut || !salesOpen || qty === 0}
                      onClick={() => onUpdateQuantity(tier.id, -1)}
                      aria-label={`Decrease ${tier.name} quantity`}
                      className="w-11 h-11 rounded-full border border-rule bg-paper flex items-center justify-center text-ink hover:bg-mint disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <span
                      className="w-6 text-center font-semibold text-base text-ink tabular-nums"
                      aria-label={`${tier.name} quantity`}
                    >
                      {qty}
                    </span>
                    <button
                      type="button"
                      disabled={tier.soldOut || !salesOpen}
                      onClick={() => onUpdateQuantity(tier.id, 1)}
                      aria-label={`Increase ${tier.name} quantity`}
                      className="w-11 h-11 rounded-full bg-forest text-white flex items-center justify-center hover:bg-moss disabled:bg-rule disabled:text-muted disabled:cursor-not-allowed transition-colors"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {reconciliationEnabled && (
          <div className="rounded-inner-panel bg-mint/70 border border-active-green/30 px-3.5 py-2.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-2.5 h-2.5 rounded-full bg-active-green animate-pulse shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-ink truncate">
                  Pass Recovery Available
                </p>
                <p className="text-[11px] text-body/80 truncate">
                  Can&apos;t find your ticket? We&apos;ll email it to you
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onRecoverPass}
              className="px-3 py-1.5 rounded-full bg-forest text-neon text-xs font-semibold hover:bg-moss transition-colors shrink-0"
            >
              Recover Pass
            </button>
          </div>
        )}
      </section>

      {/* Sticky Bottom Checkout Bar */}
      <div className="fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-rule">
        <div className="w-full max-w-lg mx-auto px-3 sm:px-4 py-3 flex items-center justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-muted">
              {!salesOpen
                ? 'Ticket sales are closed'
                : totalTickets === 0
                  ? 'No tickets selected'
                  : `${totalTickets} ${totalTickets === 1 ? 'ticket' : 'tickets'} selected`}
            </p>
            <p className="text-lg font-bold text-ink tabular-nums">
              {event.currency} {(salesOpen ? subtotal : 0).toFixed(2)}
            </p>
          </div>

          <button
            type="button"
            onClick={onProceed}
            disabled={!salesOpen}
            className="inline-flex items-center justify-center gap-2 h-12 px-6 rounded-action bg-neon hover:bg-neon-hover disabled:bg-rule disabled:text-muted disabled:cursor-not-allowed text-ink font-medium text-base tracking-[-0.001em] transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-neon/60 shrink-0"
          >
            <span>{salesOpen ? 'Get Tickets' : 'Sales closed'}</span>
            {salesOpen && <ArrowRight className="w-4 h-4" />}
          </button>
        </div>
      </div>
    </div>
  );
}

