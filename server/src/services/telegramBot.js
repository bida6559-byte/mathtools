import { FieldValue } from 'firebase-admin/firestore';
import { z } from 'zod';
import { config } from '../config.js';
import { db, refs } from '../firebase.js';
import { toGhs } from '../lib/format.js';
import {
  answerCallbackQuery,
  editMessageText,
  escapeHtml,
  getMe,
  sendMessage,
  sendPhoto,
  setMyCommands,
  setWebhook,
  telegramEnabled,
} from '../lib/telegram.js';
import { getEvent, getSettings, getTiers, serializePublicTier } from './catalog.js';
import { createOrder, refreshOrder } from './orders.js';
import { passQrPng } from './passEmail.js';
import { redeemInvite, removeContact } from './adminNotify.js';

/**
 * Telegram bot: the same ticket purchase flow as the website.
 *
 *   /start → pick ticket types and quantities → name → phone → email → member?
 *   → summary with the server's total → Paystack payment link
 *   → passes (signed QR images) sent here once Paystack confirms the payment.
 *
 * Prices, availability and pass issuing all go through the same server code
 * as the website, so the bot can't charge differently or skip a payment check.
 * Each chat's progress is a Firestore doc (telegramSessions/{chatId}).
 */

const MAX_DELIVERY_ATTEMPTS = 3;
const DELIVERY_STALE_MS = 5 * 60 * 1000;
const MYTICKETS_COOLDOWN_MS = 30 * 1000;

let botLink = null; // https://t.me/<username>, learned at startup

/** The bot's t.me link, or null until it has started (or when the bot is off). */
export const getBotLink = () => botLink;

const nameSchema = z.string().trim().min(2).max(100);
const phoneSchema = z.string().trim().regex(/^\+?[\d\s-]{9,18}$/);
const emailSchema = z.email().trim().toLowerCase().max(254);

const money = (currency, amount) => `${currency} ${Number(amount).toFixed(2)}`;
const cartCount = (cart) => Object.values(cart || {}).reduce((sum, n) => sum + n, 0);

// ---- Startup -----------------------------------------------------------------

/** Registers the webhook and command menu. Safe to call on every boot. */
export async function initTelegramBot() {
  if (!telegramEnabled()) return;
  try {
    const me = await getMe();
    botLink = `https://t.me/${me.username}`;
    if (!config.publicApiUrl) {
      console.warn('[telegram] PUBLIC_API_URL / RENDER_EXTERNAL_URL unknown: webhook NOT registered.');
      return;
    }
    await setWebhook(`${config.publicApiUrl}/api/telegram/webhook`);
    await setMyCommands();
    console.log(`[telegram] bot @${me.username} ready (webhook registered)`);
  } catch (err) {
    console.error('[telegram] setup failed:', err.message);
  }
}

// ---- Sessions ----------------------------------------------------------------

async function loadSession(chatId) {
  const snap = await refs.telegramSession(chatId).get();
  return { state: 'idle', cart: {}, buyer: {}, ...(snap.data() || {}) };
}

