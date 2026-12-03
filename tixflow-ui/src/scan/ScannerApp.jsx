import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import jsQR from 'jsqr';
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  Download,
  Share,
  Keyboard,
  LogOut,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import { scanApi, staffLoginEmail } from '../lib/api';

/**
 * Gate scanner portal (/scan).
 * Staff sign in with the username + password an admin created for them.
 * Every scan is verified by the server against paid passes and logged
 * against the signed-in staff member. Results show full-screen, then the
 * scanner returns to the camera automatically.
 */

const RESULT_HOLD_MS = { valid: 2500, duplicate: 5000, invalid: 5000, error: 5000 };
const SAME_CODE_COOLDOWN_MS = 4000;
const SCAN_INTERVAL_MS = 120;

export default function ScannerApp() {
  const [status, setStatus] = useState(auth ? 'loading' : 'unconfigured');
  const [staff, setStaff] = useState(null);

  useEffect(() => {
    if (!auth) return undefined;
    return onAuthStateChanged(auth, async (user) => {
      if (!user) {
        setStaff(null);
        setStatus('signedOut');
        return;
      }
      try {
        const me = await scanApi.me();
        setStaff(me);
        setStatus('ready');
      } catch (err) {
        setStatus(err.status === 403 ? 'notAllowed' : 'signedOut');
        if (err.status !== 403) signOut(auth).catch(() => {});
      }
    });
  }, []);

  if (status === 'unconfigured') return <Shell>Firebase is not configured for this site.</Shell>;
  if (status === 'loading') return <Shell>Loading…</Shell>;
  if (status === 'signedOut') return <Login />;
  if (status === 'notAllowed') {
    return (
      <Shell>
        <p className="text-sm text-body">This account is not allowed to scan tickets.</p>
        <button
          type="button"
          onClick={() => signOut(auth)}
          className="w-full h-12 rounded-action bg-neon hover:bg-neon-hover text-ink font-semibold text-sm"
        >
          Sign in with another account
        </button>
      </Shell>
    );
  }
  return <Scanner staff={staff} onStaffUpdate={setStaff} />;
}

// ---- Install as an app (PWA) -------------------------------------------------------

