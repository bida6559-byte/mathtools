import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import jsQR from 'jsqr';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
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

  const [cameraState, setCameraState] = useState('starting'); // starting | on | error
  const [cameraError, setCameraError] = useState('');
  const [result, setResult] = useState(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [recent, setRecent] = useState([]);
  const [online, setOnline] = useState(navigator.onLine !== false);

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
      try {
        const res = await scanApi.checkIn(code, method);
        beep(res.status === 'valid' ? 'valid' : 'bad');
        setResult({ ...res, shownAt: Date.now() });
        setRecent((prev) =>
          [
            {
              id: Date.now(),
              status: res.status,
              name: res.pass?.attendee || res.code || 'Unknown code',
              tier: res.pass?.tierName,
            },
            ...prev,
          ].slice(0, 8)
        );
        if (res.status === 'valid') {
          onStaffUpdate((s) => (s ? { ...s, admittedCount: (s.admittedCount || 0) + 1 } : s));
        }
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
    [onStaffUpdate]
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
    if (!busyRef.current && video.readyState >= 2) {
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

  // Start on mount; pause when the app is hidden (saves battery), resume when back.
  useEffect(() => {
    startCamera();
    const onVisibility = () => (document.hidden ? stopCamera() : startCamera());
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      stopCamera();
    };
  }, [startCamera, stopCamera]);

  // Results return to the scanner on their own.
  useEffect(() => {
    if (!result) return undefined;
    const timer = setTimeout(() => setResult(null), RESULT_HOLD_MS[result.status] || 4000);
    return () => clearTimeout(timer);
  }, [result]);

  const submitManual = (e) => {
    e.preventDefault();
    if (!manualCode.trim()) return;
    verify(manualCode.trim(), 'manual');
    setManualCode('');
    setManualOpen(false);
  };

  return (
    <div className="min-h-[100dvh] w-full bg-forest text-white flex flex-col">
      <header className="px-4 py-3 flex items-center justify-between gap-3 border-b border-moss">
        <div className="flex items-center gap-2.5 min-w-0">
          <img src="/logo.jpg" alt="" className="w-9 h-9 rounded-full bg-white p-0.5 object-contain shrink-0" />
          <div className="min-w-0">
            <p className="text-sm font-semibold truncate">{staff?.name}</p>
            <p className="text-[11px] text-neon uppercase tracking-wider">
              Gate Scanner · {staff?.admittedCount || 0} admitted
            </p>
          </div>
        </div>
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
      </header>

      {!online && (
        <div className="bg-red-600 text-white text-xs font-semibold px-4 py-2 flex items-center justify-center gap-2">
          <WifiOff className="w-3.5 h-3.5" />
          <span>Offline: passes cannot be verified until the connection returns.</span>
        </div>
      )}

      <main className="flex-1 w-full max-w-md mx-auto px-4 py-4 space-y-4">
        <div className="relative rounded-inner-panel overflow-hidden bg-black aspect-square border border-moss">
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

        {manualOpen ? (
          <form onSubmit={submitManual} className="flex gap-2">
            <input
              autoFocus
              autoCapitalize="characters"
              autoCorrect="off"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="TK-XXXXXXX"
              className="flex-1 h-12 px-4 rounded-action bg-white text-ink text-base font-mono uppercase focus:outline-none focus:ring-2 focus:ring-neon"
            />
            <button type="submit" className="h-12 px-5 rounded-action bg-neon text-ink font-semibold text-sm">
              Check
            </button>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setManualOpen(true)}
            className="w-full h-11 rounded-action bg-white/10 hover:bg-white/15 text-sm font-medium inline-flex items-center justify-center gap-2"
          >
            <Keyboard className="w-4 h-4" />
            <span>Type a ticket code instead</span>
          </button>
        )}

        {recent.length > 0 && (
          <section className="space-y-2">
            <h2 className="text-xs uppercase tracking-wider text-sage">Your recent scans</h2>
            <ul className="space-y-1.5">
              {recent.map((r) => (
                <li
                  key={r.id}
                  className="flex items-center justify-between gap-3 px-3 py-2 rounded-inner-panel bg-white/8 text-sm"
                >
                  <span className="truncate">
                    {r.name}
                    {r.tier ? <span className="text-sage"> · {r.tier}</span> : null}
                  </span>
                  <StatusPill status={r.status} />
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>

      {result && <ResultOverlay result={result} onDismiss={() => setResult(null)} />}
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