function saveSession(chatId, patch) {
  return refs.telegramSession(chatId).set({ ...patch, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
}

/** Starts a fresh purchase but keeps the saved buyer details for next time. */
function resetPurchase(chatId) {
  return saveSession(chatId, {
    state: 'idle',
    cart: {},
    buyer: FieldValue.delete(),
    pendingReference: FieldValue.delete(),
  });
}

/** Telegram may redeliver an update; handle each update_id once per chat. */
function claimUpdate(chatId, updateId) {
  return db.runTransaction(async (tx) => {
    const ref = refs.telegramSession(chatId);
    const snap = await tx.get(ref);
    if ((snap.data()?.lastUpdateId || 0) >= updateId) return false;
    tx.set(ref, { lastUpdateId: updateId }, { merge: true });
    return true;
  });
}

// ---- Entry point ---------------------------------------------------------------

export async function handleUpdate(update) {
  const chat = update.message?.chat || update.callback_query?.message?.chat;
  if (!chat) return;
  if (chat.type !== 'private') {
    if (update.message?.text?.startsWith('/')) {
      await sendMessage(chat.id, 'Please message me directly to buy tickets.');
    }
    return;
  }
  if (!(await claimUpdate(chat.id, update.update_id))) return;

  try {
    if (update.callback_query) await handleCallback(update.callback_query);
    else if (update.message) await handleMessage(update.message);
  } catch (err) {
    console.error('[telegram] update failed', err);
    await sendMessage(
      chat.id,
      err.expose ? escapeHtml(err.message) : 'Sorry, something went wrong. Please try again, or tap /start.'
    ).catch(() => {});
  }
}

// ---- Messages (typed text, commands, shared contact) ------------------------------

async function handleMessage(message) {
  const chatId = message.chat.id;
  const text = (message.text || '').trim();
  const command = text.startsWith('/') ? text.split(/[\s@]/)[0].toLowerCase() : null;

  // Organiser invite link from the dashboard: t.me/<bot>?start=notify_<code>
  const startArg = command === '/start' ? text.split(/\s+/)[1] || '' : '';
  // "Recover on Telegram" button on the website: t.me/<bot>?start=recover
  if (startArg === 'recover') return startRecovery(chatId);
  if (startArg.startsWith('notify_')) {
    const outcome = await redeemInvite(startArg.slice('notify_'.length), message.chat, message.from);
    return sendMessage(
      chatId,
      outcome === 'added'
        ? 'You will now get a message here for every paid order. Send /stopnotices to stop.'
        : outcome === 'already'
          ? 'You already get order notices here. Send /stopnotices to stop.'
          : 'This invite link has expired or was already used. Ask an admin for a new one.'
    );
  }
  if (command === '/stopnotices') {
    const removed = await removeContact(chatId);
    return sendMessage(chatId, removed ? 'Order notices stopped for this chat.' : 'This chat was not getting order notices.');
  }
  if (command === '/start' || command === '/buy') {
    await resetPurchase(chatId);
    return showTicketMenu(chatId, await loadSession(chatId));
  }
  if (command === '/cancel') {
    await resetPurchase(chatId);
    return sendMessage(chatId, 'Purchase cancelled. Tap /start whenever you want to buy tickets.', {
      reply_markup: { remove_keyboard: true },
    });
  }
  if (command === '/mytickets') return sendMyTickets(chatId);
  if (command === '/help') return sendHelp(chatId);
  if (command === '/recover') return startRecovery(chatId);

  // Pass recovery: only a contact shared from the buyer's own Telegram account counts.
  const recoverySession = await loadSession(chatId);
  if (recoverySession.state === 'recover_phone') {
    if (!message.contact) {
      return sendMessage(
        chatId,
        'For your security, please tap <b>Share my phone number</b> below. Typed numbers can’t be used for recovery.',
        { reply_markup: recoverKeyboard() }
      );
    }
    if (message.contact.user_id !== message.from?.id) {
      return sendMessage(chatId, 'Please share <b>your own</b> number with the button below, not someone else’s contact.', {
        reply_markup: recoverKeyboard(),
      });
    }
    return recoverByPhone(chatId, message.contact.phone_number);
  }

  const session = await loadSession(chatId);

  if (session.state === 'name') {
    const parsed = nameSchema.safeParse(text);
    if (!parsed.success) return sendMessage(chatId, 'Please type the attendee’s full name (at least 2 letters).');
    await saveSession(chatId, { state: 'phone', buyer: { ...session.buyer, fullName: parsed.data } });
    return askPhone(chatId);
  }

  if (session.state === 'phone') {
    let phone = message.contact?.phone_number || text;
    if (message.contact && !phone.startsWith('+')) phone = `+${phone}`;
    const parsed = phoneSchema.safeParse(phone);
    if (!parsed.success) {
      return sendMessage(chatId, 'That doesn’t look like a phone number. Tap the button below or type it, e.g. 024 123 4567.');
    }
    await saveSession(chatId, { state: 'email', buyer: { ...session.buyer, phone: parsed.data } });
    return sendMessage(chatId, 'What’s your <b>email address</b>? We’ll also send your passes there.', {
      reply_markup: { remove_keyboard: true },
    });
  }

  if (session.state === 'email') {
    const parsed = emailSchema.safeParse(text);
    if (!parsed.success) return sendMessage(chatId, 'Please type a valid email address, e.g. kwame@gmail.com.');
    await saveSession(chatId, { state: 'membership', buyer: { ...session.buyer, email: parsed.data } });
    return sendMessage(chatId, 'Are you a member?', {
      reply_markup: {
        inline_keyboard: [
          [
            { text: 'Yes, member', callback_data: 'member:member' },
            { text: 'No, non-member', callback_data: 'member:non-member' },
          ],
        ],
      },
    });
  }

  if (session.state === 'awaiting_payment' && session.pendingReference) {
    return sendMessage(chatId, 'Your payment link is above. After paying, tap <b>I’ve paid — check status</b>.', {
      reply_markup: {
        inline_keyboard: [[{ text: 'I’ve paid, check status', callback_data: `check:${session.pendingReference}` }]],
      },
    });
  }

  return showTicketMenu(chatId, session);
}

// ---- Button taps -----------------------------------------------------------------

async function handleCallback(cb) {
  const chatId = cb.message.chat.id;
  const messageId = cb.message.message_id;
  const [action, ...args] = String(cb.data || '').split(':');
  const session = await loadSession(chatId);

  switch (action) {
    case 'menu':
      await answerCallbackQuery(cb.id);
      return showTicketMenu(chatId, session, messageId);

    case 'tier': {
      await answerCallbackQuery(cb.id);
      return askQuantity(chatId, session, args[0], messageId);
    }

    case 'qty': {
      const [tierId, n] = args;
      const quantity = Number(n);
      const tiers = await getTiers();
      const tier = tiers.find((t) => t.id === tierId);
      if (!tier || !Number.isInteger(quantity) || quantity < 0) {
        await answerCallbackQuery(cb.id, 'That option is no longer available.');
        return showTicketMenu(chatId, session, messageId);
      }
      const cart = { ...(session.cart || {}) };
      if (quantity === 0) delete cart[tierId];
      else cart[tierId] = quantity;
      if (cartCount(cart) > config.maxTicketsPerOrder) {
        await answerCallbackQuery(cb.id, `You can buy at most ${config.maxTicketsPerOrder} tickets per order.`);
        return null;
      }
      await saveSession(chatId, { cart, state: 'idle' });
      await answerCallbackQuery(cb.id, quantity ? 'Added' : 'Removed');
      return showCart(chatId, cart, messageId);
    }

    case 'checkout': {
      await answerCallbackQuery(cb.id);
      if (!cartCount(session.cart)) return showTicketMenu(chatId, session, messageId);
      const saved = session.profile;
      if (saved?.fullName && saved?.phone && saved?.email) {
        await saveSession(chatId, { state: 'idle' });
        return editMessageText(
          chatId,
          messageId,
          `Use the same details as last time?\n\nName: ${escapeHtml(saved.fullName)}\nPhone: ${escapeHtml(saved.phone)}\nEmail: ${escapeHtml(saved.email)}`,
          {
            reply_markup: {
              inline_keyboard: [
                [{ text: 'Yes, use these', callback_data: 'usesaved' }],
                [{ text: 'Enter new details', callback_data: 'details' }],
              ],
            },
          }
        );
      }
      return startDetails(chatId);
    }

    case 'usesaved':
      await answerCallbackQuery(cb.id);
      await saveSession(chatId, { state: 'membership', buyer: { ...session.profile } });
      return showSummary(chatId, { ...session, buyer: { ...session.profile } });

    case 'details':
      await answerCallbackQuery(cb.id);
      return startDetails(chatId);

    case 'member': {
      const membership = args[0] === 'non-member' ? 'non-member' : 'member';
      await answerCallbackQuery(cb.id);
      const buyer = { ...session.buyer, membership };
      await saveSession(chatId, { state: 'confirm', buyer });
      return showSummary(chatId, { ...session, buyer });
    }

    case 'pay':
      await answerCallbackQuery(cb.id, 'Creating your payment link…');
      return startPayment(chatId, session);

    case 'check':
      return checkPayment(chatId, cb, args.join(':'));

    case 'recover':
      await answerCallbackQuery(cb.id);
      return startRecovery(chatId);

    case 'reset':
      await answerCallbackQuery(cb.id, 'Started over');
      await resetPurchase(chatId);
      return showTicketMenu(chatId, await loadSession(chatId), messageId);

    default:
      await answerCallbackQuery(cb.id);
      return showTicketMenu(chatId, session);
  }
}

// ---- Screens ---------------------------------------------------------------------

async function showTicketMenu(chatId, session, editMessageId) {
  const [event, tiers, settings] = await Promise.all([getEvent(), getTiers(), getSettings()]);
  const salesOpen = settings.salesOpen !== false;
  const publicTiers = tiers.map(serializePublicTier);
  const onSale = publicTiers.filter((t) => !t.soldOut);
  const soldOut = publicTiers.filter((t) => t.soldOut);

  const lines = [
    `<b>${escapeHtml(event.title)}</b>`,
    event.subtitle ? `<i>${escapeHtml(event.subtitle)}</i>` : null,
    '',
    `Date: ${escapeHtml(event.date)}${event.gatesOpen ? ` · ${escapeHtml(event.gatesOpen)}` : ''}`,
    `Venue: ${escapeHtml(event.venue)}`,
    '',
    !salesOpen
      ? '<b>Ticket sales are closed.</b>'
      : onSale.length
        ? 'Choose a ticket type:'
        : 'All tickets are sold out. Thank you!',
    soldOut.length ? `<i>Sold out: ${soldOut.map((t) => escapeHtml(t.name)).join(', ')}</i>` : null,
    '',
    'Already bought? Tap /mytickets for passes bought here, or /recover for passes bought on the website.',
  ].filter((l) => l !== null);

  // Closed sales: no ticket buttons, only recovery.
  const keyboard = (salesOpen ? onSale : []).map((t) => [
    { text: `${t.name} · ${money(event.currency, t.price)}`, callback_data: `tier:${t.id}` },
  ]);
  const inCart = salesOpen ? cartCount(session.cart) : 0;
  if (inCart) keyboard.push([{ text: `Continue with ${inCart} ticket${inCart === 1 ? '' : 's'}`, callback_data: 'checkout' }]);
  keyboard.push([{ text: 'Recover passes bought online', callback_data: 'recover' }]);

  const text = lines.join('\n');
  const markup = { reply_markup: { inline_keyboard: keyboard } };
  return editMessageId ? editMessageText(chatId, editMessageId, text, markup) : sendMessage(chatId, text, markup);
}

async function askQuantity(chatId, session, tierId, messageId) {
  const [event, tiers] = await Promise.all([getEvent(), getTiers()]);
  const tier = tiers.map(serializePublicTier).find((t) => t.id === tierId);
  if (!tier || tier.soldOut) return showTicketMenu(chatId, session, messageId);

  const otherTickets = cartCount(session.cart) - (session.cart?.[tierId] || 0);
  const max = Math.min(tier.available, config.maxTicketsPerOrder - otherTickets);
  if (max <= 0) {
    return editMessageText(chatId, messageId, `You can buy at most ${config.maxTicketsPerOrder} tickets per order.`, {
      reply_markup: { inline_keyboard: [[{ text: 'Back', callback_data: 'menu' }]] },
    });
  }

  const buttons = Array.from({ length: max }, (_, i) => ({ text: String(i + 1), callback_data: `qty:${tierId}:${i + 1}` }));
  const rows = [];
  for (let i = 0; i < buttons.length; i += 5) rows.push(buttons.slice(i, i + 5));
  if (session.cart?.[tierId]) rows.push([{ text: `Remove ${tier.name}`, callback_data: `qty:${tierId}:0` }]);
  rows.push([{ text: 'Back', callback_data: 'menu' }]);

  return editMessageText(
    chatId,
    messageId,
    `How many <b>${escapeHtml(tier.name)}</b> tickets?\n${money(event.currency, tier.price)} each${
      tier.description ? `\n<i>${escapeHtml(tier.description)}</i>` : ''
    }`,
    { reply_markup: { inline_keyboard: rows } }
  );
}

async function cartLines(cart) {
  const [event, tiers, settings] = await Promise.all([getEvent(), getTiers(), getSettings()]);
  const feeBps = settings.serviceFeeBps;
  const lines = [];
  let subtotal = 0;
  for (const [tierId, qty] of Object.entries(cart || {})) {
    const tier = tiers.find((t) => t.id === tierId);
    if (!tier) continue;
    const price = toGhs(tier.pricePesewas);
    subtotal += price * qty;
    lines.push(`• ${qty} × ${escapeHtml(tier.name)} — ${money(event.currency, price * qty)}`);
  }
  // Same rounding as the server (whole pesewas).
  const fee = Math.round(subtotal * 100 * feeBps / 10_000) / 100;
  return { event, lines, subtotal, fee, total: subtotal + fee, feePercent: feeBps / 100 };
}

async function showCart(chatId, cart, messageId) {
  const { event, lines, total, feePercent } = await cartLines(cart);
  const keyboard = [[{ text: 'Add another ticket type', callback_data: 'menu' }]];
  if (lines.length) keyboard.unshift([{ text: 'Continue', callback_data: 'checkout' }]);
  keyboard.push([{ text: 'Start over', callback_data: 'reset' }]);
  const text = lines.length
    ? `<b>Your tickets</b>\n${lines.join('\n')}\n\nEstimated total: <b>${money(event.currency, total)}</b> (incl. ${feePercent}% service fee)`
    : 'Your cart is empty.';
  return editMessageText(chatId, messageId, text, { reply_markup: { inline_keyboard: keyboard } });
}

async function startDetails(chatId) {
  await saveSession(chatId, { state: 'name', buyer: {} });
  return sendMessage(chatId, 'What’s the attendee’s <b>full name</b>?', {
    reply_markup: { force_reply: true, input_field_placeholder: 'e.g. Kwame Mensah' },
  });
}

function askPhone(chatId) {
  return sendMessage(chatId, 'What’s your <b>phone number</b>? Tap the button below, or type it.', {
    reply_markup: {
      keyboard: [[{ text: 'Share my phone number', request_contact: true }]],
      resize_keyboard: true,
      one_time_keyboard: true,
      input_field_placeholder: '024 123 4567',
    },
  });
}

async function showSummary(chatId, session) {
  const { event, lines, total, feePercent } = await cartLines(session.cart);
  if (!lines.length) return showTicketMenu(chatId, session);
  const b = session.buyer || {};
  const text = [
    '<b>Check your order</b>',
    '',
    ...lines,
    '',
    `Name: ${escapeHtml(b.fullName)}`,
    `Phone: ${escapeHtml(b.phone)}`,
    `Email: ${escapeHtml(b.email)}`,
    `Membership: ${b.membership === 'member' ? 'Member' : 'Non-member'}`,
    '',
    `Total: <b>${money(event.currency, total)}</b> (incl. ${feePercent}% service fee)`,
  ].join('\n');
  await saveSession(chatId, { state: 'confirm' });
  return sendMessage(chatId, text, {
    reply_markup: {
      inline_keyboard: [
        [{ text: `Pay ${money(event.currency, total)}`, callback_data: 'pay' }],
        [
          { text: 'Change details', callback_data: 'details' },
          { text: 'Start over', callback_data: 'reset' },
        ],
      ],
    },
  });
}

async function startPayment(chatId, session) {
  const b = session.buyer || {};
  if (!cartCount(session.cart) || !b.fullName || !b.phone || !b.email || !b.membership) {
    return showTicketMenu(chatId, session);
  }

  let order;
  try {
    order = await createOrder({
      items: session.cart,
      buyer: { fullName: b.fullName, phone: b.phone, email: b.email, membership: b.membership },
      paymentMethod: 'any',
      origin: {
        source: 'telegram',
        telegramChatId: chatId,
        callbackUrl: botLink || undefined,
        cancelUrl: botLink || undefined, // Cancel on Paystack returns to the bot
      },
    });
  } catch (err) {
    if (err.status === 409 || err.status === 400 || err.status === 403) {
      await saveSession(chatId, { state: 'idle', cart: {} });
      await sendMessage(chatId, `${escapeHtml(err.message)}\nPlease choose again.`);
      return showTicketMenu(chatId, await loadSession(chatId));
    }
    throw err;
  }

  await saveSession(chatId, {
    state: 'awaiting_payment',
    pendingReference: order.reference,
    // Remember the buyer for next time ("use the same details?").
    profile: { fullName: b.fullName, phone: b.phone, email: b.email, membership: b.membership },
  });

  return sendMessage(
    chatId,
    [
      `Tap below to pay <b>${money(order.currency, order.total)}</b> securely with Paystack (Mobile Money or card).`,
      '',
      'Your passes will appear here as soon as the payment is confirmed. Your tickets are held for ' +
        `${config.reservationMinutes} minutes.`,
    ].join('\n'),
    {
      reply_markup: {
        inline_keyboard: [
          [{ text: `Pay ${money(order.currency, order.total)}`, url: order.authorizationUrl }],
          [{ text: 'I’ve paid, check status', callback_data: `check:${order.reference}` }],
        ],
      },
    }
  );
}

async function checkPayment(chatId, cb, reference) {
  const snap = await refs.order(reference).get();
  // Only the chat that started the order can check it.
  if (!snap.exists || snap.data().telegramChatId !== String(chatId)) {
    return answerCallbackQuery(cb.id, 'Order not found.');
  }
  const order = await refreshOrder(reference);
  if (order.status === 'paid') {
    await answerCallbackQuery(cb.id, 'Payment confirmed!');
    return deliverOrderToTelegram(reference);
  }
  if (order.status === 'failed') {
    await answerCallbackQuery(cb.id);
    await resetPurchase(chatId);
    return sendMessage(chatId, 'The payment didn’t go through, so no tickets were issued. Tap /start to try again.');
  }
  return answerCallbackQuery(
    cb.id,
    'Still waiting for Paystack. If you approved the payment, try again in a moment.'
  );
}

// ---- Pass delivery -----------------------------------------------------------------

function passCaption(pass, event) {
  return [
    `<b>${escapeHtml(pass.attendee)}</b>`,
    `${escapeHtml(pass.tierName)} · <code>${escapeHtml(pass.refCode)}</code>`,
    `${escapeHtml(event.title)}`,
    `${escapeHtml(event.date)} · ${escapeHtml(event.venue)}`,
    'Show this QR code at the gate. It can be scanned once.',
  ].join('\n');
}

async function sendPasses(chatId, passes, event) {
  for (const pass of passes) {
    await sendPhoto(chatId, await passQrPng(pass.refCode), passCaption(pass, event), `${pass.refCode.replace(/^#/, '')}.png`);
  }
}

async function loadPasses(refCodes) {
  if (!refCodes?.length) return [];
  const snaps = await db.getAll(...refCodes.map((c) => refs.pass(c)));
  return snaps.filter((s) => s.exists).map((s) => s.data());
}

/** Claims the delivery so the webhook and a "check status" tap can't both send the passes. */
function claimDelivery(reference) {
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(refs.order(reference));
    if (!snap.exists) return null;
    const order = snap.data();
    const state = order.telegramDelivery || {};
    if (order.status !== 'paid' || !order.telegramChatId || state.status === 'sent') return null;
    if (state.status === 'sending' && Date.now() - (state.startedAt || 0) < DELIVERY_STALE_MS) return null;
    if ((state.attempts || 0) >= MAX_DELIVERY_ATTEMPTS) return null;
    tx.update(snap.ref, {
      telegramDelivery: { status: 'sending', attempts: (state.attempts || 0) + 1, startedAt: Date.now() },
    });
    return order;
  });
}