const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
const isIos = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function useInstallPrompt() {
  const [promptEvent, setPromptEvent] = useState(() => window.__gpmInstallPrompt || null);
  const [installed, setInstalled] = useState(isStandalone);

  useEffect(() => {
    const onInstallable = () => setPromptEvent(window.__gpmInstallPrompt || null);
    const onInstalled = () => {
      setInstalled(true);
      setPromptEvent(null);
    };
    window.addEventListener('gpm-installable', onInstallable);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('gpm-installable', onInstallable);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const install = async () => {
    if (!promptEvent) return;
    promptEvent.prompt();
    const { outcome } = await promptEvent.userChoice;
    window.__gpmInstallPrompt = null;
    setPromptEvent(null);
    if (outcome === 'accepted') setInstalled(true);
  };

  return {
    canInstall: !installed && Boolean(promptEvent),
    // iPhone/iPad have no install prompt: show the Share → Add to Home Screen steps instead.
    showIosSteps: !installed && !promptEvent && isIos(),
    install,
  };
}

function InstallHint() {
  const { canInstall, showIosSteps, install } = useInstallPrompt();
  if (canInstall) {
    return (
      <button
        type="button"
        onClick={install}
        className="w-full h-11 rounded-action border border-rule bg-paper hover:bg-mint text-ink text-sm font-semibold inline-flex items-center justify-center gap-2"
      >
        <Download className="w-4 h-4" />
        <span>Install the scanner app on this phone</span>
      </button>
    );
  }
  if (showIosSteps) {
    return (
      <p className="text-xs text-muted leading-relaxed rounded-inner-panel bg-paper border border-rule p-3">
        <strong className="text-ink">Install on iPhone:</strong> in Safari, tap{' '}
        <Share className="inline w-3.5 h-3.5 -mt-0.5" aria-label="Share" /> Share, then{' '}
        <strong className="text-ink">Add to Home Screen</strong>.
      </p>
    );
  }
  return null;
}

function HeaderInstallButton() {
  const { canInstall, install } = useInstallPrompt();
  if (!canInstall) return null;
  return (
    <button
      type="button"
      onClick={install}
      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-neon text-ink text-xs font-semibold"
    >
      <Download className="w-3.5 h-3.5" />
      <span>Install</span>
    </button>
  );
}

// ---- Sign-in -------------------------------------------------------------------

function Shell({ children }) {
  return (
    <div className="min-h-[100dvh] w-full bg-forest flex items-center justify-center px-4">
      <div className="w-full max-w-sm rounded-outer-shell bg-white p-6 space-y-4 shadow-culture-card">
        <div className="flex items-center gap-2.5">
          <img src="/logo.jpg" alt="" className="w-10 h-10 rounded-full object-contain" />
          <div>
            <p className="font-display text-lg uppercase tracking-tight text-ink leading-none">GPM Dinner</p>
            <p className="text-[11px] font-medium text-muted uppercase tracking-wider">Gate Scanner</p>
          </div>
        </div>
        {typeof children === 'string' ? <p className="text-sm text-muted">{children}</p> : children}
      </div>
    </div>
  );
}

const inputClass =
  'w-full h-12 px-4 rounded-[6px] bg-white border border-input-edge text-ink text-base focus:outline-none focus:border-active-green focus:ring-2 focus:ring-neon/40';

function Login() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await signInWithEmailAndPassword(auth, staffLoginEmail(username), password);
    } catch (err) {
      setError(
        err.code === 'auth/user-disabled'
          ? 'This account has been disabled. Ask an admin.'
          : err.code === 'auth/too-many-requests'
            ? 'Too many attempts. Try again in a few minutes.'
            : 'Incorrect username or password.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="scan-username" className="block text-xs font-medium text-muted mb-1">
            Username
          </label>
          <input
            id="scan-username"
            autoCapitalize="none"
            autoCorrect="off"
            autoComplete="username"
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor="scan-password" className="block text-xs font-medium text-muted mb-1">
            Password
          </label>
          <input
            id="scan-password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={inputClass}
          />
        </div>
        {error && <p className="text-sm text-red-700">{error}</p>}
        <button
          type="submit"
          disabled={busy}
          className="w-full h-12 rounded-action bg-neon hover:bg-neon-hover disabled:opacity-60 text-ink font-semibold text-sm"
        >
          {busy ? 'Signing in…' : 'Start scanning'}
        </button>
      </form>
      <InstallHint />
    </Shell>
  );
}

// ---- Feedback --------------------------------------------------------------------

let audioCtx = null;
function beep(kind) {
  try {
    audioCtx ||= new (window.AudioContext || window.webkitAudioContext)();
    const tones = kind === 'valid' ? [880, 1320] : [220, 180];
    tones.forEach((freq, i) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.frequency.value = freq;
      osc.type = kind === 'valid' ? 'sine' : 'square';
      gain.gain.value = 0.15;
      osc.connect(gain).connect(audioCtx.destination);
      const start = audioCtx.currentTime + i * 0.14;
      osc.start(start);
      osc.stop(start + 0.12);
    });
  } catch {
    // Sound is a nice-to-have.
  }
  navigator.vibrate?.(kind === 'valid' ? 120 : [200, 80, 200]);
}

// ---- Scanner ---------------------------------------------------------------------

