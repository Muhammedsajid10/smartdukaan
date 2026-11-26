import { DEMO_TODAY } from '@/lib/constants'

export function roundMoney(value: number) {
  return Math.round(value * 100) / 100
}

export function rupeesToPaise(value: number) {
  if (!Number.isFinite(value) || value < 0) return null
  const paise = Math.round((value + Number.EPSILON) * 100)
  return Number.isSafeInteger(paise) ? paise : null
}

export function formatINR(value: number) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(value)
}

export function formatDate(iso: string) {
  const [year, month, day] = iso.slice(0, 10).split('-').map(Number)
  if (!year || !month || !day) return iso
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(year, month - 1, day))
}

export function formatTime(iso: string) {
  const time = iso.slice(11, 16)
  if (!/^\d{2}:\d{2}$/.test(time)) return ''
  const [hourText, minute] = time.split(':')
  const hour = Number(hourText)
  const suffix = hour >= 12 ? 'PM' : 'AM'
  const hour12 = hour % 12 || 12
  return `${hour12}:${minute} ${suffix}`
}

export function formatWhen(iso: string) {
  const time = formatTime(iso)
  return time ? `${formatDate(iso)}, ${time}` : formatDate(iso)
}

export function formatPhone(phone: string) {
  const digits = phone.replace(/\D/g, '')
  if (digits.length !== 10) return phone
  return `${digits.slice(0, 5)} ${digits.slice(5)}`
}

export function isDemoToday(iso: string) {
  return iso.slice(0, 10) === DEMO_TODAY
}

export function inDateRange(iso: string, from: string, to: string) {
  const day = iso.slice(0, 10)
  return day >= from && day <= to
}

export function demoNow() {
  const now = new Date()
  const hh = String(now.getHours()).padStart(2, '0')
  const mm = String(now.getMinutes()).padStart(2, '0')
  const ss = String(now.getSeconds()).padStart(2, '0')
  return `${DEMO_TODAY}T${hh}:${mm}:${ss}`
}

export function greeting(date = new Date()) {
  const hour = date.getHours()
  if (hour < 12) return 'Good morning'
  if (hour < 17) return 'Good afternoon'
  return 'Good evening'
}

export function parseAmount(value: string) {
  const trimmed = value.trim().replace(/,/g, '')
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return null
  return roundMoney(Number(trimmed))
}

export function parseQty(value: string) {
  if (!/^\d+$/.test(value.trim())) return null
  return Number(value.trim())
}

export function parsePhone(value: string) {
  const digits = value.replace(/\D/g, '')
  if (!/^[6-9]\d{9}$/.test(digits)) return null
  return digits
}

export function isEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
}

export function isGstin(value: string) {
  return /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(value.trim().toUpperCase())
}

export function moneyEquals(a: number, b: number) {
  return Math.abs(roundMoney(a) - roundMoney(b)) < 0.001
}

export function downloadCsv(filename: string, rows: string[][]) {
  const csv = rows
    .map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(','))
    .join('\n')
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

export function newId(prefix: string) {
  const token = crypto.randomUUID().slice(0, 8)
  return `${prefix}-${token}`
}
