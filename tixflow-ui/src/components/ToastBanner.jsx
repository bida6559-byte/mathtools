import { AlertCircle, CheckCircle2, X } from 'lucide-react';

/** `top` (px) places it just below a fixed app bar; defaults to 80px. */
export default function ToastBanner({ toast, onDismiss, top }) {
  if (!toast) return null;

  const isSuccess = toast.type === 'success';

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-20 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-2rem)] max-w-md"
      style={top ? { top } : undefined}
    >
      <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-action bg-forest text-white shadow-form-lift border border-neon/40">
        <div className="flex items-center gap-2.5 min-w-0">
          {isSuccess ? (
            <CheckCircle2 className="w-5 h-5 text-neon shrink-0" />
          ) : (
            <AlertCircle className="w-5 h-5 text-neon shrink-0" />
          )}
          <p className="text-sm font-medium leading-snug truncate">{toast.message}</p>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="p-1 rounded-full text-sage hover:text-white hover:bg-white/10 transition-colors shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

