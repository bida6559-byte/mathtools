import { useState, useRef, useEffect, useCallback } from 'react';
import {
  Camera,
  CameraOff,
  QrCode,
  CheckCircle2,
  AlertTriangle,
  XCircle,
} from 'lucide-react';

export default function AdminQrScanner({ passRecords, onCheckIn }) {
  const [scanInput, setScanInput] = useState('');
  const [scanResult, setScanResult] = useState(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');

  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const rafRef = useRef(null);
  const verifyingRef = useRef(false);
  const [verifying, setVerifying] = useState(false);

  const stopCamera = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => () => stopCamera(), [stopCamera]);

  const verifyCode = useCallback(
    async (rawValue) => {
      const trimmed = rawValue.trim();
      if (!trimmed || verifyingRef.current) return;
      verifyingRef.current = true;
      setVerifying(true);
      try {
        // The server checks the QR signature, the pass and its check-in state.
        const result = await onCheckIn(trimmed);
        if (result) {
          setScanResult(result);
          if (result.status === 'valid') setScanInput('');
        }
      } finally {
        verifyingRef.current = false;
        setVerifying(false);
      }
    },
    [onCheckIn]
  );

  const startCamera = async () => {
    setCameraError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        'Camera access is not supported in this browser. Use manual entry below.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      setCameraActive(true);

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      if ('BarcodeDetector' in window) {
        const detector = new window.BarcodeDetector({
          formats: ['qr_code'],
        });
        const scanLoop = async () => {
          if (!videoRef.current || !streamRef.current) return;
          try {
            const codes = await detector.detect(videoRef.current);
            if (codes.length > 0 && codes[0].rawValue) {
              verifyCode(codes[0].rawValue);
              stopCamera();
              return;
            }
          } catch {
            // Ignore frame decode errors
          }
          rafRef.current = requestAnimationFrame(scanLoop);
        };
        rafRef.current = requestAnimationFrame(scanLoop);
      } else {
        setCameraError(
          'Live QR auto-detect is unavailable on this browser. Point camera or enter code manually.'
        );
      }
    } catch {
      setCameraError(
        'Unable to access camera. Check permissions or enter the pass code manually.'
      );
      stopCamera();
    }
  };

  const handleManualSubmit = (e) => {
    e.preventDefault();
    verifyCode(scanInput);
  };

  return (
    <div className="space-y-5">
      {/* Camera Scanner Card */}
      <section className="rounded-outer-shell bg-forest text-white p-4 sm:p-5 space-y-4 shadow-culture-card">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white">
              Event-Day Gate Scanner
            </h2>
            <p className="text-xs text-sage">
              Scan attendee QR code or enter reference ID
            </p>
          </div>

          <button
            type="button"
            onClick={cameraActive ? stopCamera : startCamera}
            className={`inline-flex items-center gap-2 h-10 px-4 rounded-full text-xs font-semibold transition-colors ${
              cameraActive
                ? 'bg-white/15 text-white hover:bg-white/25'
                : 'bg-neon text-ink hover:bg-neon-hover'
            }`}
          >
            {cameraActive ? (
              <>
                <CameraOff className="w-4 h-4" />
                <span>Stop Camera</span>
              </>
            ) : (
              <>
                <Camera className="w-4 h-4" />
                <span>Open Camera</span>
              </>
            )}
          </button>
        </div>

        {cameraActive && (
          <div className="relative rounded-inner-panel overflow-hidden bg-black aspect-[4/3] border border-moss">
            <video
              ref={videoRef}
              playsInline
              muted
              className="w-full h-full object-cover"
            />
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="w-48 h-48 rounded-inner-panel border-2 border-neon shadow-cinematic-glow" />
            </div>
          </div>
        )}

        {cameraError && (
          <p className="text-xs text-mint/90 bg-white/10 rounded-inner-panel px-3 py-2">
            {cameraError}
          </p>
        )}

        {/* Manual / Handheld Scanner Form */}
        <form onSubmit={handleManualSubmit} className="flex gap-2">
          <div className="relative flex-1">
            <QrCode className="w-4 h-4 text-sage absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={scanInput}
              onChange={(e) => setScanInput(e.target.value)}
              placeholder="Enter #TK-XXXXXXX or paste QR..."
              className="w-full h-12 pl-9 pr-3 rounded-action bg-white text-ink text-base focus:outline-none focus:ring-2 focus:ring-neon"
            />
          </div>
          <button
            type="submit"
            disabled={verifying}
            className="disabled:opacity-60 h-12 px-5 rounded-action bg-neon hover:bg-neon-hover text-ink font-semibold text-sm shrink-0 transition-colors"
          >
            Verify
          </button>
        </form>
      </section>

      {/* Verification Result Banner */}
      {scanResult && (
        <section
          role="status"
          className={`rounded-inner-panel p-4 border space-y-2 ${
            scanResult.status === 'valid'
              ? 'bg-mint border-active-green text-ink'
              : scanResult.status === 'duplicate'
              ? 'bg-amber-50 border-amber-400 text-amber-950'
              : 'bg-red-50 border-red-400 text-red-950'
          }`}
        >
          <div className="flex items-start gap-3">
            {scanResult.status === 'valid' && (
              <CheckCircle2 className="w-6 h-6 text-active-green shrink-0 mt-0.5" />
            )}
            {scanResult.status === 'duplicate' && (
              <AlertTriangle className="w-6 h-6 text-amber-600 shrink-0 mt-0.5" />
            )}
            {scanResult.status === 'invalid' && (
              <XCircle className="w-6 h-6 text-red-600 shrink-0 mt-0.5" />
            )}

            <div className="min-w-0 flex-1">
              <p className="font-bold text-base">
                {scanResult.status === 'valid'
                  ? 'VALID ENTRY'
                  : scanResult.status === 'duplicate'
                  ? 'ALREADY CHECKED IN'
                  : 'INVALID PASS'}
              </p>
              <p className="text-sm mt-0.5">{scanResult.message}</p>

              {scanResult.pass && (
                <div className="mt-2.5 pt-2.5 border-t border-black/10 grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <span className="opacity-70 block">Attendee</span>
                    <span className="font-semibold">
                      {scanResult.pass.attendee}
                    </span>
                  </div>
                  <div>
                    <span className="opacity-70 block">Tier &amp; Status</span>
                    <span className="font-semibold">
                      {scanResult.pass.tierName} ·{' '}
                      {scanResult.pass.membership === 'member'
                        ? 'Member'
                        : 'Non-Member'}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Quick Gate Tap List for Fast Check-In / Testing */}
      <section className="rounded-inner-panel bg-white border border-rule p-4 space-y-3 shadow-culture-card">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-ink">
            Quick Gate Check-In
          </h3>
          <span className="text-xs text-muted">Tap a pass to check it in manually</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {passRecords.map((pass) => (
            <button
              key={pass.refCode}
              type="button"
              onClick={() => verifyCode(pass.refCode)}
              className={`p-3 rounded-inner-panel border text-left transition-colors flex items-center justify-between gap-2 ${
                pass.checkedIn
                  ? 'bg-paper/70 border-rule opacity-80'
                  : 'bg-white border-rule hover:border-active-green hover:bg-mint/30'
              }`}
            >
              <div className="min-w-0">
                <p className="font-mono text-xs font-semibold text-ink">
                  {pass.refCode}
                </p>
                <p className="text-sm font-medium text-ink truncate">
                  {pass.attendee}
                </p>
              </div>
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0 ${
                  pass.checkedIn
                    ? 'bg-mint text-active-green'
                    : 'bg-forest text-neon'
                }`}
              >
                {pass.checkedIn ? 'Checked In' : 'Scan'}
              </span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

