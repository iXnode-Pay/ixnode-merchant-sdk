import { createServer } from 'node:http'
import { once } from 'node:events'
import { server, appId, secret } from '../sandbox-cli/server.mjs'
import { buildHeaders, verifyHeaders } from '../packages/node/sign.mjs'

const events = []
const merchant = createServer(async (req, res) => {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  const raw = Buffer.concat(chunks).toString('utf8')
  const checked = verifyHeaders(secret, req.headers, raw)
  if (!checked.ok) {
    res.writeHead(401)
    res.end('BAD SIGN')
    return
  }
  if (req.url === '/verify') {
    res.writeHead(200, { 'content-type': 'text/plain' })
    res.end('SUCCESS')
    return
  }
  events.push(JSON.parse(raw).event_type)
  res.writeHead(200, { 'content-type': 'text/plain' })
  res.end('SUCCESS')
})

merchant.listen(0, '127.0.0.1')
await once(merchant, 'listening')
const merchantPort = merchant.address().port

server.listen(0, '127.0.0.1')
await once(server, 'listening')
const base = `http://127.0.0.1:${server.address().port}`

async function post(path, payload) {
  const raw = JSON.stringify(payload)
  const response = await fetch(base + path, { method: 'POST', headers: buildHeaders(secret, appId, raw), body: raw })
  const json = await response.json()
  return { status: response.status, json }
}

const notify = `http://127.0.0.1:${merchantPort}/notify`
const verify = `http://127.0.0.1:${merchantPort}/verify`

const ok = await post('/api/v1/payout/orders', {
  mch_order_no: 'M1',
  amount_cents: '10000',
  notify_url: notify,
  verify_url: verify,
})
const reject = await post('/api/v1/payout/orders', { mch_order_no: 'M2', amount_cents: '10002', notify_url: notify })
const syncOk = await post('/api/v1/payout/orders', { mch_order_no: 'M5', amount_cents: '10005', notify_url: notify })
const bad = await post('/api/v1/payout/orders', { mch_order_no: 'M0', amount_cents: '0' })

await new Promise((resolve) => setTimeout(resolve, 1200))

const report = {
  asyncAccepted: ok.status === 200 && ok.json.status === 'processing',
  reject: reject.status === 422 && reject.json.error.code === 'UPSTREAM_UNAVAILABLE',
  syncSucceeded: syncOk.status === 200 && syncOk.json.status === 'succeeded',
  zeroAmount: bad.status === 400,
  callbacks: events,
}
console.log(JSON.stringify(report, null, 2))

const pass =
  report.asyncAccepted &&
  report.reject &&
  report.syncSucceeded &&
  report.zeroAmount &&
  report.callbacks.includes('payout.succeeded')

server.close()
merchant.close()
process.exit(pass ? 0 : 1)
