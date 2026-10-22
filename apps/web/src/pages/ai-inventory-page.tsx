import { Mic } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  ChoiceGroup,
  ConfirmDialog,
  DemoNote,
  EmptyState,
  PageHeader,
  SelectField,
} from '@/components/shared/common'
import { useDemoStore } from '@/context/demo-store'
import { useDemoAction } from '@/hooks/use-demo-action'
import {
  MANGLISH_INVENTORY_EXAMPLE,
  WIREFRAME_INVENTORY_EXAMPLE,
  parseInventoryText,
  stockAfterAi,
  suggestProductId,
} from '@/lib/inventory'
import { formatINR, parseAmount, parseQty } from '@/lib/format'
import { demoError, demoSuccess } from '@/lib/toast'
import type { StockMeaning } from '@/types/domain'

type Row = {
  key: string
  name: string
  qty: string
  price: string
  meaning: StockMeaning | ''
  matchId: string
  matchTouched: boolean
  warning?: string
}

type SpeechCtor = new () => {
  lang: string
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: (() => void) | null
  start: () => void
}

export function AiInventoryPage() {
  const { shop, actions } = useDemoStore()
  const { pending, run } = useDemoAction()
  const [text, setText] = useState(WIREFRAME_INVENTORY_EXAMPLE)
  const [rows, setRows] = useState<Row[]>([])
  const [notes, setNotes] = useState<string[]>([])
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [error, setError] = useState('')

  async function extract() {
    if (!text.trim()) {
      setError('Describe at least one product.')
      return
    }
    setError('')
    const parsed = await run(() => parseInventoryText(text))
    if (!parsed) return
    setNotes([])
    setRows(
      parsed.map((line, index) => ({
        key: `${index}-${line.name}`,
        name: line.name,
        qty: String(line.qty),
        price: line.price ? String(line.price) : '',
        meaning: '',
        matchId: suggestProductId(line.name, shop.products),
        matchTouched: false,
        warning: line.warning,
      })),
    )
  }

  function listen() {
    const host = window as Window & { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor }
    const Ctor = host.SpeechRecognition ?? host.webkitSpeechRecognition
    if (!Ctor) {
      demoError('Voice input is not available in this browser. Type the products instead.')
      return
    }
    const recognition = new Ctor()
    recognition.lang = 'ml-IN'
    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript ?? ''
      if (transcript) setText((current) => `${current.trim()}\n${transcript}`.trim())
    }
    recognition.onerror = () => demoError('The microphone did not return any text.')
    recognition.start()
  }

  function updateRow(key: string, patch: Partial<Row>) {
    setRows((current) =>
      current.map((row) => {
        if (row.key !== key) return row
        const next = { ...row, ...patch }
        if (patch.name !== undefined && !row.matchTouched) {
          next.matchId = suggestProductId(patch.name, shop.products)
        }
        if (patch.matchId !== undefined) next.matchTouched = true
        return next
      }),
    )
  }

  async function confirm() {
    const payload: { name: string; qty: number; price: number; meaning: StockMeaning; matchId: string }[] = []
    for (const row of rows) {
      const qty = parseQty(row.qty)
      const price = parseAmount(row.price)
      if (!row.meaning) {
        setError('Choose what each row means before confirming.')
        setConfirmOpen(false)
        return
      }
      if (qty === null || price === null) {
        setError('Fix quantity and price on every row. The demo extractor did not save anything.')
        setConfirmOpen(false)
        return
      }
      payload.push({ name: row.name, qty, price, meaning: row.meaning, matchId: row.matchId })
    }
    const outcome = await run(() => actions.applyAiDraft(payload))
    if (!outcome) return
    if (!outcome.ok) {
      setError(outcome.message)
      demoError(outcome.message)
      return
    }
    setNotes(outcome.result)
    setRows([])
    setConfirmOpen(false)
    setError('')
    demoSuccess('Demo review applied in this session')
  }

  const matchOptions = [
    { value: 'new', label: 'Create as new product' },
    ...shop.products.map((product) => ({ value: product.id, label: product.name })),
  ]

  return (
    <>
      <PageHeader
        title="AI inventory"
        description="Describe products in Malayalam, Manglish, or English. Review every row before anything changes."
      />
      <DemoNote>
        This demo reads quantity, name, and price from each line. It is not a live model, and confirming does not write to a database.
      </DemoNote>
      {error ? (
        <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm">
          {error}
        </p>
      ) : null}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>1 · Describe products</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            <label className="sr-only" htmlFor="ai-text">
              Product description
            </label>
            <Textarea id="ai-text" value={text} onChange={(event) => setText(event.target.value)} />
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" onClick={() => setText(WIREFRAME_INVENTORY_EXAMPLE)}>
                Wireframe example
              </Button>
              <Button type="button" variant="outline" onClick={() => setText(MANGLISH_INVENTORY_EXAMPLE)}>
                Manglish example
              </Button>
              <Button type="button" variant="outline" onClick={listen}>
                <Mic />
                Use microphone
              </Button>
              <Button type="button" onClick={() => void extract()} disabled={pending}>
                {pending && rows.length === 0 ? 'Reading lines…' : 'Extract products'}
              </Button>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>2 · Review results</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4">
            {rows.length === 0 && notes.length === 0 ? (
              <EmptyState title="Nothing extracted yet" body="Use the example or type one product per line." />
            ) : null}
            {rows.map((row) => {
              const product = row.matchId === 'new' ? null : shop.products.find((item) => item.id === row.matchId) ?? null
              const qty = parseQty(row.qty)
              const preview =
                row.meaning && qty
                  ? stockAfterAi(product, qty, row.meaning).summary
                  : 'Choose opening count, purchase, or unknown.'
              return (
                <div key={row.key} className="grid gap-2 rounded-md border border-border p-3">
                  {row.warning ? <p className="text-xs text-warning">{row.warning}</p> : null}
                  <Input aria-label="Product name" value={row.name} onChange={(event) => updateRow(row.key, { name: event.target.value })} />
                  <div className="grid grid-cols-2 gap-2">
                    <Input aria-label="Quantity" inputMode="numeric" value={row.qty} onChange={(event) => updateRow(row.key, { qty: event.target.value })} />
                    <Input aria-label="Selling price" inputMode="decimal" value={row.price} onChange={(event) => updateRow(row.key, { price: event.target.value })} />
                  </div>
                  <SelectField
                    id={`match-${row.key}`}
                    label="Duplicate match"
                    value={row.matchId}
                    onValueChange={(value) => updateRow(row.key, { matchId: value })}
                    options={matchOptions}
                  />
                  {product?.sellingPrice ? (
                    <p className="text-xs text-muted-foreground">Current list price {formatINR(product.sellingPrice)}. Confirming uses the price in this row.</p>
                  ) : null}
                  <ChoiceGroup
                    label="What this quantity means"
                    value={row.meaning || 'unset'}
                    onChange={(value) => {
                      if (value === 'unset') return
                      updateRow(row.key, { meaning: value })
                    }}
                    options={[
                      { value: 'opening_count', label: 'Opening count' },
                      { value: 'purchase', label: 'New purchase' },
                      { value: 'unknown', label: 'Unknown stock' },
                    ]}
                  />
                  <p className="text-xs text-muted-foreground">{preview}</p>
                </div>
              )
            })}
            {rows.length > 0 ? (
              <Button type="button" disabled={pending} onClick={() => setConfirmOpen(true)}>
                Confirm review
              </Button>
            ) : null}
            {notes.length > 0 ? (
              <div className="rounded-md border border-primary/30 bg-primary/10 p-3 text-sm">
                <p className="font-medium">Applied in this demo session only</p>
                <ul className="mt-2 grid gap-1">
                  {notes.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
                <p className="mt-2 text-xs">These rows were not written to a database.</p>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Apply this review?"
        description="Opening counts and purchases change the sample stock differently. Nothing leaves this browser."
        confirmLabel="Apply demo review"
        pending={pending}
        onConfirm={() => void confirm()}
      />
    </>
  )
}
