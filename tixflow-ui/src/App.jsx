import { useState, useCallback, useEffect } from 'react';
import { useReservationTimer } from './hooks/useReservationTimer';
import { useOrderStatus } from './hooks/useOrderStatus';
import TopNavbar from './components/TopNavbar';
import ToastBanner from './components/ToastBanner';
import StepTicketSelect from './components/StepTicketSelect';
import StepExpressCheckout from './components/StepExpressCheckout';
import StepUssdProcessing from './components/StepUssdProcessing';
import StepDigitalPass from './components/StepDigitalPass';
import StepTicketReconcile from './components/StepTicketReconcile';
import { firebaseConfigured, isRecoveryLink } from './lib/firebase';
import { trackPageView, trackClick } from './utils/analyticsTracker';
import { createOrder, fetchCatalog } from './lib/api';

const EMPTY_BUYER = {
  fullName: '',
  phone: '',
  email: '',
  membership: 'member',
};

/** Paystack sends buyers back to `/?trxref=...&reference=...`. */
function readReturnReference() {
  const params = new URLSearchParams(window.location.search);
  return params.get('reference') || params.get('trxref') || null;
}

function clearReturnParams() {
  const url = new URL(window.location.href);
  url.searchParams.delete('reference');
  url.searchParams.delete('trxref');
  window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
}

