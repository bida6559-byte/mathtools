import { config } from '../config.js';

/**
 * Sends one email through an HTTP email API. Render's free plan blocks
 * outbound SMTP, so we use HTTPS APIs only:
 *   - Brevo  (BREVO_API_KEY): free 300/day; works with a single verified sender address.
 *   - Resend (RESEND_API_KEY): needs a verified domain to send to other people.
 *
 * attachments: [{ filename, content: Buffer }]
 * Returns false (and sends nothing) when email is not configured.
 */
// Overridable for tests only (point at a local stand-in); production uses the real APIs.
const BREVO_URL = process.env.BREVO_API_URL || 'https://api.brevo.com/v3/smtp/email';
const RESEND_URL = process.env.RESEND_API_URL || 'https://api.resend.com/emails';

export async function sendEmail({ to, subject, html, text, attachments = [] }) {
  const { provider, apiKey, fromAddress, fromName } = config.email;
  if (!provider) return false;

  let res;
  if (provider === 'brevo') {
    res = await fetch(BREVO_URL, {
      method: 'POST',
      headers: { 'api-key': apiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        sender: { email: fromAddress, name: fromName },
        to: [{ email: to }],
        subject,
        htmlContent: html,
        textContent: text,
        ...(attachments.length
          ? { attachment: attachments.map((a) => ({ name: a.filename, content: a.content.toString('base64') })) }
          : {}),
      }),
      signal: AbortSignal.timeout(15_000),
    });
  } else {
    res = await fetch(RESEND_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: `${fromName} <${fromAddress}>`,
        to: [to],
        subject,
        html,
        text,
        attachments: attachments.map((a) => ({ filename: a.filename, content: a.content.toString('base64') })),
      }),
      signal: AbortSignal.timeout(15_000),
    });
  }

  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`${provider} rejected the email (${res.status}): ${detail.slice(0, 300)}`);
  }
  return true;
}
