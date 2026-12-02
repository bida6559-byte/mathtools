import { useState, useMemo } from 'react';
import {
  Search,
  Phone,
  Mail,
  CreditCard,
  CheckCircle2,
  Clock,
  Ticket,
} from 'lucide-react';

export default function AdminBuyers({ event, passRecords }) {
  const [query, setQuery] = useState('');
  const [memberFilter, setMemberFilter] = useState('all');

  const filteredBuyers = useMemo(() => {
    const q = query.trim().toLowerCase();
    return passRecords.filter((record) => {
      if (memberFilter !== 'all' && record.membership !== memberFilter) {
        return false;
      }
      if (!q) return true;
      return (
        record.attendee.toLowerCase().includes(q) ||
        record.phone.toLowerCase().includes(q) ||
        (record.email || '').toLowerCase().includes(q) ||
        record.refCode.toLowerCase().includes(q) ||
        record.tierName.toLowerCase().includes(q)
      );
    });
  }, [passRecords, query, memberFilter]);

  return (
    <div className="space-y-4">
      {/* Search & Filter Bar */}
      <section className="rounded-inner-panel bg-white border border-rule p-3.5 sm:p-4 space-y-3 shadow-culture-card">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-ink">
              Ticket Buyers ({filteredBuyers.length})
            </h2>
            <p className="text-xs text-muted">
              Full contact, membership, and payment details for all purchases
            </p>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, phone, email..."
              className="w-full h-10 pl-9 pr-3 rounded-[6px] bg-paper/60 border border-input-edge text-base sm:text-sm text-ink focus:outline-none focus:border-active-green"
            />
          </div>
        </div>

        {/* Membership Filter Pills */}
        <div className="flex items-center gap-2 flex-wrap">
          {[
            { id: 'all', label: 'All Buyers' },
            { id: 'member', label: 'Members' },
            { id: 'non-member', label: 'Non-Members' },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setMemberFilter(opt.id)}
              className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                memberFilter === opt.id
                  ? 'bg-forest text-white border-forest'
                  : 'bg-paper text-ink border-rule hover:border-sage'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </section>

      {/* Buyer Detail Cards */}
      <section className="space-y-3">
        {filteredBuyers.map((buyer) => (
          <article
            key={buyer.refCode}
            className="rounded-inner-panel bg-white border border-rule p-4 space-y-3 shadow-culture-card"
          >
            {/* Top Row: Name, Ref Code & Check-In Badge */}
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-base font-bold text-ink truncate">
                    {buyer.attendee}
                  </h3>
                  <span className="font-mono text-xs font-semibold text-ink bg-paper border border-rule px-2 py-0.5 rounded">
                    {buyer.refCode}
                  </span>
                </div>

                <div className="flex items-center gap-2 mt-1 flex-wrap">
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                      buyer.membership === 'member'
                        ? 'bg-mint text-active-green'
                        : 'bg-paper text-muted border border-rule'
                    }`}
                  >
                    {buyer.membership === 'member' ? 'Member' : 'Non-Member'}
                  </span>
                  {buyer.purchasedAt && (
                    <span className="text-xs text-muted">
                      Purchased {buyer.purchasedAt}
                    </span>
                  )}
                </div>
              </div>

              {buyer.checkedIn ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-mint text-active-green text-xs font-semibold shrink-0">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{buyer.checkedInAt || 'Checked In'}</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-paper border border-rule text-muted text-xs font-medium shrink-0">
                  <Clock className="w-3.5 h-3.5" />
                  <span>Pending</span>
                </span>
              )}
            </div>

            {/* Contact & Payment Details Grid */}
            <div className="pt-2.5 border-t border-rule grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              <div className="flex items-center gap-2 text-body min-w-0">
                <Phone className="w-3.5 h-3.5 text-active-green shrink-0" />
                <span className="truncate font-medium">{buyer.phone}</span>
              </div>

              <div className="flex items-center gap-2 text-body min-w-0">
                <Mail className="w-3.5 h-3.5 text-active-green shrink-0" />
                <span className="truncate">
                  {buyer.email || 'No email provided'}
                </span>
              </div>

              <div className="flex items-center gap-2 text-body min-w-0">
                <CreditCard className="w-3.5 h-3.5 text-active-green shrink-0" />
                <span className="truncate">{buyer.paymentMethod}</span>
              </div>
            </div>

            {/* Ticket Tier & Price Footer */}
            <div className="pt-2 border-t border-rule/70 flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
                <Ticket className="w-3.5 h-3.5 text-active-green" />
                <span>{buyer.tierName}</span>
              </span>
              <span className="font-bold text-ink tabular-nums">
                {event.currency} {Number(buyer.price || 0).toFixed(2)}
              </span>
            </div>
          </article>
        ))}

        {filteredBuyers.length === 0 && (
          <div className="rounded-inner-panel bg-white border border-rule p-8 text-center text-sm text-muted">
            No buyers match your current search or filter.
          </div>
        )}
      </section>
    </div>
  );
}

