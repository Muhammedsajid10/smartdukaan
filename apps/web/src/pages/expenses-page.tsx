import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { ClosedDayBanner, DemoNote, EmptyState, Money, PageHeader, SelectField, TextField } from '@/components/shared/common'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { expenseCategories } from '@/data/options'
import { useDemoStore } from '@/context/demo-store'
import { useDemoAction } from '@/hooks/use-demo-action'
import { DEMO_TODAY } from '@/lib/constants'
import { formatDate, parseAmount, roundMoney } from '@/lib/format'
import { demoError, demoSuccess } from '@/lib/toast'
import type { MoneySource } from '@/types/domain'

export function ExpensesPage() {
  const { shop, actions } = useDemoStore()
  const { pending, run } = useDemoAction()
  const [category, setCategory] = useState<(typeof expenseCategories)[number]>('Staff refreshments')
  const [description, setDescription] = useState('')
  const [amount, setAmount] = useState('')
  const [source, setSource] = useState<MoneySource>('cash')
  const [date, setDate] = useState(DEMO_TODAY)
  const [filterCategory, setFilterCategory] = useState('all')
  const [filterSource, setFilterSource] = useState('all')
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return shop.expenses.filter((expense) => {
      const matchesText = !needle || expense.description.toLowerCase().includes(needle)
      const matchesCategory = filterCategory === 'all' || expense.category === filterCategory
      const matchesSource = filterSource === 'all' || expense.source === filterSource
      return matchesText && matchesCategory && matchesSource
    })
  }, [filterCategory, filterSource, query, shop.expenses])
  const total = roundMoney(rows.reduce((sum, row) => sum + row.amount, 0))

  async function save() {
    const value = parseAmount(amount)
    if (value === null) {
      setError('Enter a valid amount.')
      return
    }
    const outcome = await run(() =>
      actions.recordExpense({ category, description, amount: value, source, at: date }),
    )
    if (!outcome) return
    if (!outcome.ok) {
      setError(outcome.message)
      demoError(outcome.message)
      return
    }
    setDescription('')
    setAmount('')
    setError('')
    demoSuccess('Demo expense saved')
  }

  return (
    <>
      <PageHeader title="Expenses" description="Shop spending, separate from supplier purchases." />
      <ClosedDayBanner />
      <DemoNote>Cash expenses reduce the sample drawer for that date.</DemoNote>
      <Card>
        <CardHeader>
          <CardTitle>Add expense</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2">
          {error ? <p role="alert" className="text-sm text-destructive md:col-span-2">{error}</p> : null}
          <SelectField
            id="expense-category"
            label="Category"
            value={category}
            onValueChange={(value) => setCategory(value as (typeof expenseCategories)[number])}
            options={expenseCategories.map((item) => ({ value: item, label: item }))}
          />
          <TextField id="expense-date" label="Date" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          <TextField id="expense-desc" label="Description" value={description} onChange={(event) => setDescription(event.target.value)} />
          <TextField id="expense-amount" label="Amount" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} />
          <SelectField
            id="expense-source"
            label="Payment source"
            value={source}
            onValueChange={(value) => setSource(value as MoneySource)}
            options={[
              { value: 'cash', label: 'Cash drawer' },
              { value: 'upi', label: 'UPI' },
              { value: 'bank', label: 'Bank' },
            ]}
          />
          <div className="md:col-span-2">
            <Button type="button" disabled={pending} onClick={() => void save()}>
              {pending ? 'Saving…' : 'Save expense'}
            </Button>
          </div>
        </CardContent>
      </Card>
      <div className="grid items-end gap-3 md:grid-cols-3">
        <div>
          <label className="sr-only" htmlFor="expense-search">Search expenses</label>
          <Input id="expense-search" placeholder="Search description" value={query} onChange={(event) => setQuery(event.target.value)} />
        </div>
        <SelectField
          id="filter-category"
          label="Category"
          value={filterCategory}
          onValueChange={setFilterCategory}
          options={[{ value: 'all', label: 'All categories' }, ...expenseCategories.map((item) => ({ value: item, label: item }))]}
        />
        <SelectField
          id="filter-source"
          label="Source"
          value={filterSource}
          onValueChange={setFilterSource}
          options={[
            { value: 'all', label: 'All sources' },
            { value: 'cash', label: 'Cash drawer' },
            { value: 'upi', label: 'UPI' },
            { value: 'bank', label: 'Bank' },
          ]}
        />
      </div>
      <p className="text-sm text-muted-foreground">
        Filtered total <span className="font-semibold text-foreground"><Money value={total} /></span>
      </p>
      {rows.length === 0 ? (
        <EmptyState title="No expenses" body="Nothing matches these filters." />
      ) : (
        <Table className="stack-rows">
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Category</TableHead>
              <TableHead>Description</TableHead>
              <TableHead>Source</TableHead>
              <TableHead className="text-right">Amount</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell label="Date">{formatDate(row.at)}</TableCell>
                <TableCell label="Category">{row.category}</TableCell>
                <TableCell label="Description">
                  {row.description}
                  {row.demo ? ' · Demo' : ''}
                </TableCell>
                <TableCell label="Source">{row.source}</TableCell>
                <TableCell label="Amount" className="text-right"><Money value={row.amount} /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </>
  )
}
