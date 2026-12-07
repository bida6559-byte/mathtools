/**
 * Keeps every page at 100% zoom on all browsers (ticket site, admin, scanner).
 *
 * The viewport meta tag (user-scalable=no) is enough for Android Chrome, but
 * iOS Safari ignores it, and desktop browsers zoom with a trackpad pinch or
 * Ctrl + scroll / Ctrl + plus. This blocks those gestures. Double-tap zoom is
 * handled in CSS (touch-action: manipulation), and iPhone's zoom-on-focus is
 * avoided by keeping form fields at 16px on touch screens (see index.css).
 */
export function lockZoom() {
  if (typeof window === 'undefined' || window.__gpmZoomLocked) return;
  window.__gpmZoomLocked = true;

  const block = (event) => event.preventDefault();
  const active = { passive: false };

  // iOS Safari pinch gestures.
  ['gesturestart', 'gesturechange', 'gestureend'].forEach((type) =>
    document.addEventListener(type, block, active)
  );

  // Two-finger pinch on any touch screen (one-finger scrolling is untouched).
  document.addEventListener(
    'touchmove',
    (event) => {
      if (event.touches.length > 1 || (typeof event.scale === 'number' && event.scale !== 1)) {
        event.preventDefault();
      }
    },
    active
  );

  // Desktop: trackpad pinch arrives as Ctrl + wheel; also Ctrl/Cmd + scroll.
  window.addEventListener(
    'wheel',
    (event) => {
      if (event.ctrlKey || event.metaKey) event.preventDefault();
    },
    active
  );

  // Desktop: Ctrl/Cmd + plus, minus, 0.
  window.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && ['+', '-', '=', '0', '_'].includes(event.key)) {
      event.preventDefault();
    }
  });
}