export default function App() {
  const [catalog, setCatalog] = useState(null);
  const [catalogError, setCatalogError] = useState('');
  const [returnReference, setReturnReference] = useState(readReturnReference);
  const [step, setStep] = useState(() => {
    if (readReturnReference()) return 3; // back from Paystack
    if (isRecoveryLink()) return 'reconcile'; // opened a pass-recovery email link
    return 1;
  });
  const [quantities, setQuantities] = useState({});
  const [buyer, setBuyer] = useState(EMPTY_BUYER);
  const [paymentMethod, setPaymentMethod] = useState('momo');
  const [submitting, setSubmitting] = useState(false);
  const [issuedPasses, setIssuedPasses] = useState([]);
  const [toast, setToast] = useState(null);

  const showToast = useCallback((message, type = 'info') => {
    setToast({ message, type, id: Date.now() });
  }, []);

  const loadCatalog = useCallback(async () => {
    try {
      const data = await fetchCatalog();
      setCatalog(data);
      setCatalogError('');
      return data;
    } catch (err) {
      setCatalogError(err.message);
      return null;
    }
  }, []);

  useEffect(() => {
    loadCatalog().then((data) => {
      if (!data) return;
      setQuantities((prev) => {
        if (Object.keys(prev).length) return prev;
        const firstOnSale = data.tiers.find((t) => !t.soldOut);
        return firstOnSale ? { [firstOnSale.id]: 1 } : {};
      });
    });

    // Picks up admin changes (prices, sold-out, recovery toggle) when the tab regains focus.
    const onFocus = () => loadCatalog();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [loadCatalog]);

  useEffect(() => {
    trackPageView(step);
  }, [step]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  const tiers = catalog?.tiers ?? [];
  const event = catalog?.event;
  const maxPerOrder = catalog?.maxTicketsPerOrder ?? 10;

  // Display-only estimate; the server recomputes the real amount it charges.
  const totalTickets = Object.values(quantities).reduce((sum, n) => sum + (n || 0), 0);
  const subtotal = tiers.reduce((sum, t) => sum + (quantities[t.id] || 0) * t.price, 0);
  const serviceFee = Math.round(subtotal * (catalog?.serviceFeeRate ?? 0) * 100) / 100;
  const total = subtotal + serviceFee;

  const handleUpdateQuantity = (tierId, delta) => {
    trackClick('Ticket Stepper (+/-)');
    const tier = tiers.find((t) => t.id === tierId);
    if (!tier || tier.soldOut) return;
    const current = quantities[tierId] || 0;
    const othersTotal = totalTickets - current;
    const max = Math.min(tier.available, maxPerOrder - othersTotal);
    const next = Math.max(0, Math.min(max, current + delta));
    if (delta > 0 && next === current) {
      showToast(
        tier.available <= current
          ? `Only ${tier.available} ${tier.name} ticket(s) left.`
          : `Maximum ${maxPerOrder} tickets per order.`,
        'error'
      );
      return;
    }
    setQuantities({ ...quantities, [tierId]: next });
  };

  const handleProceedToCheckout = () => {
    trackClick('Get Tickets CTA');
    if (totalTickets === 0) {
      showToast('Please select at least 1 ticket to continue', 'error');
      return;
    }
    setStep(2);
  };

  const handleTimerExpire = useCallback(() => {
    setStep(1);
    showToast('Reservation session expired. Please select tickets again.', 'error');
  }, [showToast]);

  const { formatted: timerFormatted } = useReservationTimer(step === 2, 480, handleTimerExpire);

  const handlePaid = useCallback(
    (order) => {
      setIssuedPasses(order.passes);
      setReturnReference(null);
      clearReturnParams();
      setStep(4);
      showToast('Payment confirmed — your passes are ready!', 'success');
    },
    [showToast]
  );

  const handlePaymentFailed = useCallback(
    (order) => {
      setReturnReference(null);
      clearReturnParams();
      setStep(1);
      showToast(
        order
          ? 'Payment was not completed. Please try again.'
          : 'We could not find that order. Please start again.',
        'error'
      );
      loadCatalog();
    },
    [showToast, loadCatalog]
  );

  const {
    order: pendingOrder,
    timedOut,
    checkNow,
  } = useOrderStatus(step === 3 ? returnReference : null, {
    onPaid: handlePaid,
    onFailed: handlePaymentFailed,
  });

  const handleSubmitPayment = async () => {
    trackClick('Pay Now Button');
    if (!buyer.fullName.trim() || !buyer.phone.trim() || !buyer.email.trim()) {
      showToast('Please complete all attendee details.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      const order = await createOrder({ items: quantities, buyer, paymentMethod });
      // Leave for Paystack's secure checkout; Paystack brings the buyer back with ?reference=
      window.location.assign(order.authorizationUrl);
    } catch (err) {
      setSubmitting(false);
      showToast(err.message, 'error');
      if (err.status === 409) {
        await loadCatalog();
        setStep(1);
      }
    }
  };

  const handleBack = () => {
    if (step === 2 || step === 'reconcile') setStep(1);
    if (step === 3) {
      setReturnReference(null);
      clearReturnParams();
      setStep(1);
    }
  };

  const handleResetOrder = () => {
    setQuantities({});
    setIssuedPasses([]);
    setStep(1);
    loadCatalog();
  };

  let content;
  if (!catalog) {
    content = (
      <div className="py-16 text-center space-y-4 font-details">
        {catalogError ? (
          <>
            <p className="text-sm text-body">{catalogError}</p>
            <button
              type="button"
              onClick={loadCatalog}
              className="h-11 px-5 rounded-action bg-neon hover:bg-neon-hover text-ink font-semibold text-sm"
            >
              Try again
            </button>
          </>
        ) : (
          <p className="text-sm text-muted">Loading tickets…</p>
        )}
      </div>
    );
  } else {
    content = (
      <>
        {step === 1 && (
          <StepTicketSelect
            event={event}
            tiers={tiers}
            quantities={quantities}
            onUpdateQuantity={handleUpdateQuantity}
            subtotal={subtotal}
            totalTickets={totalTickets}
            onProceed={handleProceedToCheckout}
            reconciliationEnabled={catalog.reconciliationEnabled && firebaseConfigured}
            onRecoverPass={() => {
              trackClick('Ticket Reconciliation Link');
              setStep('reconcile');
            }}
          />
        )}

        {step === 'reconcile' && (
          <StepTicketReconcile
            onPassesRecovered={(passes) => {
              setIssuedPasses(passes);
              setStep(4);
            }}
            onNotify={showToast}
            onBack={() => setStep(1)}
          />
        )}

        {step === 2 && (
          <StepExpressCheckout
            event={event}
            tiers={tiers}
            quantities={quantities}
            subtotal={subtotal}
            serviceFee={serviceFee}
            serviceFeeRate={catalog.serviceFeeRate}
            total={total}
            timerFormatted={timerFormatted}
            buyer={buyer}
            onBuyerChange={setBuyer}
            paymentMethod={paymentMethod}
            onPaymentMethodChange={(method) => {
              trackClick('Payment Method Switch');
              setPaymentMethod(method);
            }}
            submitting={submitting}
            onSubmitPayment={handleSubmitPayment}
          />
        )}

        {step === 3 && (
          <StepUssdProcessing
            order={pendingOrder}
            currency={event.currency}
            timedOut={timedOut}
            onCheckNow={checkNow}
            onCancel={handleBack}
          />
        )}

        {step === 4 && (
          <StepDigitalPass
            event={event}
            issuedPasses={issuedPasses}
            onDownloadComplete={(refCode, result) => {
              trackClick('Download Pass PNG');
              showToast(
                result === 'shared'
                  ? `Pass ${refCode} ready — choose "Save Image" to keep it in Photos`
                  : `Saved pass ${refCode} to your downloads`,
                'success'
              );
            }}
            onDownloadError={(message) => showToast(message, 'error')}
            onResetOrder={handleResetOrder}
          />
        )}
      </>
    );
  }

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-paper text-ink flex flex-col">
      <TopNavbar step={step} onBack={handleBack} />

      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />

      <main className="flex-1 w-full max-w-lg mx-auto px-2.5 sm:px-4 pt-3 sm:pt-5">
        {content}
      </main>
    </div>
  );
}
