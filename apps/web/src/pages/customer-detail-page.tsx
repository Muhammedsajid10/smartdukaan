import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  ChoiceGroup,
  ClosedDayBanner,
  ConfirmDialog,
  ErrorState,
  Money,
  PageHeader,
  TextField,
} from '@/components/shared/common'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useDemoStore } from '@/context/demo-store'
import { useDemoAction } from '@/hooks/use-demo-action'
import { formatINR, formatPhone, formatWhen, parseAmount, roundMoney } from '@/lib/format'
import { customerBalance, customerById } from '@/lib/metrics'
import { demoError, demoSuccess } from '@/lib/toast'

export function CustomerDetailPage() {
  const { customerId = '' } = useParams()
  const { shop, actions } = useDemoStore()
  const { pending, run } = useDemoAction()
  const customer = customerById(shop, customerId)
  const due = customer ? customerBalance(shop.ledger, customer.id) : 0
  const [amount, setAmount] = useState('')
  const [mode, setMode] = useState<'cash' | 'upi'>('cash')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [open, setOpen] = useState(false)
  const [reminderOpen, setReminderOpen] = useState(false)

  const parsed = parseAmount(amount)
  const dueAfter = parsed === null ? null : roundMoney(Math.max(0, due - parsed))
  const ledger = customer
    ? shop.ledger
        .filter((entry) => entry.customerId === customer.id)
        .sort((a, b) => (a.at > b.at ? 1 : -1))
    : []
  const ledgerRows = ledger.reduce<Array<(typeof ledger)[number] & { running: number }>>((rows, entry) => {
    const previous = rows.length === 0 ? 0 : rows[rows.length - 1].running
    return [...rows, { ...entry, running: roundMoney(previous + entry.amount) }]
  }, [])

  const reminders = customer ? shop.reminders.filter((item) => item.customerId === customer.id) : []
  const message = customer
    ? `Hello ${customer.name}, your balance at ${shop.profile.name} is ${formatINR(due)}. Please clear it when you visit. This is a SmartDukaan demo message.`
    : ''

  if (!customer) {
    return (
      <>
        <PageHeader title="Customer" breadcrumbs={[{ label: 'Customers', to: '/customers' }, { label: 'Missing' }]} />
        <ErrorState title="Customer not found" body="That person is not in this sample shop." />
      </>
    )
  }

  async function collect() {
    if (parsed === null) {
      setError('Enter the amount received.')
      setOpen(false)
      return
    }
    const outcome = await run(() => actions.recordCollection({ customerId: customer!.id, amount: parsed, mode, note }))
    if (!outcome) return
    if (!outcome.ok) {
      setError(outcome.message)
      demoError(outcome.message)
      setOpen(false)
      return
    }
    setAmount('')
    setNote('')
    setOpen(false)
    setError('')
    demoSuccess('Demo collection recorded')
  }

  async function prepare() {
    const outcome = await run(() => actions.prepareReminder(customer!.id, message))
    if (!outcome) return
    if (!outcome.ok) {
      demoError(outcome.message)
      return
    }
    try {
      await navigator.clipboard.writeText(message)
      demoSuccess('Reminder copied. Nothing was sent.')
    } catch {
      demoSuccess('Reminder prepared. Nothing was sent.')
    }
    setReminderOpen(false)
  }

  return (
    <>
      <PageHeader
        title={customer.name}
        description={formatPhone(customer.phone)}
        breadcrumbs={[{ label: 'Customers', to: '/customers' }, { label: customer.name }]}
        actions={
          <Button type="button" variant="outline" onClick={() => setReminderOpen(true)}>
            Prepare reminder
          </Button>
        }
      />
      <ClosedDayBanner />
      <div className="grid gap-4 lg:grid-cols-[1fr_0.8fr]">
        <Card>
          <CardHeader>
            <CardTitle>Ledger</CardTitle>
          </CardHeader>
          <CardContent>
            <Table className="stack-rows">
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead>
                  <TableHead>Entry</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead className="text-right">Balance</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {ledgerRows.map((entry) => (
                  <TableRow key={entry.id}>
                    <TableCell label="When">{formatWhen(entry.at)}</TableCell>
                    <TableCell label="Entry">
                      {entry.description}
                      {entry.demo ? ' · Demo' : ''}
                    </TableCell>
                    <TableCell label="Amount" className="text-right">{entry.amount > 0 ? '+' : ''}{formatINR(entry.amount)}</TableCell>
                    <TableCell label="Balance" className="text-right"><Money value={entry.running} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Collect payment</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            <p className="text-[1.625rem] leading-none font-semibold tracking-[-0.03em]">
              <Money value={due} />
            </p>
            <p className="text-sm text-muted-foreground">Total due. A collection is not a new sale.</p>
            {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
            <TextField id="collect-amount" label="Amount received" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} />
            <ChoiceGroup
              label="Payment mode"
              value={mode}
              onChange={setMode}
              options={[
                { value: 'cash', label: 'Cash' },
                { value: 'upi', label: 'UPI' },
              ]}
            />
            <TextField id="collect-note" label="Note" value={note} onChange={(event) => setNote(event.target.value)} />
            <p className="text-sm">
              Due after collection: {dueAfter === null ? '—' : formatINR(dueAfter)}
            </p>
            <Button type="button" className="w-fit" disabled={due <= 0 || Boolean(shop.cash.closed)} onClick={() => setOpen(true)}>
              Review collection
            </Button>
            {customer.notes ? <p className="text-sm text-muted-foreground">{customer.notes}</p> : null}
            {reminders.length > 0 ? (
              <p className="text-xs text-muted-foreground">
                Last reminder prepared {formatWhen(reminders[0].at)} and was not sent.
              </p>
            ) : null}
          </CardContent>
        </Card>
      </div>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Record this collection?"
        description={`Received ${parsed === null ? '—' : formatINR(parsed)} by ${mode}. Due after: ${dueAfter === null ? '—' : formatINR(dueAfter)}.`}
        confirmLabel="Confirm collection"
        pending={pending}
        onConfirm={() => void collect()}
      />
      <Dialog open={reminderOpen} onOpenChange={setReminderOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Manual reminder</DialogTitle>
            <DialogDescription>This prepares a message only. No SMS or WhatsApp is sent.</DialogDescription>
          </DialogHeader>
          <p className="rounded-md border border-border p-3 text-sm">{message}</p>
          <DialogFooter>
            <Button type="button" onClick={() => void prepare()} disabled={pending}>
              Copy and mark prepared
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
