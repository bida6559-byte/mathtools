import { useState, useCallback, useEffect, useRef } from 'react';
import { Ticket, WifiOff } from 'lucide-react';
import { useReservationTimer } from './hooks/useReservationTimer';
import { useOrderStatus } from './hooks/useOrderStatus';
import TopNavbar from './components/TopNavbar';
import SplashScreen from './components/SplashScreen';
import ToastBanner from './components/ToastBanner';
import StepTicketSelect from './components/StepTicketSelect';
import StepExpressCheckout from './components/StepExpressCheckout';
import StepUssdProcessing from './components/StepUssdProcessing';
import StepDigitalPass from './components/StepDigitalPass';
import StepTicketReconcile from './components/StepTicketReconcile';
import { isRecoveryLink } from './lib/firebase';
import { trackPageView, trackClick } from './utils/analyticsTracker';
import { cancelOrder, createOrder } from './lib/api';
import { refreshCatalog, useCatalogSync } from './lib/syncEngine';
import {
  clearPendingOrder,
  loadPendingOrder,
  loadSavedPasses,
  savePasses,
  savePendingOrder,
} from './lib/offlineStore';

const EMPTY_BUYER = {
  fullName: '',
  phone: '',
  email: '',
  membership: 'member',
};

// A checkout started on this device within this window is resumed on reopen
// (e.g. the buyer paid on Paystack, then closed the tab before returning).
const RESUME_PENDING_MS = 15 * 60 * 1000;

/** Paystack sends buyers back to `/?trxref=...&reference=...`. */
function readReturnReference() {
  const params = new URLSearchParams(window.location.search);
  return params.get('reference') || params.get('trxref') || null;
}

/** Paystack's Cancel button sends buyers to `/?cancelled=<reference>`. */
function readCancelledReference() {
  return new URLSearchParams(window.location.search).get('cancelled');
}

function clearReturnParams() {
  const url = new URL(window.location.href);
  url.searchParams.delete('reference');
  url.searchParams.delete('trxref');
  url.searchParams.delete('cancelled');
  window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
}

