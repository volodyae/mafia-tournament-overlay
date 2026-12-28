const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');
const { emitDonationToTournament } = require('../utils/donationAlertsPoller');

// Единое ядро платёжной инфраструктуры MafLegend (Этап 6.3).
// Поддерживает раздельный учёт подписок ('subscription' / 'subscription_renewal') и донатов ('donation')
// с зачислением на единый расчётный счёт мерчанта, HMAC-проверкой подписи webhook и строгой идемпотентностью.
// ВНИМАНИЕ: реальный приём денег выключен по умолчанию (BILLING_LIVE_ENABLED !== 'true') до подписания договора с эквайером.

const VALID_TYPES = new Set(['subscription', 'subscription_renewal', 'donation']);
const VALID_PROVIDERS = new Set(['sandbox', 'bepaid', 'webpay', 'expresspay']);

function computeHmacSignature(rawPayload, secret) {
  if (!secret) return '';
  const bodyStr = typeof rawPayload === 'string' ? rawPayload : JSON.stringify(rawPayload);
  return crypto.createHmac('sha256', String(secret)).update(bodyStr, 'utf8').digest('hex');
}

function verifyWebhookSignature(rawPayload, providedSignature, secret) {
  if (!secret || !providedSignature) return false;
  const expected = computeHmacSignature(rawPayload, secret);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(String(providedSignature).trim(), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function buildTrackingId(operationType, orderUuid) {
  const prefix = operationType === 'donation' ? 'ml_don_' : 'ml_sub_';
  return prefix + String(orderUuid).replace(/-/g, '').slice(0, 24);
}

async function createPaymentOrder(dbPool, {
  provider = 'sandbox',
  operationType,
  grossAmount,
  currency = 'BYN',
  userId = null,
  tournamentId = null,
  subscriptionDays = 0,
  payerName = '',
  payerMessage = '',
  metadata = {},
  allowSandbox = false
}) {
  if (!VALID_TYPES.has(operationType)) {
    throw new Error('Недопустимый тип платёжной операции');
  }
  if (!VALID_PROVIDERS.has(provider)) {
    throw new Error('Неподдерживаемый платёжный провайдер');
  }
  if (provider !== 'sandbox' && process.env.BILLING_LIVE_ENABLED !== 'true') {
    throw new Error('Боевой приём платежей отключён до подтверждения договора с эквайером');
  }
  if (provider === 'sandbox' && !allowSandbox && process.env.NODE_ENV === 'production') {
    throw new Error('Песочница платежей недоступна в production');
  }
  const amount = Math.round(Number(grossAmount) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0 || amount > 50000) {
    throw new Error('Некорректная сумма платежа');
  }
  if ((operationType === 'subscription' || operationType === 'subscription_renewal') && (!userId || !(subscriptionDays > 0))) {
    throw new Error('Для оплаты подписки необходимы userId и subscriptionDays > 0');
  }
  if (operationType === 'donation' && !tournamentId) {
    throw new Error('Для доната необходимо указать tournamentId');
  }

  const id = uuidv4();
  const trackingId = buildTrackingId(operationType, id);
  const cur = String(currency || 'BYN').trim().toUpperCase().slice(0, 8);

  const res = await dbPool.query(
    `INSERT INTO payment_orders (
       id, tracking_id, provider, operation_type, status,
       user_id, tournament_id, subscription_days,
       payer_name, payer_message, currency, gross_amount, fee_amount, net_amount, metadata
     ) VALUES ($1,$2,$3,$4,'pending',$5,$6,$7,$8,$9,$10,$11,0,$11,$12::jsonb)
     RETURNING *`,
    [
      id,
      trackingId,
      provider,
      operationType,
      userId,
      tournamentId,
      Math.max(0, parseInt(subscriptionDays, 10) || 0),
      String(payerName || '').trim().slice(0, 120) || null,
      String(payerMessage || '').trim().slice(0, 500) || null,
      cur,
      amount,
      JSON.stringify(metadata || {})
    ]
  );
  return res.rows[0];
}

async function processSignedWebhook(dbPool, {
  provider,
  rawBody,
  signature,
  webhookSecret,
  io = null
}) {
  if (!verifyWebhookSignature(rawBody, signature, webhookSecret)) {
    const err = new Error('Недействительная цифровая подпись webhook');
    err.statusCode = 401;
    throw err;
  }
  const evt = typeof rawBody === 'string' ? JSON.parse(rawBody) : rawBody;
  const externalEventId = String(evt.event_id || '').trim();
  const trackingId = String(evt.tracking_id || '').trim();
  const eventType = String(evt.event_type || '').trim(); // 'payment.succeeded' | 'payment.failed' | 'payment.canceled' | 'payment.refunded'

  if (!externalEventId || !trackingId || !eventType) {
    const err = new Error('Отсутствуют обязательные поля webhook (event_id, tracking_id, event_type)');
    err.statusCode = 400;
    throw err;
  }

  const client = await dbPool.connect();
  try {
    await client.query('BEGIN');

    // 1. Строгая защита от повторной обработки одного события (идемпотентность)
    const insEvt = await client.query(
      `INSERT INTO payment_webhook_events (provider, external_event_id, tracking_id, event_type, signature_valid, payload)
       VALUES ($1, $2, $3, $4, TRUE, $5::jsonb)
       ON CONFLICT (provider, external_event_id) DO NOTHING
       RETURNING id`,
      [provider, externalEventId, trackingId, eventType, JSON.stringify(evt)]
    );
    if (insEvt.rows.length === 0) {
      await client.query('COMMIT');
      return { ok: true, duplicate: true, tracking_id: trackingId };
    }

    // 2. Блокируем заказ FOR UPDATE
    const ordRes = await client.query(
      'SELECT * FROM payment_orders WHERE tracking_id = $1 FOR UPDATE',
      [trackingId]
    );
    if (ordRes.rows.length === 0) {
      await client.query('ROLLBACK');
      const err = new Error('Платёжный заказ не найден: ' + trackingId);
      err.statusCode = 404;
      throw err;
    }
    const order = ordRes.rows[0];

    let nextStatus = order.status;
    let sideEffect = null;

    if (eventType === 'payment.succeeded') {
      // Даже если пришёл второй раз с ДРУГИМ event_id по уже оплаченному заказу — повторно подписку НЕ начисляем!
      if (order.status !== 'paid' && order.status !== 'refunded') {
        const gross = Number(order.gross_amount) || 0;
        const fee = Math.max(0, Math.round((Number(evt.fee_amount) || 0) * 100) / 100);
        const net = Math.max(0, Math.round((gross - fee) * 100) / 100);
        await client.query(
          `UPDATE payment_orders
           SET status = 'paid',
               provider_payment_id = COALESCE($1, provider_payment_id),
               fee_amount = $2,
               net_amount = $3,
               paid_at = NOW(),
               updated_at = NOW()
           WHERE id = $4`,
          [evt.provider_payment_id || null, fee, net, order.id]
        );
        nextStatus = 'paid';

        if ((order.operation_type === 'subscription' || order.operation_type === 'subscription_renewal') && order.user_id && order.subscription_days > 0) {
          const uRes = await client.query('SELECT subscription_until FROM users WHERE id = $1 FOR UPDATE', [order.user_id]);
          if (uRes.rows.length > 0) {
            const now = new Date();
            const curSub = uRes.rows[0].subscription_until ? new Date(uRes.rows[0].subscription_until) : null;
            const base = (curSub && curSub > now) ? new Date(curSub) : now;
            base.setDate(base.getDate() + Number(order.subscription_days));
            await client.query('UPDATE users SET subscription_until = $1 WHERE id = $2', [base, order.user_id]);
            await client.query('UPDATE organizations SET subscription_until = $1, updated_at = NOW() WHERE owner_user_id = $2 AND is_personal = TRUE', [base, order.user_id]);
            sideEffect = { type: 'subscription_extended', until: base.toISOString() };
          }
        } else if (order.operation_type === 'donation' && order.tournament_id) {
          sideEffect = {
            type: 'donation_emitted',
            tournamentId: order.tournament_id,
            username: order.payer_name || 'Зритель',
            amount: String(order.gross_amount),
            currency: order.currency || 'BYN',
            message: order.payer_message || ''
          };
        }
      }
    } else if (eventType === 'payment.failed' || eventType === 'payment.canceled') {
      if (order.status === 'pending') {
        nextStatus = eventType === 'payment.canceled' ? 'canceled' : 'failed';
        await client.query(
          'UPDATE payment_orders SET status = $1, updated_at = NOW() WHERE id = $2',
          [nextStatus, order.id]
        );
      }
    } else if (eventType === 'payment.refunded') {
      if (order.status === 'paid' || order.status === 'refunded') {
        const refAmt = Math.min(Number(order.gross_amount) || 0, Math.max(0, Number(evt.refund_amount ?? order.gross_amount) || 0));
        nextStatus = 'refunded';
        await client.query(
          `UPDATE payment_orders
           SET status = 'refunded', refunded_amount = $1, refunded_at = NOW(), updated_at = NOW()
           WHERE id = $2`,
          [refAmt, order.id]
        );
        sideEffect = { type: 'refund_recorded', refunded_amount: refAmt };
      }
    }

    await client.query('COMMIT');

    if (sideEffect && sideEffect.type === 'donation_emitted' && io) {
      emitDonationToTournament(io, sideEffect.tournamentId, {
        username: sideEffect.username,
        amount: sideEffect.amount,
        currency: sideEffect.currency,
        message: sideEffect.message,
        isTest: false
      });
    }

    return { ok: true, duplicate: false, status: nextStatus, sideEffect };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  computeHmacSignature,
  verifyWebhookSignature,
  buildTrackingId,
  createPaymentOrder,
  processSignedWebhook
};