export async function deliverOrderToTelegram(reference) {
  const order = await claimDelivery(reference);
  if (!order) return;
  const attempts = (order.telegramDelivery?.attempts || 0) + 1;
  const chatId = order.telegramChatId;
  try {
    const [event, passes] = await Promise.all([getEvent(), loadPasses(order.passRefs)]);
    await sendMessage(
      chatId,
      `<b>Payment confirmed.</b> Here ${passes.length === 1 ? 'is your pass' : `are your ${passes.length} passes`}.\n` +
        'Keep them here, or save the images. Type /mytickets any time to see them again.'
    );
    await sendPasses(chatId, passes, event);
    await refs.order(reference).update({ telegramDelivery: { status: 'sent', attempts, sentAt: new Date() } });
    await resetPurchase(chatId);
    console.log(`[telegram] passes for ${reference} delivered`);
  } catch (err) {
    console.error(`[telegram] delivery for ${reference} failed (attempt ${attempts})`, err.message);
    await refs
      .order(reference)
      .update({ telegramDelivery: { status: 'failed', attempts, error: String(err.message).slice(0, 300) } })
      .catch(() => {});
  }
}

/** Called wherever an order may have just been paid (webhook, status checks). Never throws. */
export function queueTelegramDelivery(order) {
  if (!telegramEnabled() || !order?.telegramChatId || order.status !== 'paid') return;
  if (order.telegramDelivery?.status === 'sent') return;
  deliverOrderToTelegram(order.reference).catch((err) => console.error('[telegram] unexpected', err));
}

