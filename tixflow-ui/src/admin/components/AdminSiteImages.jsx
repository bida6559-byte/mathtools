import { useCallback, useEffect, useRef, useState } from 'react';
import { ImageUp, RotateCcw } from 'lucide-react';
import { adminApi, apiUrl } from '../../lib/api';
import { DEFAULT_IMAGES } from '../../lib/siteImages';

const SLOTS = [
  {
    id: 'hero',
    title: 'Banner image',
    help: 'Top of the ticket page and on every digital pass. A wide photo works best.',
    maxSize: 1600,
    type: 'image/jpeg',
    previewClass: 'w-full aspect-[16/9] object-cover object-top rounded-inner-panel',
  },
  {
    id: 'logo',
    title: 'Logo',
    help: 'Shown in the site header. A square image works best.',
    maxSize: 512,
    type: 'image/png',
    previewClass: 'w-24 h-24 object-contain rounded-full bg-white border border-rule p-1',
  },
];

const MAX_UPLOAD_BYTES = 880 * 1024;

/**
 * Shrinks a picked photo in the browser before uploading: phone photos are
 * often 4–12 MB; the site only needs ~1600px. Keeps the upload fast and
 * under the server's 900 KB limit.
 */
async function compressImage(file, { maxSize, type }) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSize / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();

  const toBlob = (mime, quality) =>
    new Promise((resolve) => canvas.toBlob(resolve, mime, quality));

  let blob = await toBlob(type, 0.86);
  // Too big (e.g. a detailed PNG logo)? Fall back to JPEG and lower quality.
  for (const quality of [0.8, 0.7, 0.6]) {
    if (blob && blob.size <= MAX_UPLOAD_BYTES) break;
    blob = await toBlob('image/jpeg', quality);
  }
  if (!blob || blob.size > MAX_UPLOAD_BYTES) {
    throw new Error('This image is too detailed to upload. Try a smaller photo.');
  }
  return blob;
}

/** Admin → Config → Website images: replace the banner and logo without a redeploy. */
export default function AdminSiteImages({ onNotify, onError }) {
  const [media, setMedia] = useState(null);
  const [busySlot, setBusySlot] = useState(null);
  const inputs = useRef({});

  const load = useCallback(async () => {
    try {
      setMedia((await adminApi.getMedia()).media);
    } catch (err) {
      onError?.(err);
    }
  }, [onError]);

  useEffect(() => {
    load();
  }, [load]);

  const handleFile = async (slot, file) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onError?.(new Error('Please choose an image file.'));
      return;
    }
    setBusySlot(slot.id);
    try {
      const blob = await compressImage(file, slot);
      const res = await adminApi.uploadMedia(slot.id, blob);
      setMedia(res.media);
      onNotify?.(`${slot.title} updated (${Math.round(res.size / 1024)} KB). It's live on the site now.`);
    } catch (err) {
      onError?.(err);
    } finally {
      setBusySlot(null);
      if (inputs.current[slot.id]) inputs.current[slot.id].value = '';
    }
  };

  const reset = async (slot) => {
    if (!window.confirm(`Go back to the original ${slot.title.toLowerCase()}?`)) return;
    setBusySlot(slot.id);
    try {
      const res = await adminApi.deleteMedia(slot.id);
      setMedia(res.media);
      onNotify?.(`${slot.title} reset to the original.`);
    } catch (err) {
      onError?.(err);
    } finally {
      setBusySlot(null);
    }
  };

  return (
    <section className="rounded-inner-panel bg-white border border-rule p-4 space-y-4 shadow-culture-card">
      <div>
        <h2 className="text-base font-semibold text-ink">Website images</h2>
        <p className="text-xs text-muted mt-0.5">
          Upload a new image and it appears on the ticket site straight away. Photos are resized
          automatically.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {SLOTS.map((slot) => {
          const custom = media?.[slot.id];
          const src = custom ? apiUrl(custom) : DEFAULT_IMAGES[slot.id];
          const busy = busySlot === slot.id;
          return (
            <div key={slot.id} className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-ink">{slot.title}</h3>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                    custom ? 'bg-mint text-active-green' : 'bg-paper border border-rule text-muted'
                  }`}
                >
                  {custom ? 'Custom' : 'Original'}
                </span>
              </div>
              <div className={slot.id === 'logo' ? 'flex justify-center py-2' : ''}>
                <img src={src} alt={`Current ${slot.title.toLowerCase()}`} className={slot.previewClass} />
              </div>
              <p className="text-xs text-muted">{slot.help}</p>
              <input
                ref={(el) => {
                  inputs.current[slot.id] = el;
                }}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
                className="hidden"
                onChange={(e) => handleFile(slot, e.target.files?.[0])}
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => inputs.current[slot.id]?.click()}
                  className="flex-1 h-10 rounded-action bg-neon hover:bg-neon-hover disabled:opacity-60 text-ink text-sm font-semibold inline-flex items-center justify-center gap-2"
                >
                  <ImageUp className="w-4 h-4" />
                  <span>{busy ? 'Working…' : 'Upload new'}</span>
                </button>
                {custom && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => reset(slot)}
                    title="Reset to the original image"
                    className="h-10 px-3 rounded-action border border-rule bg-white text-muted hover:text-ink disabled:opacity-60 inline-flex items-center gap-1.5 text-sm"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Reset</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
