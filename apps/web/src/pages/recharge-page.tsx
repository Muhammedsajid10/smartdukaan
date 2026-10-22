import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import {
  ChoiceGroup,
  ClosedDayBanner,
  DemoNote,
  Money,
  PageHeader,
  SelectField,
  StatusBadge,
  TextField,
} from '@/components/shared/common'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { simProviders } from '@/data/options'
import { useDemoStore } from '@/context/demo-store'
import { useDemoAction } from '@/hooks/use-demo-action'
import { formatPhone, formatWhen, parseAmount } from '@/lib/format'
import { demoError, demoSuccess } from '@/lib/toast'
import type { CustomerPay, RechargeStatus, SimProvider } from '@/types/domain'

export function RechargePage() {
  const { shop, actions } = useDemoStore()
  const { pending, run } = useDemoAction()
  const [phone, setPhone] = useState('')
  const [name, setName] = useState('')
  const [provider, setProvider] = useState<SimProvider>('Jio')
  const [amount, setAmount] = useState('299')
  const [paidBy, setPaidBy] = useState<CustomerPay>('cash')
  const [verified, setVerified] = useState(false)
  const [failed, setFailed] = useState(false)
  const [reference, setReference] = useState('')
  const [error, setError] = useState('')

  const status: RechargeStatus = failed ? 'failed' : verified ? 'successful' : 'pending'

  async function save() {
    const value = parseAmount(amount)
    if (value === null) {
      setError('Enter a valid recharge amount.')
      return
    }
    const match = shop.customers.find((customer) => customer.phone === phone.replace(/\D/g, ''))
    const outcome = await run(() =>
      actions.recordRecharge({
        phone,
        customerName: name,
        provider,
        amount: value,
        status,
        paidBy,
        customerId: match?.id ?? null,
        externalRef: reference,
      }),
    )
    if (!outcome) return
    if (!outcome.ok) {
      setError(outcome.message)
      demoError(outcome.message)
      return
    }
    setError('')
    setPhone('')
    setName('')
    setReference('')
    setVerified(false)
    setFailed(false)
    demoSuccess(status === 'successful' ? 'Demo recharge recorded as verified' : `Demo recharge kept as ${status}`)
  }

  return (
    <>
      <PageHeader title="Recharge" description="Record a recharge only after you check the operator app. Submitting this form is not success." />
      <ClosedDayBanner />
      <DemoNote>Pending and failed rows do not add cash or customer dues.</DemoNote>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Record recharge</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
            <TextField id="recharge-phone" label="Customer phone" inputMode="numeric" value={phone} onChange={(event) => setPhone(event.target.value)} />
            <TextField id="recharge-name" label="Customer name" value={name} onChange={(event) => setName(event.target.value)} />
            <SelectField
              id="provider"
              label="SIM provider"
              value={provider}
              onValueChange={(value) => setProvider(value as SimProvider)}
              options={simProviders.map((item) => ({ value: item, label: item }))}
            />
            <TextField id="recharge-amount" label="Recharge amount" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} />
            <ChoiceGroup
              label="Customer paid by"
              value={paidBy}
              onChange={setPaidBy}
              options={[
                { value: 'cash', label: 'Cash' },
                { value: 'upi', label: 'UPI' },
                { value: 'credit', label: 'Credit' },
              ]}
            />
            <label className="flex items-start gap-2 text-sm">
              <Checkbox
                checked={verified}
                onCheckedChange={(checked) => {
                  setVerified(checked === true)
                  if (checked === true) setFailed(false)
                }}
                id="verified-external"
              />
              <span>I verified this recharge succeeded in the operator app.</span>
            </label>
            <label className="flex items-start gap-2 text-sm">
              <Checkbox
                checked={failed}
                onCheckedChange={(checked) => {
                  setFailed(checked === true)
                  if (checked === true) setVerified(false)
                }}
                id="recharge-failed"
              />
              <span>The operator app showed a failure.</span>
            </label>
            <p className="text-sm">
              Status to record: <StatusBadge status={status} />
            </p>
            <TextField
              id="recharge-ref"
              label="External reference"
              value={reference}
              onChange={(event) => setReference(event.target.value)}
              hint="Required only when you mark the recharge successful."
            />
            <Button type="button" className="w-fit" disabled={pending || Boolean(shop.cash.closed)} onClick={() => void save()}>
              {pending ? 'Recording…' : 'Record recharge'}
            </Button>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Recent recharges</CardTitle>
          </CardHeader>
          <CardContent>
            <Table className="stack-rows">
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead>
                  <TableHead>Customer</TableHead>
                  <TableHead>Provider</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shop.recharges.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell label="When">{formatWhen(row.at)}</TableCell>
                    <TableCell label="Customer">
                      {row.customerName}
                      <span className="block text-xs text-muted-foreground">{formatPhone(row.phone)}</span>
                    </TableCell>
                    <TableCell label="Provider">{row.provider}</TableCell>
                    <TableCell label="Amount" className="text-right"><Money value={row.amount} /></TableCell>
                    <TableCell label="Status">
                      <StatusBadge status={row.status} />
                      {row.demo ? <span className="ml-2 text-xs">Demo</span> : null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </>
  )
}
