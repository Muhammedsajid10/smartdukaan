import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  ChoiceGroup,
  ClosedDayBanner,
  DemoNote,
  Money,
  PageHeader,
  StatusBadge,
  TextField,
} from '@/components/shared/common'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useDemoStore } from '@/context/demo-store'
import { useDemoAction } from '@/hooks/use-demo-action'
import { formatINR, formatWhen, parseAmount, roundMoney } from '@/lib/format'
import { demoError, demoSuccess } from '@/lib/toast'
import type { TransferStatus } from '@/types/domain'

export function OnlineTransferPage() {
  const { shop, actions } = useDemoStore()
  const { pending, run } = useDemoAction()
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [amount, setAmount] = useState('2000')
  const [charge, setCharge] = useState('20')
  const [cash, setCash] = useState('2020')
  const [reference, setReference] = useState('')
  const [status, setStatus] = useState<TransferStatus>('pending')
  const [error, setError] = useState('')
  const [verifyId, setVerifyId] = useState<string | null>(null)
  const [verifyRef, setVerifyRef] = useState('')

  const amountValue = parseAmount(amount) ?? 0
  const chargeValue = parseAmount(charge) ?? 0
  const suggested = roundMoney(amountValue + chargeValue)

  async function save() {
    const parsedAmount = parseAmount(amount)
    const parsedCharge = parseAmount(charge)
    const parsedCash = parseAmount(cash)
    if (parsedAmount === null || parsedCharge === null || parsedCash === null) {
      setError('Enter valid amounts.')
      return
    }
    const outcome = await run(() =>
      actions.recordTransfer({
        customerName: name,
        phone,
        amount: parsedAmount,
        serviceCharge: parsedCharge,
        cashReceived: parsedCash,
        reference,
        status,
      }),
    )
    if (!outcome) return
    if (!outcome.ok) {
      setError(outcome.message)
      demoError(outcome.message)
      return
    }
    setError('')
    setName('')
    setPhone('')
    setReference('')
    demoSuccess(status === 'verified' ? 'Demo transfer marked verified' : 'Demo transfer saved as pending')
  }

  async function verify() {
    if (!verifyId) return
    const outcome = await run(() => actions.verifyTransfer(verifyId, verifyRef))
    if (!outcome) return
    if (!outcome.ok) {
      demoError(outcome.message)
      return
    }
    setVerifyId(null)
    setVerifyRef('')
    demoSuccess('Demo transfer verified')
  }

  return (
    <>
      <PageHeader
        title="Online transfer"
        description="The service charge is the shop’s revenue. The transfer itself is not a sale."
      />
      <ClosedDayBanner />
      <DemoNote>A pending transfer does not count cash or revenue until you add the external reference.</DemoNote>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Record transfer</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
            <TextField id="transfer-name" label="Customer name" value={name} onChange={(event) => setName(event.target.value)} />
            <TextField id="transfer-phone" label="Mobile" inputMode="numeric" value={phone} onChange={(event) => setPhone(event.target.value)} />
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField
                id="transfer-amount"
                label="Transfer amount"
                inputMode="decimal"
                value={amount}
                onChange={(event) => {
                  setAmount(event.target.value)
                  const nextAmount = parseAmount(event.target.value)
                  const nextCharge = parseAmount(charge)
                  if (nextAmount !== null && nextCharge !== null) setCash(String(roundMoney(nextAmount + nextCharge)))
                }}
              />
              <TextField
                id="service-charge"
                label="Service charge"
                inputMode="decimal"
                value={charge}
                onChange={(event) => {
                  setCharge(event.target.value)
                  const nextCharge = parseAmount(event.target.value)
                  const nextAmount = parseAmount(amount)
                  if (nextAmount !== null && nextCharge !== null) setCash(String(roundMoney(nextAmount + nextCharge)))
                }}
              />
            </div>
            <TextField id="cash-received" label="Cash received from customer" inputMode="decimal" value={cash} onChange={(event) => setCash(event.target.value)} hint={`Suggested ${formatINR(suggested)} so the fee is collected with the transfer.`} />
            <ChoiceGroup
              label="Status"
              value={status}
              onChange={setStatus}
              options={[
                { value: 'pending', label: 'Pending' },
                { value: 'verified', label: 'Verified externally' },
              ]}
            />
            <TextField id="transfer-ref" label="External reference" value={reference} onChange={(event) => setReference(event.target.value)} hint="Required to mark the transfer verified." />
            <div className="rounded-md border border-border p-3 text-sm">
              <p>Revenue in this demo: <Money value={chargeValue} /></p>
              <p className="text-muted-foreground">Only the service charge is treated as shop revenue. The transfer amount is the customer’s money.</p>
            </div>
            <Button type="button" className="w-fit" disabled={pending} onClick={() => void save()}>
              {pending ? 'Recording…' : 'Record transfer'}
            </Button>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Transfers</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            <Table className="stack-rows">
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead>
                  <TableHead>Customer</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead className="text-right">Fee</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shop.transfers.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell label="When">{formatWhen(row.at)}</TableCell>
                    <TableCell label="Customer">{row.customerName}</TableCell>
                    <TableCell label="Amount" className="text-right"><Money value={row.amount} /></TableCell>
                    <TableCell label="Fee" className="text-right"><Money value={row.serviceCharge} /></TableCell>
                    <TableCell label="Status">
                      <StatusBadge status={row.status} />
                      {row.status === 'pending' ? (
                        <Button type="button" size="sm" variant="outline" className="ml-2" onClick={() => setVerifyId(row.id)}>
                          Verify
                        </Button>
                      ) : null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {shop.transfers.length === 0 ? <p className="text-sm text-muted-foreground">No transfers yet.</p> : null}
            {verifyId ? (
              <div className="grid gap-2 rounded-md border border-border p-3">
                <TextField id="verify-ref" label="External reference" value={verifyRef} onChange={(event) => setVerifyRef(event.target.value)} />
                <Button type="button" disabled={pending} onClick={() => void verify()}>
                  Mark verified
                </Button>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </>
  )
}
