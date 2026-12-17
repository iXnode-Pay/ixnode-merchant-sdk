import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

export const HEADER = {
  appId: 'x-app-id',
  timestamp: 'x-timestamp',
  nonce: 'x-nonce',
  sign: 'x-sign',
}

const WINDOW_SECONDS = 300

export function signBody(secret, timestamp, nonce, rawBody) {
  return createHmac('sha256', secret)
    .update(`${timestamp}\n${nonce}\n${rawBody}`)
    .digest('hex')
}

export function buildHeaders(secret, appId, rawBody, nowSeconds = Math.floor(Date.now() / 1000)) {
  const timestamp = String(nowSeconds)
  const nonce = randomBytes(8).toString('hex')
  return {
    'Content-Type': 'application/json',
    'X-App-Id': appId,
    'X-Timestamp': timestamp,
    'X-Nonce': nonce,
    'X-Sign': signBody(secret, timestamp, nonce, rawBody),
  }
}

export function verifyHeaders(secret, headers, rawBody, nowSeconds = Math.floor(Date.now() / 1000)) {
  const timestamp = header(headers, HEADER.timestamp)
  const nonce = header(headers, HEADER.nonce)
  const sign = header(headers, HEADER.sign)
  if (!timestamp || !nonce || !sign) return { ok: false, code: 'INVALID_SIGNATURE' }
  if (!/^[A-Za-z0-9]{8,32}$/.test(nonce)) return { ok: false, code: 'INVALID_SIGNATURE' }
  const ts = Number(timestamp)
  if (!Number.isFinite(ts) || Math.abs(nowSeconds - ts) > WINDOW_SECONDS) {
    return { ok: false, code: 'INVALID_SIGNATURE' }
  }
  const expected = signBody(secret, timestamp, nonce, rawBody)
  const a = Buffer.from(sign)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { ok: false, code: 'INVALID_SIGNATURE' }
  }
  return { ok: true }
}

function header(headers, name) {
  const value = headers[name] ?? headers[name.toLowerCase()] ?? headers[name.toUpperCase()]
  return typeof value === 'string' ? value : Array.isArray(value) ? value[0] : ''
}