async function sendMyTickets(chatId) {
  const session = await loadSession(chatId);
  if (Date.now() - (session.lastTicketsAt || 0) < MYTICKETS_COOLDOWN_MS) {
    return sendMessage(chatId, 'Your passes were just sent above. Scroll up to find them.');
  }
  // Only orders started from this chat.
  const snap = await refs.orders().where('telegramChatId', '==', String(chatId)).get();
  const paid = snap.docs.map((d) => d.data()).filter((o) => o.status === 'paid');
  const passes = await loadPasses(paid.flatMap((o) => o.passRefs || []));
  if (!passes.length) {
    return sendMessage(chatId, 'You have no passes from this chat yet. Tap /start to buy tickets.');
  }
  await saveSession(chatId, { lastTicketsAt: Date.now() });
  const event = await getEvent();
  await sendMessage(chatId, `You have ${passes.length} ${passes.length === 1 ? 'pass' : 'passes'}:`);
  return sendPasses(chatId, passes.slice(0, 20), event);
}

// ---- Pass recovery by phone ------------------------------------------------------
// For buyers who paid on the website and can't use email recovery. Telegram
// verifies the phone number of the account that shares its own contact, so a
// match with the checkout phone proves the passes belong to this person.

const RECOVERY_COOLDOWN_MS = 2 * 60 * 1000;

