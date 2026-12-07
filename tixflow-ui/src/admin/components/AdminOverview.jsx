import { useState, useMemo } from 'react';
import {
  Banknote,
  Ticket,
  UserCheck,
  Users,
  Search,
  CheckCircle2,
} from 'lucide-react';

const money = (n) =>
  (n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function ChannelCard({ title, stats, currency, share, extra }) {
  return (
    <div className="rounded-inner-panel bg-paper border border-rule p-3 space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold text-ink">{title}</span>
        <span className="text-xs font-semibold text-active-green tabular-nums">{share}%</span>
      </div>
      <p className="text-xl font-bold text-ink tabular-nums">
        {currency} {money(stats?.collected)}
      </p>
      <p className="text-xs text-muted">
        {stats?.paidOrders || 0} paid {stats?.paidOrders === 1 ? 'order' : 'orders'} ·{' '}
        {stats?.tickets || 0} {stats?.tickets === 1 ? 'ticket' : 'tickets'}
        {extra ? ` · ${extra}` : ''}
      </p>
      <div className="h-1.5 w-full rounded-full bg-white border border-rule overflow-hidden">
        <div className="h-full bg-neon rounded-full" style={{ width: `${share}%` }} />
      </div>
    </div>
  );
}

export default function AdminOverview({ event, tiers, passRecords, revenue, channels }) {
  const ticketTotal = (channels?.web?.tickets || 0) + (channels?.telegram?.tickets || 0);
  const shareOf = (stats) => (ticketTotal ? Math.round(((stats?.tickets || 0) / ticketTotal) * 100) : 0);
  const [query, setQuery] = useState('');

  const metrics = useMemo(() => {
    const totalSold = tiers.reduce((sum, t) => sum + (t.sold || 0), 0);
    const totalCapacity = tiers.reduce((sum, t) => sum + (t.capacity || 0), 0);
    const checkedInCount = passRecords.filter((p) => p.checkedIn).length;
    const memberCount = passRecords.filter(
      (p) => p.membership === 'member'
    ).length;

    return {
      totalSold,
      totalCapacity,
      checkedInCount,
      memberCount,
      sellThroughPct:
        totalCapacity > 0 ? Math.round((totalSold / totalCapacity) * 100) : 0,
    };
  }, [tiers, passRecords]);

  const filteredPasses = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return passRecords;
    return passRecords.filter(
      (p) =>
        p.attendee.toLowerCase().includes(q) ||
        p.refCode.toLowerCase().includes(q) ||
        p.tierName.toLowerCase().includes(q)
    );
  }, [passRecords, query]);

  return (
    <div className="space-y-5">
      {/* KPI Grid */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-inner-panel bg-forest text-white p-4 space-y-2 shadow-culture-card">
          <div className="flex items-center justify-between text-mint/80">
            <span className="text-xs font-medium uppercase tracking-wide">
              Total Revenue
            </span>
            <Banknote className="w-4 h-4 text-neon" />
          </div>
          <p className="text-2xl font-bold tabular-nums">
            {event.currency} {money(revenue?.totalCollected)}
          </p>
          <p className="text-xs text-sage">
            Tickets {money(revenue?.ticketSales)} + fees {money(revenue?.serviceFees)} ·{' '}
            {revenue?.paidOrders || 0} paid {revenue?.paidOrders === 1 ? 'order' : 'orders'}
          </p>
        </div>

        <div className="rounded-inner-panel bg-white border border-rule p-4 space-y-2 shadow-culture-card">
          <div className="flex items-center justify-between text-muted">
            <span className="text-xs font-medium uppercase tracking-wide">
              Tickets Sold
            </span>
            <Ticket className="w-4 h-4 text-active-green" />
          </div>
          <p className="text-2xl font-bold text-ink tabular-nums">
            {metrics.totalSold}{' '}
            <span className="text-sm font-normal text-muted">
              / {metrics.totalCapacity}
            </span>
          </p>
          <p className="text-xs text-active-green font-medium">
            {metrics.sellThroughPct}% capacity filled
          </p>
        </div>

        <div className="rounded-inner-panel bg-white border border-rule p-4 space-y-2 shadow-culture-card">
          <div className="flex items-center justify-between text-muted">
            <span className="text-xs font-medium uppercase tracking-wide">
              Checked In
            </span>
            <UserCheck className="w-4 h-4 text-active-green" />
          </div>
          <p className="text-2xl font-bold text-ink tabular-nums">
            {metrics.checkedInCount}{' '}
            <span className="text-sm font-normal text-muted">
              / {passRecords.length}
            </span>
          </p>
          <p className="text-xs text-muted">Live gate arrivals</p>
        </div>

        <div className="rounded-inner-panel bg-white border border-rule p-4 space-y-2 shadow-culture-card">
          <div className="flex items-center justify-between text-muted">
            <span className="text-xs font-medium uppercase tracking-wide">
              Members
            </span>
            <Users className="w-4 h-4 text-active-green" />
          </div>
          <p className="text-2xl font-bold text-ink tabular-nums">
            {metrics.memberCount}{' '}
            <span className="text-sm font-normal text-muted">
              / {passRecords.length}
            </span>
          </p>
          <p className="text-xs text-muted">
            {passRecords.length - metrics.memberCount} non-member guests
          </p>
        </div>
      </section>

      {/* Sales by channel: website vs Telegram bot */}
      <section className="rounded-inner-panel bg-white border border-rule p-4 space-y-3 shadow-culture-card">
        <div>
          <h2 className="text-base font-semibold text-ink">Sales by channel</h2>
          <p className="text-xs text-muted">Where buyers paid: the ticket website or the Telegram bot</p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <ChannelCard
            title="Website"
            stats={channels?.web}
            currency={event.currency}
            share={shareOf(channels?.web)}
          />
          <ChannelCard
            title="Telegram bot"
            stats={channels?.telegram}
            currency={event.currency}
            share={shareOf(channels?.telegram)}
            extra={`${channels?.telegram?.botUsers || 0} bot ${channels?.telegram?.botUsers === 1 ? 'user' : 'users'}`}
          />
        </div>
      </section>

      {/* Tier Sales Breakdown */}
      <section className="rounded-inner-panel bg-white border border-rule p-4 space-y-4 shadow-culture-card">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-ink">Sales by Tier</h2>
          <span className="text-xs text-muted">{event.venue}</span>
        </div>

        <div className="space-y-3.5">
          {tiers.map((tier) => {
            const pct =
              tier.capacity > 0
                ? Math.min(100, Math.round((tier.sold / tier.capacity) * 100))
                : 0;
            return (
              <div key={tier.id} className="space-y-1.5">
                <div className="flex items-center justify-between text-sm">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-ink">{tier.name}</span>
                    {tier.soldOut && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase bg-rule text-muted">
                        Sold Out
                      </span>
                    )}
                  </div>
                  <span className="text-xs font-medium text-muted tabular-nums">
                    {tier.sold} / {tier.capacity} · {event.currency}{' '}
                    {money(tier.revenue)}
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-paper overflow-hidden border border-rule">
                  <div
                    className="h-full rounded-full bg-neon transition-all"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Guest Passes & Check-In Status */}
      <section className="rounded-inner-panel bg-white border border-rule p-4 space-y-3.5 shadow-culture-card">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-ink">
            Issued Passes ({filteredPasses.length})
          </h2>

          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name or #TK-..."
              className="w-full h-10 pl-9 pr-3 rounded-[6px] bg-paper/60 border border-input-edge text-base sm:text-sm text-ink focus:outline-none focus:border-active-green"
            />
          </div>
        </div>

        <div className="divide-y divide-rule">
          {filteredPasses.map((pass) => (
            <div
              key={pass.refCode}
              className="py-3 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono text-xs font-semibold text-ink bg-paper px-2 py-0.5 rounded">
                    {pass.refCode}
                  </span>
                  <span className="font-semibold text-sm text-ink truncate">
                    {pass.attendee}
                  </span>
                </div>
                <p className="text-xs text-muted mt-0.5">
                  {pass.tierName} ·{' '}
                  {pass.membership === 'member' ? 'Member' : 'Non-Member'} ·{' '}
                  {pass.paymentMethod}
                  {pass.channel === 'telegram' ? ' · via Telegram' : ''}
                </p>
              </div>

              {pass.checkedIn && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-mint text-active-green text-xs font-semibold shrink-0">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>
                    {pass.checkedInAt || 'In'}
                    {pass.checkedInBy ? ` · ${pass.checkedInBy}` : ''}
                  </span>
                </span>
              )}
            </div>
          ))}

          {filteredPasses.length === 0 && (
            <p className="py-6 text-center text-sm text-muted">
              No passes match &ldquo;{query}&rdquo;.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}

