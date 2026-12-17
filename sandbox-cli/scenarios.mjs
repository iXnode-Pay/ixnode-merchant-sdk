/** Last two digits of amount_cents pick the script. */
export function scenarioFor(amountCents) {
  const digits = String(amountCents)
  const tail = digits.slice(-2)
  if (tail === '02') return 'reject'
  if (tail === '03') return 'fail'
  if (tail === '04') return 'reverse'
  if (tail === '05') return 'sync_ok'
  return 'async_ok'
}
