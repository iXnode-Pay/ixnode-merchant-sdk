# ixnode-merchant-sdk

本地把一笔代付从签名、下单、出款前反查走到回调。不需要注册账号，也不连接任何线上网关。

签名对原始 body 做一次 HMAC-SHA256，不对 JSON 字段排序：

```text
X-Sign = hex( HMAC-SHA256( secret, timestamp + "\n" + nonce + "\n" + rawBody ) )
```

四个头：`X-App-Id`、`X-Timestamp`（与服务器相差不超过 300 秒）、`X-Nonce`（8 到 32 位）、`X-Sign`。平台回调商户时用同一套算法，商户用同一个函数验签。

## 跑演示

需要 Node.js 20 或更新版本。

```bash
node examples/demo.mjs
```

演示会拉起假网关和本机商户回调，并检查这几件事：

| 金额尾数 | 结果 |
|---|---|
| 其他（如 `10000`） | 先受理，反查返回 `SUCCESS` 后异步通知成功 |
| `02` | 同步拒绝，`422 UPSTREAM_UNAVAILABLE`，不回调 |
| `03` | 受理后异步通知失败 |
| `04` | 先通知成功，再通知退票 |
| `05` | 下单响应里直接是成功 |
| `0` 或非正整数 | `400` |

自己挂着假网关：

```bash
npm run sandbox
```

默认监听 `127.0.0.1:8787`，应用号 `app_demo`，密钥 `demo_secret_change_me`。可用环境变量 `PORT`、`SANDBOX_APP_ID`、`SANDBOX_SECRET` 覆盖。接口：

- `POST /api/v1/pay/orders` 与 `/api/v1/pay/orders/query`
- `POST /api/v1/payout/orders` 与 `/api/v1/payout/orders/query`

代付请求体至少带 `mch_order_no`、`amount_cents`（正整数分的字符串）。有 `notify_url` 就推回调，有 `verify_url` 就先做一次出款前反查，反查应答正文为 `SUCCESS` 或 `OK` 才继续。

签名函数在 `packages/node/sign.mjs`，无第三方依赖。

## 真实通道

这个仓库只跑本地剧本。真实通道和开台码见统一说明页：https://ixnode-pay.github.io/ixnode-platform-overview/ 。换号只改那一页。
