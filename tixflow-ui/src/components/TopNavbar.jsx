import { ArrowLeft } from 'lucide-react';
import { useSiteImages } from '../lib/siteImages';

const STEPS = [
  { id: 1, label: 'Select' },
  { id: 2, label: 'Checkout' },
  { id: 3, label: 'Authorize' },
  { id: 4, label: 'Pass' },
];

export default function TopNavbar({ step, onBack }) {
  const images = useSiteImages();
  const canGoBack = step === 2 || step === 3 || step === 'reconcile';

  return (
    <header className="sticky top-0 z-30 w-full bg-paper/90 backdrop-blur-md border-b border-rule">
      <div className="w-full max-w-lg mx-auto px-3 sm:px-4 py-2.5 sm:py-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          {canGoBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Go back"
              className="w-10 h-10 rounded-full bg-white border border-rule flex items-center justify-center text-ink hover:bg-mint transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <div className="w-10 h-10 rounded-full bg-white border border-rule overflow-hidden flex items-center justify-center p-0.5 shrink-0">
            <img
              src={images.logo}
              crossOrigin="anonymous"
              alt="GPM Dinner Logo"
              className="w-full h-full object-contain rounded-full"
            />
          </div>
          <div>
            <span className="font-display text-xl tracking-tight text-ink uppercase leading-none block">
              GPM Dinner
            </span>
            <span className="text-[11px] font-medium text-muted tracking-wide uppercase">
              Express Pass
            </span>
          </div>
        </div>

        <nav aria-label="Checkout progress" className="flex items-center gap-1.5">
          {STEPS.map((item) => {
            const isActive = item.id === step;
            const isCompleted = item.id < step;
            return (
              <div key={item.id} className="flex items-center gap-1">
                <span
                  className={`inline-flex items-center justify-center h-6 px-2 rounded-full text-[11px] font-medium transition-colors ${
                    isActive
                      ? 'bg-neon text-ink font-semibold'
                      : isCompleted
                      ? 'bg-forest text-white'
                      : 'bg-white text-muted border border-rule'
                  }`}
                >
                  {item.id}
                </span>
              </div>
            );
          })}
        </nav>
      </div>
    </header>
  );
}