/** Last 9 digits: matches 024 123 4567, +233 24 123 4567 and 233241234567. */
const phoneKey = (phone) => String(phone || '').replace(/\D/g, '').slice(-9);

function recoverKeyboard() {
  return {
    keyboard: [[{ text: 'Share my phone number', request_contact: true }]],
    resize_keyboard: true,
    one_time_keyboard: true,
  };
}

async function startRecovery(chatId) {
  const settings = await getSettings();
  if (settings.reconciliationEnabled !== true) {
    return sendMessage(chatId, 'Pass recovery is turned off right now. Please contact the organisers.');
  }
  await saveSession(chatId, { state: 'recover_phone' });
  return sendMessage(
    chatId,
    [
      '<b>Recover your passes</b>',
      '',
      'Tap the button below to share the phone number linked to this Telegram account.',
      'If it matches the number used at checkout, your passes will be sent here.',
    ].join('\n'),
    { reply_markup: recoverKeyboard() }
  );
}

async function recoverByPhone(chatId, phone) {
  const session = await loadSession(chatId);
  await saveSession(chatId, { state: 'idle' });
  const removeKeyboard = { reply_markup: { remove_keyboard: true } };

  if (Date.now() - (session.lastRecoveryAt || 0) < RECOVERY_COOLDOWN_MS) {
    return sendMessage(chatId, 'Your passes were just sent above. Please wait a couple of minutes before trying again.', removeKeyboard);
  }
  const key = phoneKey(phone);
  if (key.length < 9) return sendMessage(chatId, 'That phone number couldn’t be read. Please try /recover again.', removeKeyboard);

  // Passes keep the checkout phone; match on the last 9 digits so formats don't matter.
  const snap = await refs.passes().get();
  const passes = snap.docs
    .map((d) => d.data())
    .filter((p) => phoneKey(p.phone) === key)
    .sort((a, b) => (a.refCode < b.refCode ? -1 : 1));

  await saveSession(chatId, { lastRecoveryAt: Date.now() });
  if (!passes.length) {
    return sendMessage(
      chatId,
      'No passes were found for this phone number. If you used a different number at checkout, use <b>Recover Pass</b> on the ticket website with your email instead.',
      removeKeyboard
    );
  }

  const event = await getEvent();
  await sendMessage(
    chatId,
    `Found ${passes.length} ${passes.length === 1 ? 'pass' : 'passes'} for your number. Show the QR code at the gate.`,
    removeKeyboard
  );
  return sendPasses(chatId, passes.slice(0, 20), event);
}

function sendHelp(chatId) {
  return sendMessage(
    chatId,
    [
      '<b>How it works</b>',
      '1. /start: pick your tickets',
      '2. Enter your name, phone and email',
      '3. Pay securely with Paystack (MoMo or card)',
      '4. Your passes (QR codes) arrive right here',
      '',
      '/mytickets: show passes bought in this chat',
      '/recover: get passes bought on the website (with your phone number)',
      '/cancel: cancel the current purchase',
    ].join('\n')
  );
}
