import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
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
import { jobStatusLabels } from '@/data/options'
import { useDemoStore } from '@/context/demo-store'
import { useDemoAction } from '@/hooks/use-demo-action'
import { formatINR, formatWhen, parseAmount, parseQty, roundMoney } from '@/lib/format'
import { demoError, demoSuccess } from '@/lib/toast'
import type { CustomerPay, JobStatus } from '@/types/domain'

export function ServicesPage() {
  const { shop, actions } = useDemoStore()
  const { pending, run } = useDemoAction()
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [device, setDevice] = useState('')
  const [problem, setProblem] = useState('')
  const [status, setStatus] = useState<JobStatus>('received')
  const [estimate, setEstimate] = useState('')
  const [advance, setAdvance] = useState('')
  const [payMode, setPayMode] = useState<CustomerPay>('cash')
  const [error, setError] = useState('')

  const [description, setDescription] = useState('Visiting cards')
  const [pages, setPages] = useState('50')
  const [copies, setCopies] = useState('1')
  const [rate, setRate] = useState('2')
  const [printMode, setPrintMode] = useState<CustomerPay>('cash')
  const [printCustomer, setPrintCustomer] = useState(shop.customers[0]?.id ?? 'none')
  const [printError, setPrintError] = useState('')

  const printAmount = roundMoney((parseQty(pages) ?? 0) * (parseQty(copies) ?? 0) * (parseAmount(rate) ?? 0))

  async function saveJob() {
    const estimateValue = parseAmount(estimate)
    const paidValue = advance.trim() ? parseAmount(advance) : 0
    if (estimateValue === null || paidValue === null) {
      setError('Enter valid amounts.')
      return
    }
    const outcome = await run(() =>
      actions.saveJob({
        customerName: name,
        phone,
        device,
        problem,
        status,
        estimate: estimateValue,
        amountPaid: paidValue,
        paymentMode: paidValue > 0 ? payMode : null,
      }),
    )
    if (!outcome) return
    if (!outcome.ok) {
      setError(outcome.message)
      demoError(outcome.message)
      return
    }
    setName('')
    setPhone('')
    setDevice('')
    setProblem('')
    setEstimate('')
    setAdvance('')
    setError('')
    demoSuccess('Demo service job saved')
  }

  async function savePrint() {
    const outcome = await run(() =>
      actions.recordPrint({
        description,
        pages: parseQty(pages) ?? 0,
        copies: parseQty(copies) ?? 0,
        rate: parseAmount(rate) ?? 0,
        paymentMode: printMode,
        customerId: printMode === 'credit' ? printCustomer : null,
      }),
    )
    if (!outcome) return
    if (!outcome.ok) {
      setPrintError(outcome.message)
      demoError(outcome.message)
      return
    }
    setPrintError('')
    demoSuccess('Demo print job recorded')
  }

  return (
    <>
      <PageHeader title="Services / print" description="Register a repair or a print job without an accounting screen." />
      <ClosedDayBanner />
      <DemoNote>Payments update the sample drawer or a customer due. No workshop system is contacted.</DemoNote>
      <Tabs defaultValue="repair">
        <TabsList>
          <TabsTrigger value="repair">Repair / service</TabsTrigger>
          <TabsTrigger value="print">Printing</TabsTrigger>
        </TabsList>
        <TabsContent value="repair" className="grid gap-4">
          <Card>
            <CardHeader>
              <CardTitle>New job</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 md:grid-cols-2">
              {error ? <p role="alert" className="text-sm text-destructive md:col-span-2">{error}</p> : null}
              <TextField id="job-name" label="Customer" value={name} onChange={(event) => setName(event.target.value)} />
              <TextField id="job-phone" label="Mobile" value={phone} onChange={(event) => setPhone(event.target.value)} />
              <TextField id="job-device" label="Device" value={device} onChange={(event) => setDevice(event.target.value)} />
              <SelectField
                id="job-status"
                label="Job status"
                value={status}
                onValueChange={(value) => setStatus(value as JobStatus)}
                options={(Object.keys(jobStatusLabels) as JobStatus[]).map((key) => ({ value: key, label: jobStatusLabels[key] }))}
              />
              <TextField id="job-problem" label="Problem" className="md:col-span-2" value={problem} onChange={(event) => setProblem(event.target.value)} />
              <TextField id="job-estimate" label="Estimate" inputMode="decimal" value={estimate} onChange={(event) => setEstimate(event.target.value)} />
              <TextField id="job-advance" label="Amount received now" inputMode="decimal" value={advance} onChange={(event) => setAdvance(event.target.value)} />
              <ChoiceGroup
                label="Payment mode"
                value={payMode}
                onChange={setPayMode}
                options={[
                  { value: 'cash', label: 'Cash' },
                  { value: 'upi', label: 'UPI' },
                  { value: 'credit', label: 'Credit' },
                ]}
              />
              <div className="md:col-span-2">
                <Button type="button" disabled={pending} onClick={() => void saveJob()}>
                  {pending ? 'Saving…' : 'Save service'}
                </Button>
              </div>
            </CardContent>
          </Card>
          <ul className="grid gap-3">
            {shop.jobs.map((job) => (
              <li key={job.id} className="rounded-card border border-border bg-card p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-medium">{job.device}</p>
                    <p className="text-sm text-muted-foreground">
                      {job.customerName} · {job.problem}
                    </p>
                  </div>
                  <StatusBadge status={job.status} />
                </div>
                <p className="mt-2 text-sm">
                  Estimate {formatINR(job.estimate)} · received {formatINR(job.amountPaid)}
                  {job.demo ? ' · Demo' : ''}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {(Object.keys(jobStatusLabels) as JobStatus[]).map((next) => (
                    <Button
                      key={next}
                      type="button"
                      size="sm"
                      variant={next === job.status ? 'default' : 'outline'}
                      onClick={() => {
                        const outcome = actions.updateJobStatus(job.id, next)
                        if (!outcome.ok) demoError(outcome.message)
                      }}
                    >
                      {jobStatusLabels[next]}
                    </Button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </TabsContent>
        <TabsContent value="print">
          <Card>
            <CardHeader>
              <CardTitle>Print job</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 md:grid-cols-2">
              {printError ? <p role="alert" className="text-sm text-destructive md:col-span-2">{printError}</p> : null}
              <TextField id="print-desc" label="Job" value={description} onChange={(event) => setDescription(event.target.value)} />
              <TextField id="print-pages" label="Pages" inputMode="numeric" value={pages} onChange={(event) => setPages(event.target.value)} />
              <TextField id="print-copies" label="Copies" inputMode="numeric" value={copies} onChange={(event) => setCopies(event.target.value)} />
              <TextField id="print-rate" label="Rate per page" inputMode="decimal" value={rate} onChange={(event) => setRate(event.target.value)} />
              <p className="text-sm md:col-span-2">Amount <Money value={printAmount} /></p>
              <ChoiceGroup
                label="Payment"
                value={printMode}
                onChange={setPrintMode}
                options={[
                  { value: 'cash', label: 'Cash' },
                  { value: 'upi', label: 'UPI' },
                  { value: 'credit', label: 'Credit' },
                ]}
              />
              {printMode === 'credit' ? (
                <SelectField
                  id="print-customer"
                  label="Customer"
                  value={printCustomer}
                  onValueChange={setPrintCustomer}
                  options={shop.customers.map((customer) => ({ value: customer.id, label: customer.name }))}
                />
              ) : null}
              <div className="md:col-span-2">
                <Button type="button" disabled={pending} onClick={() => void savePrint()}>
                  Record print
                </Button>
              </div>
              <ul className="grid gap-2 text-sm md:col-span-2">
                {shop.prints.map((job) => (
                  <li key={job.id}>
                    {formatWhen(job.at)} · {job.description} · {formatINR(job.amount)} · {job.paymentMode}
                    {job.demo ? ' · Demo' : ''}
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </>
  )
}
