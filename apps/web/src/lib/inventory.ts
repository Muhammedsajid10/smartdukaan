import type { Product, StockMeaning, StockStatus } from '@/types/domain'

export const WIREFRAME_INVENTORY_EXAMPLE = `50 Eldino Type-C chargers, Rs 500 each.
90 Samsung Type-C, Rs 500.
10 Samsung V8, Rs 400.
50 mobile pouches, Rs 150.`

export const MANGLISH_INVENTORY_EXAMPLE = `15 tempered glass iphone, Rs 150
8 otg adapter, Rs 99
12 memory card 32gb, Rs 399
25 local bluetooth speaker, Rs 799`

export type ParsedLine = {
  name: string
  qty: number
  price: number
  warning?: string
}

const linePattern =
  /^(\d+)\s+(.+?)\s*,?\s*(?:rs\.?|₹|inr)\s*([0-9][0-9,]*)(?:\s*each)?\s*\.?$/i

export function parseInventoryText(text: string): ParsedLine[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const cleaned = line.replace(/^[-*•]\s*/, '')
      const match = cleaned.match(linePattern)
      if (!match) {
        return {
          name: cleaned,
          qty: 1,
          price: 0,
          warning: 'Enter a quantity and price, for example: 10 Samsung V8, Rs 400',
        }
      }
      return {
        name: match[2].replace(/,$/, '').trim(),
        qty: Number(match[1]),
        price: Number(match[3].replace(/,/g, '')),
      }
    })
}

function tokens(value: string) {
  return value
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 2 && !['each', 'the', 'and', 'for'].includes(token))
}

export function suggestProductId(name: string, products: Product[]) {
  const text = name.toLowerCase()
  const rules: [RegExp, (product: Product) => boolean][] = [
    [/eldino/, (product) => /eldino/i.test(product.name)],
    [/v8/, (product) => /v8/i.test(product.name)],
    [/pouch/, (product) => /pouch/i.test(product.name)],
    [/samsung.*type[-\s]?c|type[-\s]?c.*samsung/, (product) => /samsung type-c/i.test(product.name)],
    [/iphone|ip\s?13/, (product) => /iphone 13/i.test(product.name)],
    [/otg/, (product) => /otg/i.test(product.name)],
    [/memory|32gb|32 gb/, (product) => /32gb/i.test(product.name)],
  ]

  for (const [pattern, test] of rules) {
    if (pattern.test(text)) {
      const found = products.find(test)
      if (found) return found.id
    }
  }

  const words = tokens(text)
  let best: { id: string; score: number } | null = null
  for (const product of products) {
    const score = words.filter((word) => product.name.toLowerCase().includes(word)).length
    if (score >= 2 && (!best || score > best.score)) best = { id: product.id, score }
  }
  return best?.id ?? 'new'
}

export function guessCategory(name: string) {
  const text = name.toLowerCase()
  if (text.includes('pouch')) return 'Pouches'
  if (text.includes('charger')) return 'Chargers'
  if (/(cable|otg|aux)/.test(text)) return 'Cables'
  if (/(glass|cover|guard)/.test(text)) return 'Protection'
  if (/(ear|boat|jbl|speaker|audio)/.test(text)) return 'Audio'
  if (/(memory|card)/.test(text)) return 'Memory'
  if (text.includes('power')) return 'Power'
  return 'Other'
}

export function stockAfterAi(product: Product | null, qty: number, meaning: StockMeaning) {
  if (meaning === 'unknown') {
    if (!product) {
      return {
        stockQty: null as number | null,
        stockStatus: 'unknown' as StockStatus,
        summary: 'New product. Stock stays unknown until someone counts it.',
      }
    }
    return {
      stockQty: product.stockQty,
      stockStatus: product.stockStatus,
      summary: 'On-hand quantity stays as it is.',
    }
  }

  if (meaning === 'opening_count') {
    return {
      stockQty: qty,
      stockStatus: 'verified' as StockStatus,
      summary: `On hand becomes ${qty} and is marked verified.`,
    }
  }

  if (!product) {
    return {
      stockQty: qty,
      stockStatus: 'verified' as StockStatus,
      summary: `New product with ${qty} verified units from this purchase.`,
    }
  }

  if (product.stockStatus === 'verified' && product.stockQty !== null) {
    const next = product.stockQty + qty
    return {
      stockQty: next,
      stockStatus: 'verified' as StockStatus,
      summary: `On hand ${product.stockQty} + ${qty} = ${next}.`,
    }
  }

  return {
    stockQty: product.stockQty,
    stockStatus: product.stockStatus,
    summary: 'Purchase noted. Unknown stock is not replaced until a count.',
  }
}
