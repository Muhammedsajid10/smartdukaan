import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ConfirmDialog, DemoNote, Money, PageHeader, TextField } from '@/components/shared/common'
import { useDemoStore } from '@/context/demo-store'
import { useDemoAction } from '@/hooks/use-demo-action'
import { formatINR, parseAmount } from '@/lib/format'
import { cashSummary } from '@/lib/metrics'
import { demoError, demoSuccess } from '@/lib/toast'
import { cn } from '@/lib/utils'

export function DailyClosingPage() {
  const { shop, actions } = useDemoStore()
  const { pending, run } = useDemoAction()
  const summary = cashSummary(shop)
  const [counted, setCounted] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [open, setOpen] = useState(false)
  const parsed = parseAmount(counted)
  const difference = parsed === null ? null : parsed - summary.expected
  const label = difference === null ? 'Enter the count' : difference === 0 ? 'Tallied' : difference < 0 ? 'Shortage' : 'Excess'

  async function close() {
    if (parsed === null) {
      setError('Enter the physical cash counted.')
      setOpen(false)
      return
    }
    const outcome = await run(() => actions.closeDay(parsed, reason))
    if (!outcome) return
    if (!outcome.ok) {
      setError(outcome.message)
      demoError(outcome.message)
      setOpen(false)
      return
    }
    setOpen(false)
    setError('')
    demoSuccess('Demo day closed in this session')
  }

  async function reopen() {
    const outcome = await run(() => actions.reopenDay())
    if (!outcome) return
    if (!outcome.ok) {
      demoError(outcome.message)
      return
    }
    demoSuccess('Demo day reopened')
  }

  return (
    <>
      <PageHeader title="Daily closing" description="Compare the cash the books expect with the cash you count." />
      <DemoNote>Cash, UPI, and recharge balances stay separate. Closing does not start a real next day.</DemoNote>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Daily cash summary</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm">
            <Row label="Opening cash" value={summary.opening} />
            {summary.received.map((line) => (
              <Row key={line.label} label={line.label} value={line.amount} signed="plus" />
            ))}
            {summary.paid.map((line) => (
              <Row key={line.label} label={line.label} value={line.amount} signed="minus" />
            ))}
            <Row label="Expected cash" value={summary.expected} strong />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Count and reconcile</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            {shop.cash.closed ? (
              <div className="grid gap-2 text-sm">
                <p>Counted <Money value={shop.cash.closed.counted} /></p>
                <p>Expected <Money value={shop.cash.closed.expected} /></p>
                <p>
                  {shop.cash.closed.difference === 0
                    ? 'Tallied'
                    : shop.cash.closed.difference < 0
                      ? `Shortage ${formatINR(Math.abs(shop.cash.closed.difference))}`
                      : `Excess ${formatINR(shop.cash.closed.difference)}`}
                </p>
                {shop.cash.closed.reason ? <p>Reason: {shop.cash.closed.reason}</p> : null}
                <p className="text-muted-foreground">
                  If this closing were verified, the next opening would be {formatINR(shop.cash.closed.counted)}. This demo does not open that day.
                </p>
                <Button type="button" variant="outline" disabled={pending} onClick={() => void reopen()}>
                  Reopen demo day
                </Button>
              </div>
            ) : (
              <>
                {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
                <TextField id="counted-cash" label="Physical cash counted" inputMode="decimal" value={counted} onChange={(event) => setCounted(event.target.value)} />
                <p className={cn('text-sm font-medium', difference !== null && difference < 0 && 'text-destructive', difference !== null && difference > 0 && 'text-warning')}>
                  {label}
                  {difference !== null && difference !== 0 ? ` ${formatINR(Math.abs(difference))}` : ''}
                </p>
                <TextField id="close-reason" label="Reason / note" value={reason} onChange={(event) => setReason(event.target.value)} hint="Required for a shortage or excess." />
                <Button type="button" className="w-fit" onClick={() => setOpen(true)}>
                  Review closing
                </Button>
              </>
            )}
          </CardContent>
        </Card>
      </div>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Confirm this closing?"
        description={`Expected ${formatINR(summary.expected)}. Counted ${parsed === null ? '—' : formatINR(parsed)}. ${label}.`}
        confirmLabel="Confirm closing"
        pending={pending}
        onConfirm={() => void close()}
      />
    </>
  )
}

function Row({ label, value, signed, strong }: { label: string; value: number; signed?: 'plus' | 'minus'; strong?: boolean }) {
  const text = signed === 'plus' ? `+ ${formatINR(value)}` : signed === 'minus' ? `− ${formatINR(value)}` : formatINR(value)
  return (
    <p className={cn('flex justify-between gap-3', strong && 'border-t border-border pt-2 font-semibold')}>
      <span>{label}</span>
      <span className="tabular-nums">{text}</span>
    </p>
  )
}
