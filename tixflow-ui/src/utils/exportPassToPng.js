/**
 * Draws the digital pass (with its QR code) onto an offscreen canvas and
 * returns it as a PNG Blob. `qrCanvas` is a <canvas> rendered by QRCodeCanvas;
 * drawing canvas-to-canvas never taints, unlike SVG images in Safari.
 */
export async function renderPassPng({ pass, event, qrCanvas, heroUrl = '/hero-bg.jpg' }) {
  const styles = getComputedStyle(document.documentElement);
  const token = (name, fallback) => styles.getPropertyValue(name).trim() || fallback;

  const colors = {
    forest: token('--color-forest', '#122314'),
    ink: token('--color-ink', '#273f2b'),
    neon: token('--color-neon', '#68ef3f'),
    mint: token('--color-mint', '#e7f9dd'),
    paper: token('--color-paper', '#f2f5eb'),
    muted: token('--color-muted', '#7e8371'),
    rule: token('--color-rule', '#d9deca'),
    white: token('--color-white', '#ffffff'),
  };

  const width = 760;
  const height = 1040;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  // Outer botanical paper backdrop
  ctx.fillStyle = colors.paper;
  ctx.fillRect(0, 0, width, height);

  // Pass card container
  const cardX = 40;
  const cardY = 40;
  const cardW = width - 80;
  const cardH = height - 80;
  const radius = 24;

  const drawRoundedRect = (x, y, w, h, r) => {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  };

  ctx.save();
  drawRoundedRect(cardX, cardY, cardW, cardH, radius);
  ctx.clip();

  // White card body
  ctx.fillStyle = colors.white;
  ctx.fillRect(cardX, cardY, cardW, cardH);

  // Top forest header banner with blended hero image
  const headerH = 260;
  ctx.fillStyle = colors.forest;
  ctx.fillRect(cardX, cardY, cardW, headerH);

  await new Promise((resolve) => {
    const bgImg = new Image();
    bgImg.crossOrigin = 'anonymous';
    bgImg.onload = () => {
      ctx.save();
      ctx.beginPath();
      ctx.rect(cardX, cardY, cardW, headerH);
      ctx.clip();

      const scale = Math.max(cardW / bgImg.width, headerH / bgImg.height);
      const drawW = bgImg.width * scale;
      const drawH = bgImg.height * scale;
      const drawX = cardX + (cardW - drawW) / 2;
      ctx.drawImage(bgImg, drawX, cardY, drawW, drawH);

      const grad = ctx.createLinearGradient(0, cardY, 0, cardY + headerH);
      grad.addColorStop(0, 'rgba(18, 35, 20, 0.35)');
      grad.addColorStop(0.55, 'rgba(18, 35, 20, 0.72)');
      grad.addColorStop(1, 'rgba(18, 35, 20, 0.92)');
      ctx.fillStyle = grad;
      ctx.fillRect(cardX, cardY, cardW, headerH);
      ctx.restore();
      resolve();
    };
    bgImg.onerror = () => resolve();
    bgImg.src = heroUrl;
  });

  // Neon brand pill in header
  ctx.fillStyle = colors.neon;
  drawRoundedRect(cardX + 40, cardY + 36, 150, 34, 17);
  ctx.fill();
  ctx.fillStyle = colors.ink;
  ctx.font = '700 14px Inter, Arial, sans-serif';
  ctx.fillText('GPM DINNER', cardX + 66, cardY + 58);

  // Reference code badge
  ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
  drawRoundedRect(cardX + cardW - 160, cardY + 36, 120, 34, 17);
  ctx.fill();
  ctx.fillStyle = colors.white;
  ctx.font = '600 15px Inter, Arial, sans-serif';
  ctx.fillText(pass.refCode, cardX + cardW - 134, cardY + 58);

  // Event Title (auto-wrap if long)
  ctx.fillStyle = colors.white;
  ctx.font = '700 32px "Lilita One", Inter, Arial, sans-serif';
  const words = event.title.toUpperCase().split(' ');
  let line = '';
  let titleY = cardY + 116;
  const maxTitleWidth = cardW - 80;
  for (let i = 0; i < words.length; i += 1) {
    const testLine = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(testLine).width > maxTitleWidth && line) {
      ctx.fillText(line, cardX + 40, titleY);
      line = words[i];
      titleY += 36;
    } else {
      line = testLine;
    }
  }
  if (line) {
    ctx.fillText(line, cardX + 40, titleY);
  }

  // Event Date & Venue
  ctx.fillStyle = colors.mint;
  ctx.font = '500 17px Inter, Arial, sans-serif';
  ctx.fillText(`${event.date}  ·  ${event.venue}`, cardX + 40, cardY + 180);

  // Tier pill
  ctx.fillStyle = colors.mint;
  drawRoundedRect(cardX + 40, cardY + 198, 190, 34, 17);
  ctx.fill();
  ctx.fillStyle = colors.ink;
  ctx.font = '600 14px Inter, Arial, sans-serif';
  ctx.fillText(pass.tierName.toUpperCase(), cardX + 58, cardY + 220);

  // Attendee metadata grid
  const infoY = cardY + headerH + 54;
  ctx.fillStyle = colors.muted;
  ctx.font = '500 13px Inter, Arial, sans-serif';
  ctx.fillText('ATTENDEE', cardX + 40, infoY);
  ctx.fillText('REFERENCE', cardX + cardW - 200, infoY);

  ctx.fillStyle = colors.ink;
  ctx.font = '600 22px Inter, Arial, sans-serif';
  ctx.fillText(pass.attendee, cardX + 40, infoY + 34);
  ctx.fillText(pass.refCode, cardX + cardW - 200, infoY + 34);

  // Tear line
  const tearY = cardY + 460;
  ctx.strokeStyle = colors.rule;
  ctx.lineWidth = 2;
  ctx.setLineDash([10, 8]);
  ctx.beginPath();
  ctx.moveTo(cardX + 24, tearY);
  ctx.lineTo(cardX + cardW - 24, tearY);
  ctx.stroke();
  ctx.setLineDash([]);

  // QR code on a white quiet zone so scanners read it reliably
  if (qrCanvas) {
    const qrSize = 310;
    const pad = 14;
    const qrX = (width - qrSize) / 2;
    const qrY = tearY + 52;
    ctx.fillStyle = colors.white;
    ctx.fillRect(qrX - pad, qrY - pad, qrSize + pad * 2, qrSize + pad * 2);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(qrCanvas, qrX, qrY, qrSize, qrSize);
    ctx.imageSmoothingEnabled = true;
  }

  // Footer instruction
  ctx.fillStyle = colors.muted;
  ctx.font = '500 16px Inter, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`Present this QR code at the ${event.venue} entrance`, width / 2, cardY + cardH - 54);
  ctx.textAlign = 'left';

  ctx.restore();

  // Side cutouts matching ticket notches
  ctx.fillStyle = colors.paper;
  ctx.beginPath();
  ctx.arc(cardX, cardY + 460, 18, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cardX + cardW, cardY + 460, 18, 0, Math.PI * 2);
  ctx.fill();

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Could not create the pass image.'))),
      'image/png'
    );
  });
}

export function passFileName(pass) {
  return `GPM-Dinner-Pass-${pass.refCode.replace(/[^a-zA-Z0-9-]/g, '')}.png`;
}

/**
 * Saves the pass image in the way the device supports best:
 *  - phones/tablets: the native share sheet ("Save Image" → Photos on iPhone),
 *    because iOS and in-app browsers (WhatsApp, Instagram) ignore downloads;
 *  - everything else: a normal file download.
 * Returns 'shared' | 'downloaded' | 'cancelled'.
 */
export async function savePassImage(blob, fileName) {
  const file = new File([blob], fileName, { type: 'image/png' });
  const touchDevice = window.matchMedia?.('(pointer: coarse)').matches;

  if (touchDevice && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'GPM Dinner Pass' });
      return 'shared';
    } catch (err) {
      if (err?.name === 'AbortError') return 'cancelled';
      // Share failed for another reason; fall back to a download below.
    }
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Revoke later; revoking immediately can cancel the download in some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return 'downloaded';
}