export default function App() {
  const { catalog, error: catalogError, online } = useCatalogSync();
  const [retrying, setRetrying] = useState(false);
  const [returnReference, setReturnReference] = useState(readReturnReference);
  const [step, setStep] = useState(() => {
    if (readReturnReference()) return 3; // back from Paystack
    if (isRecoveryLink()) return 'reconcile'; // opened a pass-recovery email link
    return 1;
  });
  const [quantities, setQuantities] = useState({});
  const [buyer, setBuyer] = useState(EMPTY_BUYER);
  const [submitting, setSubmitting] = useState(false);
  const [issuedPasses, setIssuedPasses] = useState([]);
  const [savedPasses, setSavedPasses] = useState([]);
  const [toast, setToast] = useState(null);
  const quantitiesInitialised = useRef(false);

  // The fixed app bar's height (it grows when the offline notice shows or on
  // notched phones), so the spacer below it always matches.
  const [appBarHeight, setAppBarHeight] = useState(64);
  const appBarObserver = useRef(null);
  const appBarRef = useCallback((el) => {
    appBarObserver.current?.disconnect();
    if (!el) return;
    const update = () => setAppBarHeight(el.offsetHeight);
    update();
    appBarObserver.current = new ResizeObserver(update);
    appBarObserver.current.observe(el);
  }, []);

  const showToast = useCallback((message, type = 'info') => {
    setToast({ message, type, id: Date.now() });
  }, []);

  // Passes bought or recovered on this device, kept in IndexedDB for offline use.
  useEffect(() => {
    loadSavedPasses().then(setSavedPasses);
  }, []);

  const rememberPasses = useCallback((passes) => {
    if (!passes?.length) return;
    savePasses(passes).then(() => loadSavedPasses().then(setSavedPasses));
  }, []);

  // Back from Paystack (or a restored tab): never leave the Pay button stuck on
  // "Opening secure checkout…". Browsers restore pages from their back-forward
  // cache exactly as they were, including that loading state.
  useEffect(() => {
    const onPageShow = (event) => {
      if (event.persisted) setSubmitting(false);
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, []);

  // Resume a checkout from this device if the buyer closed the tab mid-payment.
  useEffect(() => {
    if (readReturnReference() || readCancelledReference() || isRecoveryLink()) return;
    loadPendingOrder().then((pending) => {
      if (!pending?.reference) return;
      if (Date.now() - pending.createdAt > RESUME_PENDING_MS) {
        clearPendingOrder();
        return;
      }
      setReturnReference(pending.reference);
      setStep((current) => (current === 1 ? 3 : current));
    });
  }, []);

  // Pre-select one ticket of the first tier on sale, once.
  useEffect(() => {
    if (!catalog || quantitiesInitialised.current) return;
    quantitiesInitialised.current = true;
    const firstOnSale = catalog.tiers.find((t) => !t.soldOut);
    if (firstOnSale) setQuantities((prev) => (Object.keys(prev).length ? prev : { [firstOnSale.id]: 1 }));
  }, [catalog]);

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
    refreshCatalog(); // make sure checkout shows current prices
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
      rememberPasses(order.passes);
      clearPendingOrder();
      setReturnReference(null);
      clearReturnParams();
      setStep(4);
      showToast('Payment confirmed — your passes are ready! A copy is on its way to your email.', 'success');
    },
    [showToast, rememberPasses]
  );

  // The buyer pressed Cancel on Paystack: release their held tickets right away.
  useEffect(() => {
    const reference = readCancelledReference();
    if (!reference) return;
    clearReturnParams();
    clearPendingOrder();
    cancelOrder(reference)
      .then((order) => {
        // Approved just before cancelling? Then they paid: show the passes.
        if (order?.status === 'paid') handlePaid(order);
        else showToast('Payment cancelled. No money was taken and your tickets were released.', 'info');
      })
      .catch(() => showToast('Payment cancelled. You can try again whenever you are ready.', 'info'));
    refreshCatalog();
  }, [handlePaid, showToast]);

  const handlePaymentFailed = useCallback(
    (order) => {
      clearPendingOrder();
      setReturnReference(null);
      clearReturnParams();
      setStep(1);
      showToast(
        order
          ? 'Payment was not completed. Please try again.'
          : 'We could not find that order. Please start again.',
        'error'
      );
      refreshCatalog();
    },
    [showToast]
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
    if (!online) {
      showToast('You appear to be offline. Connect to the internet to pay.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      const order = await createOrder({ items: quantities, buyer });

      // The server priced the order itself. If the page was showing an older
      // (cached) price, tell the buyer before sending them to pay.
      if (Math.abs(order.total - total) > 0.005) {
        refreshCatalog();
        const proceed = window.confirm(
          `Ticket prices were just updated. Your total is now ${order.currency} ${order.total.toFixed(2)} ` +
            `(was ${order.currency} ${total.toFixed(2)}). Continue to payment?`
        );
        if (!proceed) {
          setSubmitting(false);
          return;
        }
      }

      await savePendingOrder(order.reference);
      // Leave for Paystack's secure checkout; Paystack brings the buyer back with ?reference=
      window.location.assign(order.authorizationUrl);
    } catch (err) {
      setSubmitting(false);
      showToast(err.message, 'error');
      // 409: tickets ran out. 403: an admin closed ticket sales.
      if (err.status === 409 || err.status === 403) {
        await refreshCatalog();
        setStep(1);
      }
    }
  };

  const handleBack = () => {
    if (step === 2 || step === 'reconcile') setStep(1);
    if (step === 4) setStep(1);
    if (step === 3) {
      clearPendingOrder();
      setReturnReference(null);
      clearReturnParams();
      setStep(1);
    }
  };

  const handleResetOrder = () => {
    setQuantities({});
    quantitiesInitialised.current = false;
    setIssuedPasses([]);
    setStep(1);
    refreshCatalog();
  };

  // Church logo splash until the event and tickets have loaded (from cache or network).
  if (!catalog && (!catalogError || retrying)) return <SplashScreen />;

  let content;
  if (!catalog) {
    content = (
      <div className="py-16 text-center space-y-4 font-details">
        <p className="text-sm text-body">{catalogError}</p>
        <button
          type="button"
          onClick={async () => {
            setRetrying(true); // back to the splash while retrying
            await refreshCatalog();
            setRetrying(false);
          }}
          className="h-11 px-5 rounded-action bg-neon hover:bg-neon-hover text-ink font-semibold text-sm"
        >
          Try again
        </button>
      </div>
    );
  } else {
    content = (
      <>
        {step === 1 && savedPasses.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setIssuedPasses(savedPasses);
              setStep(4);
            }}
            className="w-full mb-3 flex items-center justify-between gap-3 px-4 py-3 rounded-inner-panel bg-forest text-white text-left shadow-culture-card hover:bg-moss transition-colors"
          >
            <span className="flex items-center gap-2.5">
              <Ticket className="w-4 h-4 text-neon shrink-0" />
              <span className="text-sm font-medium">
                You have {savedPasses.length} saved {savedPasses.length === 1 ? 'pass' : 'passes'} on this
                device
              </span>
            </span>
            <span className="text-xs font-semibold text-neon shrink-0">View</span>
          </button>
        )}

        {step === 1 && (
          <StepTicketSelect
            event={event}
            tiers={tiers}
            quantities={quantities}
            onUpdateQuantity={handleUpdateQuantity}
            subtotal={subtotal}
            totalTickets={totalTickets}
            onProceed={handleProceedToCheckout}
            salesOpen={catalog.salesOpen !== false}
            reconciliationEnabled={catalog.reconciliationEnabled}
            onRecoverPass={() => {
              trackClick('Ticket Reconciliation Link');
              setStep('reconcile');
            }}
          />
        )}

        {step === 'reconcile' && (
          <StepTicketReconcile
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
      {/* App bar: fixed to the top so pages scroll underneath it */}
      <div
        ref={appBarRef}
        className="fixed top-0 inset-x-0 z-30 bg-paper/90 backdrop-blur-md"
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
      >
        <TopNavbar step={step} onBack={handleBack} />

        {!online && (
          <div
            role="status"
            className="w-full bg-ink text-white text-xs font-medium px-4 py-2 flex items-center justify-center gap-2"
          >
            <WifiOff className="w-3.5 h-3.5 shrink-0" />
            <span>You&apos;re offline. Showing saved info; your saved passes still work.</span>
          </div>
        )}
      </div>
      {/* Takes the bar's height so content starts just below it */}
      <div aria-hidden="true" className="shrink-0" style={{ height: appBarHeight }} />

      <ToastBanner toast={toast} onDismiss={() => setToast(null)} top={appBarHeight + 12} />

      <main className="flex-1 w-full max-w-lg mx-auto px-2.5 sm:px-4 pt-3 sm:pt-5">
        {content}
      </main>
    </div>
  );
}
