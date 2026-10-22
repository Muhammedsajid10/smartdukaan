import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { DemoNote, EmptyState, LoadingBlock, Money, PageHeader, StatusBadge, TextField } from '@/components/shared/common'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useDemoStore } from '@/context/demo-store'
import { useDemoAction } from '@/hooks/use-demo-action'
import { useInitialLoad } from '@/hooks/use-initial-load'
import { formatPhone } from '@/lib/format'
import { creditStatus, customerBalances, totalDues } from '@/lib/metrics'
import { demoError, demoSuccess } from '@/lib/toast'

export function CustomersPage() {
  const { shop, actions } = useDemoStore()
  const loading = useInitialLoad()
  const { pending, run } = useDemoAction()
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return customerBalances(shop)
      .filter(({ customer }) => `${customer.name} ${customer.phone}`.toLowerCase().includes(needle))
      .sort((a, b) => b.due - a.due)
  }, [query, shop])

  async function save() {
    const outcome = await run(() => actions.addCustomer({ name, phone, notes }))
    if (!outcome) return
    if (!outcome.ok) {
      setError(outcome.message)
      demoError(outcome.message)
      return
    }
    setOpen(false)
    setName('')
    setPhone('')
    setNotes('')
    setError('')
    demoSuccess('Demo customer added')
  }

  if (loading) return <LoadingBlock />

  return (
    <>
      <PageHeader
        title="Customers / credit"
        description="A credit sale creates a due. Collecting it later is not another sale."
        actions={
          <Button type="button" onClick={() => setOpen(true)}>
            Add customer
          </Button>
        }
      />
      <DemoNote>A credit sale creates a due. Collecting it is a separate step and is not another sale.</DemoNote>
      <p className="text-sm text-muted-foreground">
        Total due <span className="font-semibold text-foreground"><Money value={totalDues(shop)} /></span>
      </p>
      <label className="sr-only" htmlFor="customer-search">Search customers</label>
      <Input id="customer-search" placeholder="Search by name or mobile" value={query} onChange={(event) => setQuery(event.target.value)} />
      {rows.length === 0 ? (
        <EmptyState title="No customers match" body="Try another name or mobile number." />
      ) : (
        <Table className="stack-rows">
          <TableHeader>
            <TableRow>
              <TableHead>Customer</TableHead>
              <TableHead>Mobile</TableHead>
              <TableHead className="text-right">Due</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(({ customer, due }) => (
              <TableRow key={customer.id}>
                <TableCell label="Customer">
                  <Link className="font-medium hover:text-primary" to={`/customers/${customer.id}`}>
                    {customer.name}
                  </Link>
                </TableCell>
                <TableCell label="Mobile">{formatPhone(customer.phone)}</TableCell>
                <TableCell label="Due" className="text-right"><Money value={due} /></TableCell>
                <TableCell label="Status">
                  <StatusBadge status={creditStatus(shop, customer.id)} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add customer</DialogTitle>
          </DialogHeader>
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <TextField id="cust-name" label="Name" value={name} onChange={(event) => setName(event.target.value)} />
          <TextField id="cust-phone" label="Mobile" inputMode="numeric" value={phone} onChange={(event) => setPhone(event.target.value)} />
          <TextField id="cust-notes" label="Notes" value={notes} onChange={(event) => setNotes(event.target.value)} />
          <DialogFooter>
            <Button type="button" onClick={() => void save()} disabled={pending}>
              {pending ? 'Saving…' : 'Save in demo'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
