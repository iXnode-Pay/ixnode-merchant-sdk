import { createServer } from 'node:http'
import { verifyHeaders, buildHeaders } from '../packages/node/sign.mjs'
import { scenarioFor } from './scenarios.mjs'

const secret = process.env.SANDBOX_SECRET ?? 'demo_secret_change_me'
const appId = process.env.SANDBOX_APP_ID ?? 'app_demo'
const port = Number(process.env.PORT ?? 8787)
const orders = new Map()

const server = createServer(async (req, res) => {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  const rawBody = Buffer.concat(chunks).toString('utf8')
  const checked = verifyHeaders(secret, req.headers, rawBody)
  if (!checked.ok || header(req.headers, 'x-app-id') !== appId) {
    return send(res, 401, { error: { code: 'INVALID_SIGNATURE', message: '签名不匹配或已过期' } })
  }

  let body
  try {
    body = rawBody ? JSON.parse(rawBody) : {}
  } catch {
    return send(res, 400, { error: { code: 'VALIDATION_ERROR', message: 'body 不是 JSON' } })
  }

  const path = req.url?.split('?')[0]
  if (req.method === 'POST' && path === '/api/v1/pay/orders') return placePay(res, body)
  if (req.method === 'POST' && path === '/api/v1/pay/orders/query') return query(res, body)
  if (req.method === 'POST' && path === '/api/v1/payout/orders') return placePayout(res, body)
  if (req.method === 'POST' && path === '/api/v1/payout/orders/query') return query(res, body)
  return send(res, 404, { error: { code: 'NOT_FOUND', message: path } })
})

function placePay(res, body) {
  const error = validateOrder(body)
  if (error) return send(res, 400, { error })
  const order = remember(body, 'pending')
  const payload = {
    platform_order_no: order.platform_order_no,
    mch_order_no: order.mch_order_no,
    amount_cents: order.amount_cents,
    status: 'pending',
    pay_type: 'redirect_url',
    pay_data: `https://pay.example.com/cashier/${order.platform_order_no}`,
  }
  send(res, 200, payload)
  schedulePay(order)
}

function placePayout(res, body) {
  const error = validateOrder(body)
  if (error) return send(res, 400, { error })
  const script = scenarioFor(body.amount_cents)
  if (script === 'reject') {
    return send(res, 422, { error: { code: 'UPSTREAM_UNAVAILABLE', message: '上游暂不可用（尾数 02）' } })
  }
  const status = script === 'sync_ok' ? 'succeeded' : 'processing'
  const order = remember(body, status)
  send(res, 200, publicOrder(order))
  if (script !== 'sync_ok') schedulePayout(order, script)
}

function query(res, body) {
  const order = [...orders.values()].find(
    (item) => item.mch_order_no === body.mch_order_no || item.platform_order_no === body.platform_order_no,
  )
  if (!order) return send(res, 404, { error: { code: 'NOT_FOUND', message: '无此单' } })
  return send(res, 200, publicOrder(order))
}

function validateOrder(body) {
  if (!body.mch_order_no || !/^[1-9][0-9]*$/.test(String(body.amount_cents))) {
    return { code: 'VALIDATION_ERROR', message: '需要 mch_order_no 和正整数分 amount_cents' }
  }
  if (body.notify_url && !/^https?:\/\//.test(body.notify_url)) {
    return { code: 'VALIDATION_ERROR', message: 'notify_url 需要 http(s) 地址' }
  }
  return null
}

function remember(body, status) {
  const order = {
    platform_order_no: `P${Date.now().toString(36)}${orders.size.toString(36)}`,
    mch_order_no: body.mch_order_no,
    amount_cents: String(body.amount_cents),
    notify_url: body.notify_url ?? '',
    verify_url: body.verify_url ?? '',
    attach: body.attach ?? '',
    status,
  }
  orders.set(order.platform_order_no, order)
  return order
}

function publicOrder(order) {
  return {
    platform_order_no: order.platform_order_no,
    mch_order_no: order.mch_order_no,
    amount_cents: order.amount_cents,
    status: order.status,
    attach: order.attach,
  }
}

function schedulePay(order) {
  setTimeout(() => {
    order.status = 'succeeded'
    void notify(order, { event_type: 'order.succeeded', status: 'succeeded' })
  }, 400)
}

async function schedulePayout(order, script) {
  if (order.verify_url) {
    const allowed = await askVerify(order)
    if (!allowed) {
      order.status = 'failed'
      await notify(order, { event_type: 'payout.failed', status: 'failed', reason: 'verify_rejected' })
      return
    }
  }
  if (script === 'fail') {
    setTimeout(() => {
      order.status = 'failed'
      void notify(order, { event_type: 'payout.failed', status: 'failed', reason: 'sandbox_tail_03' })
    }, 400)
    return
  }
  setTimeout(async () => {
    order.status = 'succeeded'
    await notify(order, { event_type: 'payout.succeeded', status: 'succeeded' })
    if (script === 'reverse') {
      setTimeout(() => {
        order.status = 'reversed'
        void notify(order, { event_type: 'payout.reversed', status: 'reversed' })
      }, 400)
    }
  }, 400)
}

async function askVerify(order) {
  const raw = JSON.stringify({
    mch_order_no: order.mch_order_no,
    amount_cents: order.amount_cents,
    platform_order_no: order.platform_order_no,
  })
  const response = await fetch(order.verify_url, { method: 'POST', headers: buildHeaders(secret, appId, raw), body: raw })
  const text = await response.text()
  return response.ok && /^(SUCCESS|OK)$/i.test(text.trim())
}

async function notify(order, extra) {
  if (!order.notify_url) return
  const raw = JSON.stringify({
    ...extra,
    platform_order_no: order.platform_order_no,
    mch_order_no: order.mch_order_no,
    amount_cents: order.amount_cents,
    attach: order.attach,
  })
  await fetch(order.notify_url, { method: 'POST', headers: buildHeaders(secret, appId, raw), body: raw })
}

function header(headers, name) {
  const value = headers[name]
  return Array.isArray(value) ? value[0] : value ?? ''
}

function send(res, status, payload) {
  const raw = JSON.stringify(payload)
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(raw)
}

if (process.argv[1] && process.argv[1].endsWith('server.mjs')) {
  server.listen(port, '127.0.0.1', () => {
    console.log(`sandbox http://127.0.0.1:${port} app=${appId}`)
  })
}

export { server, appId, secret }
