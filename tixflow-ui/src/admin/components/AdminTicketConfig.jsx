import { useState } from 'react';
import { Plus, RotateCcw, Save, Trash2 } from 'lucide-react';

export default function AdminTicketConfig({
  event,
  onUpdateEvent,
  tiers,
  onUpdateTier,
  onAddTier,
  onDeleteTier,
  onSave,
  saving,
  onDiscard,
  reconciliationEnabled,
  onToggleReconciliation,
}) {
  const [newTier, setNewTier] = useState({
    name: '',
    price: '',
    capacity: '',
    description: '',
  });

  const handleAddTier = (e) => {
    e.preventDefault();
    if (!newTier.name.trim() || !newTier.price || !newTier.capacity) return;

    onAddTier({
      name: newTier.name.trim(),
      price: Number(newTier.price),
      capacity: Number(newTier.capacity),
      ...(newTier.description.trim() ? { description: newTier.description.trim() } : {}),
    });

    setNewTier({ name: '', price: '', capacity: '', description: '' });
  };

  return (
    <div className="space-y-5">
      {/* Dynamic Feature Toggle: Ticket Reconciliation */}
      <section className="rounded-inner-panel bg-white border border-rule p-4 flex items-center justify-between gap-4 shadow-culture-card">
        <div>
          <h2 className="text-base font-semibold text-ink">
            Ticket Reconciliation (Pass Recovery)
          </h2>
          <p className="text-xs text-muted mt-0.5">
            Allow attendees to recover lost tickets via an emailed one-time code
            on the public page
          </p>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={reconciliationEnabled}
          onClick={() => onToggleReconciliation(!reconciliationEnabled)}
          className={`px-4 py-2 rounded-full text-xs font-semibold transition-colors shrink-0 ${
            reconciliationEnabled
              ? 'bg-neon text-ink'
              : 'bg-paper border border-rule text-muted'
          }`}
        >
          {reconciliationEnabled ? 'Enabled' : 'Disabled'}
        </button>
      </section>

      {/* Event Settings */}
      <section className="rounded-inner-panel bg-white border border-rule p-4 space-y-4 shadow-culture-card">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-ink">Event Details</h2>
          <button
            type="button"
            onClick={onDiscard}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted hover:text-ink transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Discard Changes</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-muted mb-1">
              Event Title
            </label>
            <input
              type="text"
              value={event.title}
              onChange={(e) =>
                onUpdateEvent({ ...event, title: e.target.value })
              }
              className="w-full h-11 px-3 rounded-[6px] bg-white border border-input-edge text-base text-ink focus:outline-none focus:border-active-green"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-muted mb-1">
              Date &amp; Time
            </label>
            <input
              type="text"
              value={event.date}
              onChange={(e) =>
                onUpdateEvent({ ...event, date: e.target.value })
              }
              className="w-full h-11 px-3 rounded-[6px] bg-white border border-input-edge text-base text-ink focus:outline-none focus:border-active-green"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-muted mb-1">
              Venue / Location
            </label>
            <input
              type="text"
              value={event.venue}
              onChange={(e) =>
                onUpdateEvent({ ...event, venue: e.target.value })
              }
              className="w-full h-11 px-3 rounded-[6px] bg-white border border-input-edge text-base text-ink focus:outline-none focus:border-active-green"
            />
          </div>
        </div>
      </section>

      {/* Existing Ticket Tiers */}
      <section className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-base font-semibold text-ink">
            Configure Ticket Tiers
          </h2>
          <button
            type="button"
            onClick={onSave}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-forest text-white text-xs font-medium hover:bg-moss disabled:opacity-60 transition-colors"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving…' : 'Save Changes'}</span>
          </button>
        </div>

        {tiers.map((tier) => (
          <div
            key={tier.id}
            className="rounded-inner-panel bg-white border border-rule p-4 space-y-3 shadow-culture-card"
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-ink">
                  {tier.name}
                </h3>
                <p className="text-xs text-muted">
                  {tier.sold} sold of {tier.capacity}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateTier(tier.id, { soldOut: !tier.soldOut })
                  }
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                    tier.soldOut
                      ? 'bg-rule text-muted hover:bg-sage/40'
                      : 'bg-mint text-active-green hover:bg-award-pill'
                  }`}
                >
                  {tier.soldOut ? 'Sold Out' : 'On Sale'}
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteTier(tier)}
                  disabled={tier.sold > 0}
                  aria-label={`Delete ${tier.name}`}
                  title={
                    tier.sold > 0
                      ? 'Tiers with sales cannot be deleted. Mark them Sold Out instead.'
                      : 'Delete this tier'
                  }
                  className="w-8 h-8 rounded-full inline-flex items-center justify-center text-muted hover:text-red-700 hover:bg-red-50 disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-muted disabled:cursor-not-allowed transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-muted mb-1">
                  Price ({event.currency})
                </label>
                <input
                  type="number"
                  min="0"
                  value={tier.price}
                  onChange={(e) =>
                    onUpdateTier(tier.id, { price: Number(e.target.value) })
                  }
                  className="w-full h-11 px-3 rounded-[6px] bg-white border border-input-edge text-base text-ink focus:outline-none focus:border-active-green"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-muted mb-1">
                  Capacity
                </label>
                <input
                  type="number"
                  min="1"
                  value={tier.capacity}
                  onChange={(e) =>
                    onUpdateTier(tier.id, { capacity: Number(e.target.value) })
                  }
                  className="w-full h-11 px-3 rounded-[6px] bg-white border border-input-edge text-base text-ink focus:outline-none focus:border-active-green"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-muted mb-1">
                Description
              </label>
              <input
                type="text"
                value={tier.description}
                onChange={(e) =>
                  onUpdateTier(tier.id, { description: e.target.value })
                }
                className="w-full h-11 px-3 rounded-[6px] bg-white border border-input-edge text-base text-ink focus:outline-none focus:border-active-green"
              />
            </div>
          </div>
        ))}
      </section>

      {/* Add New Tier */}
      <form
        onSubmit={handleAddTier}
        className="rounded-inner-panel bg-white border border-rule p-4 space-y-3 shadow-culture-card"
      >
        <h3 className="text-base font-semibold text-ink">Add Ticket Tier</h3>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="text"
            required
            placeholder="Tier Name (e.g. Table of 5)"
            value={newTier.name}
            onChange={(e) => setNewTier({ ...newTier, name: e.target.value })}
            className="w-full h-11 px-3 rounded-[6px] bg-white border border-input-edge text-base text-ink focus:outline-none focus:border-active-green"
          />
          <input
            type="number"
            required
            min="0"
            placeholder={`Price (${event.currency})`}
            value={newTier.price}
            onChange={(e) => setNewTier({ ...newTier, price: e.target.value })}
            className="w-full h-11 px-3 rounded-[6px] bg-white border border-input-edge text-base text-ink focus:outline-none focus:border-active-green"
          />
          <input
            type="number"
            required
            min="1"
            placeholder="Capacity"
            value={newTier.capacity}
            onChange={(e) =>
              setNewTier({ ...newTier, capacity: e.target.value })
            }
            className="w-full h-11 px-3 rounded-[6px] bg-white border border-input-edge text-base text-ink focus:outline-none focus:border-active-green"
          />
        </div>

        <input
          type="text"
          placeholder="Short description (optional)"
          value={newTier.description}
          onChange={(e) =>
            setNewTier({ ...newTier, description: e.target.value })
          }
          className="w-full h-11 px-3 rounded-[6px] bg-white border border-input-edge text-base text-ink focus:outline-none focus:border-active-green"
        />

        <button
          type="submit"
          className="w-full sm:w-auto h-11 px-5 rounded-action bg-neon hover:bg-neon-hover text-ink font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors"
        >
          <Plus className="w-4 h-4" />
          <span>Add Ticket Tier</span>
        </button>
      </form>
    </div>
  );
}

