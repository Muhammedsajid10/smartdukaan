function pad(value: number) {
  return String(value).padStart(2, '0')
}

/** Calendar date in the user's local time zone, as YYYY-MM-DD. */
export function toIsoDate(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** Shift a YYYY-MM-DD date by whole calendar days in local time. */
export function addIsoDays(isoDate: string, days: number) {
  const [year, month, day] = isoDate.slice(0, 10).split('-').map(Number)
  if (!year || !month || !day) return isoDate.slice(0, 10)
  const date = new Date(year, month - 1, day)
  date.setDate(date.getDate() + days)
  return toIsoDate(date)
}

/** Shop day for this browser session, using the user's local time zone. */
export const DEMO_TODAY = toIsoDate(new Date())

export const DEMO_PASSWORD = 'demo1234'
export const LOW_STOCK_DEFAULT = 5

export const DEMO_SAVE_NOTE =
  'This stays in the demo session on this device. It is not saved to a database and does not move real money or stock.'
