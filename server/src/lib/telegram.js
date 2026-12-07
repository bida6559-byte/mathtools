import { config } from '../config.js';

/**
 * Minimal Telegram Bot API client (no extra dependency).
 * https://core.telegram.org/bots/api
 */

export const telegramEnabled = () => Boolean(config.telegram.botToken);

async function call(method, params, { form } = {}) {
  const url = `${config.telegram.apiBase}/bot${config.telegram.botToken}/${method}`;
  const res = await fetch(url, {
    method: 'POST',
    ...(form
      ? { body: form }
      : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(params || {}) }),
    signal: AbortSignal.timeout(20_000),
  });
  const json = await res.json().catch(() => null);
  if (!json?.ok) {
    const err = new Error(`Telegram ${method} failed: ${json?.description || res.status}`);
    err.telegramCode = json?.error_code;
    throw err;
  }
  return json.result;
}

export const escapeHtml = (s) =>
  String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);

export function sendMessage(chatId, text, extra = {}) {
  return call('sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
    ...extra,
  });
}

export function editMessageText(chatId, messageId, text, extra = {}) {
  return call('editMessageText', {
    chat_id: chatId,
    message_id: messageId,
    text,
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
    ...extra,
  }).catch((err) => {
    // "message is not modified" is harmless (user tapped the same button twice).
    if (!/not modified/i.test(err.message)) throw err;
  });
}

export function answerCallbackQuery(callbackQueryId, text) {
  return call('answerCallbackQuery', { callback_query_id: callbackQueryId, ...(text ? { text } : {}) }).catch(
    () => {}
  );
}

/** Sends a PNG (Buffer) as a photo with an HTML caption. */
export function sendPhoto(chatId, pngBuffer, caption, filename = 'pass.png') {
  const form = new FormData();
  form.append('chat_id', String(chatId));
  form.append('caption', caption);
  form.append('parse_mode', 'HTML');
  form.append('photo', new Blob([pngBuffer], { type: 'image/png' }), filename);
  return call('sendPhoto', null, { form });
}

export const getMe = () => call('getMe');

export function setWebhook(url) {
  return call('setWebhook', {
    url,
    secret_token: config.telegram.webhookSecret,
    allowed_updates: ['message', 'callback_query'],
    drop_pending_updates: false,
  });
}

export function setMyCommands() {
  return call('setMyCommands', {
    commands: [
      { command: 'start', description: 'Buy tickets' },
      { command: 'mytickets', description: 'Show passes bought in this chat' },
      { command: 'recover', description: 'Get passes bought on the website' },
      { command: 'cancel', description: 'Cancel the current purchase' },
      { command: 'help', description: 'How this bot works' },
    ],
  });
}
