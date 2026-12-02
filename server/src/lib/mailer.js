import nodemailer from 'nodemailer';
import { config } from '../config.js';

const { host, port, user, pass, from } = config.smtp;

export const mailerEnabled = Boolean(host && user && pass && from);

const transporter = mailerEnabled
  ? nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user, pass },
    })
  : null;

export async function sendMail({ to, subject, text, html }) {
  if (!transporter) {
    if (config.isProd) throw new Error('SMTP is not configured');
    console.log(`[mail:dev] To: ${to}\nSubject: ${subject}\n${text}`);
    return;
  }
  await transporter.sendMail({ from, to, subject, text, html });
}
