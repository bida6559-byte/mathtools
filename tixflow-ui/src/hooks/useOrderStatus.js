import { useEffect, useRef, useState } from 'react';
import { fetchOrder } from '../lib/api';

const POLL_MS = 3000;
const MAX_POLLS = 40; // ~2 minutes, then the buyer can tap "Check again"

/**
 * Polls the server for an order's status. The server verifies with Paystack,
 * so a "paid" answer here is authoritative.
 */
export function useOrderStatus(reference, { onPaid, onFailed }) {
  const [order, setOrder] = useState(null);
  const [timedOut, setTimedOut] = useState(false);
  const [nonce, setNonce] = useState(0);
  const callbacks = useRef({ onPaid, onFailed });

  useEffect(() => {
    callbacks.current = { onPaid, onFailed };
  }, [onPaid, onFailed]);

  useEffect(() => {
    if (!reference) return undefined;
    let cancelled = false;
    let timer;
    let polls = 0;
    setTimedOut(false);

    const poll = async () => {
      try {
        const next = await fetchOrder(reference);
        if (cancelled) return;
        setOrder(next);
        if (next.status === 'paid') return callbacks.current.onPaid?.(next);
        if (next.status === 'failed') return callbacks.current.onFailed?.(next);
      } catch (err) {
        if (cancelled) return;
        if (err.status === 404) return callbacks.current.onFailed?.(null, err);
        // Network blips: keep polling.
      }
      polls += 1;
      if (polls >= MAX_POLLS) {
        setTimedOut(true);
        return;
      }
      timer = setTimeout(poll, POLL_MS);
    };

    poll();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [reference, nonce]);

  return { order, timedOut, checkNow: () => setNonce((n) => n + 1) };
}
