import { useState, useRef } from 'react';
import { QRCodeCanvas, QRCodeSVG } from 'qrcode.react';
import {
  Download,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  RotateCcw,
} from 'lucide-react';
import { passFileName, renderPassPng, savePassImage } from '../utils/exportPassToPng';
import { useSiteImages } from '../lib/siteImages';

export default function StepDigitalPass({
  event,
  issuedPasses,
  onDownloadComplete,
  onDownloadError,
  onResetOrder,
}) {
  const images = useSiteImages();
  const [activeIndex, setActiveIndex] = useState(0);
  const [isExporting, setIsExporting] = useState(false);
  const qrCanvasRef = useRef(null);

  const safeIndex = Math.min(activeIndex, Math.max(0, issuedPasses.length - 1));
  const currentPass = issuedPasses[safeIndex];

  if (!currentPass) return null;

  const handleDownload = async () => {
    setIsExporting(true);
    try {
      const blob = await renderPassPng({
        pass: currentPass,
        event,
        qrCanvas: qrCanvasRef.current,
        heroUrl: images.hero,
      });
      const result = await savePassImage(blob, passFileName(currentPass));
      if (result !== 'cancelled') onDownloadComplete?.(currentPass.refCode, result);
    } catch (err) {
      console.error('Pass export failed', err);
      onDownloadError?.(
        'Could not save the pass. Take a screenshot of this screen instead — the QR code works the same.'
      );
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="pb-10 space-y-5">
      {/* Confirmation Header */}
      <div className="flex items-center gap-2.5 px-4 py-3 rounded-inner-panel bg-mint border border-active-green/25 text-ink">
        <CheckCircle2 className="w-5 h-5 text-active-green shrink-0" />
        <p className="text-sm font-medium">
          Payment confirmed! {issuedPasses.length}{' '}
          {issuedPasses.length === 1 ? 'pass' : 'passes'} ready for entry.
          <span className="block text-xs font-normal text-body/80">
            A copy is also in your email, so you can get it back if it disappears from this device.
          </span>
        </p>
      </div>

      {/* Multi-Pass Carousel Controls */}
      {issuedPasses.length > 1 && (
        <div className="flex items-center justify-between px-2">
          <button
            type="button"
            disabled={safeIndex === 0}
            onClick={() => setActiveIndex((i) => Math.max(0, i - 1))}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white border border-rule text-xs font-semibold text-ink hover:bg-mint disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Prev</span>
          </button>

          <span className="text-xs font-semibold text-ink tabular-nums">
            Pass {safeIndex + 1} of {issuedPasses.length}
          </span>

          <button
            type="button"
            disabled={safeIndex === issuedPasses.length - 1}
            onClick={() =>
              setActiveIndex((i) => Math.min(issuedPasses.length - 1, i + 1))
            }
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white border border-rule text-xs font-semibold text-ink hover:bg-mint disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            <span>Next</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Wallet-Style Digital Pass Card */}
      <article className="rounded-outer-shell bg-white border border-rule overflow-hidden shadow-culture-card">
        {/* Top Forest Brand Banner */}
        <div className="relative overflow-hidden bg-forest text-white p-5">
          <img
            src={images.hero}
            crossOrigin="anonymous"
            alt={event.title}
            className="absolute inset-0 w-full h-full object-cover object-top"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'linear-gradient(180deg, rgba(18, 35, 20, 0.35) 0%, rgba(18, 35, 20, 0.72) 55%, rgba(18, 35, 20, 0.92) 100%)',
            }}
          />

          <div className="relative z-10 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="px-3 py-1 rounded-full bg-neon text-ink text-[11px] font-bold uppercase tracking-wider">
                GPM Dinner Pass
              </span>
              <span className="px-3 py-1 rounded-full bg-white/15 backdrop-blur-sm text-white font-mono text-xs font-semibold">
                {currentPass.refCode}
              </span>
            </div>

            <div>
              <h1 className="font-display text-3xl uppercase leading-none tracking-tight text-white">
                {event.title}
              </h1>
              <p className="text-xs text-mint/90 mt-1.5">
                {event.date} · {event.venue}
              </p>
            </div>

            <div>
              <span className="inline-block px-3 py-1 rounded-full bg-mint text-ink text-xs font-semibold uppercase tracking-wide">
                {currentPass.tierName}
              </span>
            </div>
          </div>
        </div>

        {/* Attendee Metadata */}
        <div className="px-5 pt-5 pb-4 grid grid-cols-2 gap-4">
          <div>
            <p className="text-[11px] font-medium text-muted uppercase tracking-wider">
              Attendee
            </p>
            <p className="text-sm font-semibold text-ink mt-0.5 truncate">
              {currentPass.attendee}
            </p>
          </div>
          <div className="text-right">
            <p className="text-[11px] font-medium text-muted uppercase tracking-wider">
              Reference
            </p>
            <p className="text-sm font-mono font-semibold text-ink mt-0.5">
              {currentPass.refCode}
            </p>
          </div>
        </div>

        {/* Dashed Tear Line with Structural Cutouts */}
        <div className="relative py-3">
          <div className="ticket-notch-left bg-paper border-r border-rule" />
          <div className="border-t-2 border-dashed border-rule mx-4" />
          <div className="ticket-notch-right bg-paper border-l border-rule" />
        </div>

        {/* QR Code Section */}
        <div className="px-5 pb-6 pt-2 flex flex-col items-center text-center space-y-3">
          <div className="p-4 rounded-inner-panel bg-white border border-rule">
            <QRCodeSVG
              value={currentPass.qrPayload}
              size={184}
              level="M"
              bgColor="#ffffff"
              fgColor="#122314"
            />
            {/* High-resolution copy used only for the downloaded image */}
            <QRCodeCanvas
              ref={qrCanvasRef}
              value={currentPass.qrPayload}
              size={620}
              level="M"
              bgColor="#ffffff"
              fgColor="#122314"
              className="hidden"
              aria-hidden="true"
            />
          </div>
          <p className="text-xs text-muted">
            Present this QR code at the {event.venue} gate
          </p>
        </div>
      </article>

      {/* Actions */}
      <div className="space-y-3">
        <button
          type="button"
          onClick={handleDownload}
          disabled={isExporting}
          className="w-full h-12 rounded-action bg-neon hover:bg-neon-hover text-ink font-medium text-base tracking-[-0.001em] transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-neon/60 inline-flex items-center justify-center gap-2 disabled:opacity-60"
        >
          <Download className="w-4 h-4" />
          <span>{isExporting ? 'Preparing pass…' : 'Save Pass Image'}</span>
        </button>

        <button
          type="button"
          onClick={onResetOrder}
          className="w-full h-12 rounded-action bg-ink hover:bg-moss text-white font-medium text-base tracking-[-0.001em] transition-colors inline-flex items-center justify-center gap-2"
        >
          <RotateCcw className="w-4 h-4" />
          <span>Buy More Tickets</span>
        </button>
      </div>
    </div>
  );
}