function Scanner({ staff, onStaffUpdate }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const loopRef = useRef(null);
  const busyRef = useRef(false);
  const lastCodeRef = useRef({ code: '', at: 0 });
  const detectorRef = useRef(null);
  const wakeLockRef = useRef(null);
  const scanFrameRef = useRef(null);
  const pausedRef = useRef(false);
  const asleepRef = useRef(false);
  const lastActivityRef = useRef(0); // set when the sleep timer starts

  const [asleep, setAsleep] = useState(false);
  // Idle time before the camera sleeps, set by an admin (0 = never). Refreshed with the feed.
  const [sleepSeconds, setSleepSeconds] = useState(staff?.sleepSeconds ?? 60);
  const [cameraState, setCameraState] = useState('starting'); // starting | on | error
  const [cameraError, setCameraError] = useState('');
  const [result, setResult] = useState(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [recent, setRecent] = useState([]); // from the server: same on every device
  const [online, setOnline] = useState(navigator.onLine !== false);

  // Don't read QR codes while the code-entry overlay or a result is on screen.
  useEffect(() => {
    pausedRef.current = manualOpen || Boolean(result);
  }, [manualOpen, result]);

  // This person's scan history + counts live on the server, so they follow
  // them across devices. Refresh on open, every 10s while visible, and after each scan.
  const loadFeed = useCallback(async () => {
    try {
      const feed = await scanApi.feed();
      setRecent(feed.recent);
      if (typeof feed.sleepSeconds === 'number') setSleepSeconds(feed.sleepSeconds);
      onStaffUpdate((s) =>
        s ? { ...s, admittedCount: feed.admittedCount, scanCount: feed.scanCount } : s
      );
    } catch {
      // Keep showing the last known history; the next refresh will retry.
    }
  }, [onStaffUpdate]);

  useEffect(() => {
    loadFeed();
    // No polling while asleep or hidden (saves battery and Firestore reads).
    const timer = setInterval(() => {
      if (!document.hidden && !asleepRef.current) loadFeed();
    }, 10_000);
    const onVisible = () => !document.hidden && !asleepRef.current && loadFeed();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [loadFeed]);

  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);

  const verify = useCallback(
    async (code, method) => {
      if (busyRef.current) return;
      busyRef.current = true;
      lastActivityRef.current = Date.now(); // a scan counts as activity
      try {
        const res = await scanApi.checkIn(code, method);
        beep(res.status === 'valid' ? 'valid' : 'bad');
        setResult({ ...res, shownAt: Date.now() });
        // Show it instantly, then sync with the server's copy (which includes other devices).
        setRecent((prev) => [
          {
            id: `local-${Date.now()}`,
            status: res.status,
            attendee: res.pass?.attendee || null,
            tierName: res.pass?.tierName || null,
            refCode: res.pass?.refCode || res.code || null,
            time: 'now',
          },
          ...prev,
        ]);
        if (res.status === 'valid') {
          onStaffUpdate((s) => (s ? { ...s, admittedCount: (s.admittedCount || 0) + 1 } : s));
        }
        loadFeed();
      } catch (err) {
        if (err.status === 401) {
          signOut(auth).catch(() => {});
          return;
        }
        beep('bad');
        setResult({
          status: 'error',
          message:
            err.status === 0
              ? 'No connection. This pass was NOT verified. Check the network and scan again.'
              : err.message,
          shownAt: Date.now(),
        });
      } finally {
        busyRef.current = false;
      }
    },
    [onStaffUpdate, loadFeed]
  );

  const stopCamera = useCallback(() => {
    clearTimeout(loopRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    wakeLockRef.current?.release?.().catch(() => {});
    wakeLockRef.current = null;
  }, []);

  const scanFrame = useCallback(async () => {
    const video = videoRef.current;
    if (!video || !streamRef.current) return;
    if (!busyRef.current && !pausedRef.current && video.readyState >= 2) {
      let code = null;
      try {
        if (detectorRef.current) {
          const found = await detectorRef.current.detect(video);
          code = found[0]?.rawValue || null;
        } else {
          // jsQR fallback (iPhone Safari, Firefox): decode a downscaled frame.
          const canvas = canvasRef.current;
          const scale = Math.min(1, 640 / video.videoWidth);
          canvas.width = Math.round(video.videoWidth * scale);
          canvas.height = Math.round(video.videoHeight * scale);
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
          code = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' })?.data || null;
        }
      } catch {
        // Skip unreadable frames.
      }
      const last = lastCodeRef.current;
      if (code && !(code === last.code && Date.now() - last.at < SAME_CODE_COOLDOWN_MS)) {
        lastCodeRef.current = { code, at: Date.now() };
        verify(code, 'camera');
      }
    }
    loopRef.current = setTimeout(() => scanFrameRef.current?.(), SCAN_INTERVAL_MS);
  }, [verify]);

  // The scan loop reschedules itself through this ref (always the latest callback).
  useEffect(() => {
    scanFrameRef.current = scanFrame;
  }, [scanFrame]);

  const startCamera = useCallback(async () => {
    stopCamera();
    setCameraState('starting');
    setCameraError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraState('error');
      setCameraError('This browser cannot use the camera. Use manual entry, or open this page in Chrome or Safari.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      const video = videoRef.current;
      video.srcObject = stream;
      await video.play();

      if ('BarcodeDetector' in window) {
        try {
          const formats = await window.BarcodeDetector.getSupportedFormats?.();
          if (!formats || formats.includes('qr_code')) {
            detectorRef.current = new window.BarcodeDetector({ formats: ['qr_code'] });
          }
        } catch {
          detectorRef.current = null;
        }
      }
      try {
        wakeLockRef.current = await navigator.wakeLock?.request('screen');
      } catch {
        // Keeping the screen on is optional.
      }
      setCameraState('on');
      scanFrame();
    } catch (err) {
      setCameraState('error');
      setCameraError(
        err?.name === 'NotAllowedError'
          ? 'Camera permission was denied. Allow camera access in the browser settings, then tap "Start camera".'
          : 'Could not start the camera. Tap "Start camera" to try again, or use manual entry.'
      );
    }
  }, [scanFrame, stopCamera]);

  // Start on mount; pause when the app is hidden (saves battery), resume when back
  // (unless the scanner is asleep, which needs a tap to wake).
  useEffect(() => {
    startCamera();
    const onVisibility = () => {
      if (document.hidden) stopCamera();
      else if (!asleepRef.current) startCamera();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      stopCamera();
    };
  }, [startCamera, stopCamera]);

  // ---- Auto-sleep: camera off after `sleepSeconds` with no scans or touches ----

  const goToSleep = useCallback(() => {
    asleepRef.current = true;
    setAsleep(true);
    setManualOpen(false);
    stopCamera();
  }, [stopCamera]);

  const wake = useCallback(() => {
    asleepRef.current = false;
    lastActivityRef.current = Date.now();
    setAsleep(false);
    startCamera();
    loadFeed();
  }, [startCamera, loadFeed]);

  useEffect(() => {
    const markActive = () => {
      lastActivityRef.current = Date.now();
    };
    const events = ['pointerdown', 'keydown', 'touchstart'];
    events.forEach((e) => window.addEventListener(e, markActive, { passive: true }));
    return () => events.forEach((e) => window.removeEventListener(e, markActive));
  }, []);

  useEffect(() => {
    if (!sleepSeconds) return undefined; // 0 = never sleep
    lastActivityRef.current = Date.now();
    const timer = setInterval(() => {
      if (asleepRef.current || busyRef.current) return;
      if (Date.now() - lastActivityRef.current >= sleepSeconds * 1000) goToSleep();
    }, 1000);
    return () => clearInterval(timer);
  }, [sleepSeconds, goToSleep]);

  // Results return to the scanner on their own.
  useEffect(() => {
    if (!result) return undefined;
    const timer = setTimeout(() => setResult(null), RESULT_HOLD_MS[result.status] || 4000);
    return () => clearTimeout(timer);
  }, [result]);

  const closeManual = () => {
    setManualCode('');
    setManualOpen(false);
  };

  const submitManual = (e) => {
    e.preventDefault();
    const code = manualCode.trim();
    if (!code) return;
    closeManual();
    verify(code, 'manual');
  };

  // Escape closes the code-entry overlay.
  useEffect(() => {
    if (!manualOpen) return undefined;
    const onKey = (e) => e.key === 'Escape' && closeManual();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [manualOpen]);

  return (
    // Fixed full-screen layout: header and camera never move; only the scan list scrolls.
    <div className="h-[100dvh] w-full bg-forest text-white flex flex-col overflow-hidden">
      <header
        className="shrink-0 px-4 pb-3 flex items-center justify-between gap-3 border-b border-moss"
        style={{ paddingTop: 'max(0.75rem, env(safe-area-inset-top))' }}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <img src="/logo.jpg" alt="" className="w-9 h-9 rounded-full bg-white p-0.5 object-contain shrink-0" />
          <div className="min-w-0">
            <p className="text-sm font-semibold truncate">{staff?.name}</p>
            <p className="text-[11px] text-neon uppercase tracking-wider">
              Gate Scanner · {staff?.admittedCount || 0} admitted
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <HeaderInstallButton />
          <button
            type="button"
            onClick={() => {
              stopCamera();
              signOut(auth);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/12 hover:bg-white/20 text-xs font-medium"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign out</span>
          </button>
        </div>
      </header>

      {!online && (
        <div className="shrink-0 bg-red-600 text-white text-xs font-semibold px-4 py-2 flex items-center justify-center gap-2">
          <WifiOff className="w-3.5 h-3.5" />
          <span>Offline: passes cannot be verified until the connection returns.</span>
        </div>
      )}

      {/* Camera block: fixed size, always in the same place */}
      <div className="shrink-0 w-full max-w-md mx-auto px-4 pt-4 space-y-3">
        <div
          className="relative mx-auto rounded-inner-panel overflow-hidden bg-black aspect-square border border-moss"
          style={{ width: 'min(100%, 44dvh)' }}
        >
          <video ref={videoRef} playsInline muted className="w-full h-full object-cover" />
          <canvas ref={canvasRef} className="hidden" />
          {cameraState === 'on' && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="w-3/5 aspect-square rounded-inner-panel border-4 border-neon/90 shadow-cinematic-glow" />
            </div>
          )}
          {cameraState !== 'on' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
              <Camera className="w-8 h-8 text-sage" />
              <p className="text-sm text-mint/90">
                {cameraState === 'starting' ? 'Starting camera…' : cameraError}
              </p>
              {cameraState === 'error' && (
                <button
                  type="button"
                  onClick={startCamera}
                  className="h-11 px-5 rounded-full bg-neon text-ink text-sm font-semibold"
                >
                  Start camera
                </button>
              )}
            </div>
          )}
        </div>

        <p className="text-center text-sm text-mint/85">Point the camera at the ticket&apos;s QR code</p>

        <button
          type="button"
          onClick={() => setManualOpen(true)}
          className="w-full h-11 rounded-action bg-white/10 hover:bg-white/15 text-sm font-medium inline-flex items-center justify-center gap-2"
        >
          <Keyboard className="w-4 h-4" />
          <span>Type a ticket code instead</span>
        </button>
      </div>

      {/* Scan history: the only part that scrolls */}
      <section className="flex-1 min-h-0 w-full max-w-md mx-auto px-4 pt-4 flex flex-col">
        <h2 className="shrink-0 pb-2 text-xs uppercase tracking-wider text-sage flex items-center justify-between">
          <span>Your scans</span>
          <span className="normal-case tracking-normal">
            {staff?.scanCount || 0} {staff?.scanCount === 1 ? 'scan' : 'scans'}
          </span>
        </h2>
        <ul
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-1.5"
          style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
        >
          {recent.length === 0 ? (
            <li className="text-sm text-sage py-2">No scans yet.</li>
          ) : (
            recent.map((r) => (
              <li
                key={r.id}
                className="flex items-center justify-between gap-3 px-3 py-2 rounded-inner-panel bg-white/8 text-sm"
              >
                <span className="min-w-0 truncate">
                  {r.attendee || r.refCode || 'Unknown code'}
                  {r.tierName ? <span className="text-sage"> · {r.tierName}</span> : null}
                </span>
                <span className="flex items-center gap-2 shrink-0">
                  <span className="text-[11px] text-sage tabular-nums">{r.time}</span>
                  <StatusPill status={r.status} />
                </span>
              </li>
            ))
          )}
        </ul>
      </section>

      {/* Code entry: blurs everything behind it and shows only the input */}
      {manualOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Type a ticket code"
          className="fixed inset-0 z-40 bg-forest/55 backdrop-blur-md flex items-start justify-center px-5 pt-[20dvh]"
        >
          <form onSubmit={submitManual} className="w-full max-w-sm space-y-3">
            <label htmlFor="manual-code" className="block text-center text-sm text-mint">
              Type the code shown under the ticket&apos;s QR
            </label>
            <input
              id="manual-code"
              autoFocus
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="TK-XXXXXXX"
              className="w-full h-14 px-4 rounded-action bg-white text-ink text-xl text-center font-mono uppercase tracking-widest focus:outline-none focus:ring-4 focus:ring-neon/70"
            />
            {manualCode.trim() ? (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setManualCode('')}
                  className="h-12 px-5 rounded-action bg-white/15 text-white text-sm font-medium"
                >
                  Clear
                </button>
                <button
                  type="submit"
                  className="flex-1 h-12 rounded-action bg-neon text-ink font-semibold text-base"
                >
                  Check ticket
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={closeManual}
                className="w-full h-12 rounded-action bg-white/15 hover:bg-white/25 text-white text-sm font-medium inline-flex items-center justify-center gap-2"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back to scanner</span>
              </button>
            )}
          </form>
        </div>
      )}

      {result && <ResultOverlay result={result} onDismiss={() => setResult(null)} />}

      {asleep && (
        <button
          type="button"
          onClick={wake}
          aria-label="Wake the scanner"
          className="fixed inset-0 z-[60] bg-forest flex flex-col items-center justify-center gap-5 px-6 text-center"
        >
          <img
            src="/logo.jpg"
            alt=""
            className="w-24 h-24 rounded-full bg-white p-1.5 object-contain opacity-90"
          />
          <div className="space-y-1.5">
            <p className="font-display text-3xl uppercase tracking-tight text-white">Scanner asleep</p>
            <p className="text-sm text-sage">Camera paused to save battery.</p>
          </div>
          <span className="mt-2 inline-flex items-center gap-2 h-12 px-6 rounded-full bg-neon text-ink font-semibold text-sm">
            <Camera className="w-4 h-4" />
            Tap to wake
          </span>
        </button>
      )}
    </div>
  );
}

function StatusPill({ status }) {
  const styles = {
    valid: 'bg-neon text-ink',
    duplicate: 'bg-amber-400 text-amber-950',
    invalid: 'bg-red-500 text-white',
    error: 'bg-gray-400 text-gray-950',
  };
  const labels = { valid: 'Admitted', duplicate: 'Already in', invalid: 'Rejected', error: 'Not verified' };
  return (
    <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0 ${styles[status]}`}>
      {labels[status]}
    </span>
  );
}

function ResultOverlay({ result, onDismiss }) {
  const look = {
    valid: { bg: 'bg-[#1f9d3a]', Icon: CheckCircle2, title: 'ADMIT' },
    duplicate: { bg: 'bg-amber-500', Icon: AlertTriangle, title: 'ALREADY CHECKED IN' },
    invalid: { bg: 'bg-red-600', Icon: XCircle, title: 'DO NOT ADMIT' },
    error: { bg: 'bg-gray-700', Icon: WifiOff, title: 'NOT VERIFIED' },
  }[result.status];
  const { Icon } = look;
  const holdMs = RESULT_HOLD_MS[result.status] || 4000;

  return (
    <button
      type="button"
      onClick={onDismiss}
      aria-live="assertive"
      className={`fixed inset-0 z-50 ${look.bg} text-white flex flex-col items-center justify-center gap-5 px-6 text-center`}
    >
      <Icon className="w-24 h-24" strokeWidth={2.2} />
      <p className="font-display text-4xl uppercase tracking-tight leading-none">{look.title}</p>

      {result.pass && (
        <div className="space-y-1">
          <p className="text-2xl font-bold">{result.pass.attendee}</p>
          <p className="text-base opacity-90">
            {result.pass.tierName} · {result.pass.membership === 'member' ? 'Member' : 'Non-member'}
          </p>
          <p className="text-sm font-mono opacity-80">{result.pass.refCode}</p>
        </div>
      )}

      <p className="text-base max-w-xs opacity-95">{result.message}</p>

      <div className="absolute bottom-0 left-0 right-0">
        <div
          className="h-1.5 bg-white/70 origin-left"
          style={{ animation: `gpm-countdown ${holdMs}ms linear forwards` }}
        />
        <p className="py-4 text-xs uppercase tracking-wider opacity-80">Tap to scan next</p>
      </div>
      <style>{'@keyframes gpm-countdown { from { transform: scaleX(1); } to { transform: scaleX(0); } }'}</style>
    </button>
  );
}
