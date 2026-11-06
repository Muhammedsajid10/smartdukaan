/**
 * Demo-only browser storage. These keys keep a refresh from dumping the
 * walkthrough back to the sign-in screen.
 *
 * - smartdukaan.auth.session — non-sensitive marker that a refresh cookie exists.
 * - smartdukaan.demo.shop — last selected sample shop.
 * - smartdukaan.demo.theme — light or dark preference.
 *
 * Sales, stock, dues, and other shop activity stay in memory and reset on
 * refresh or sign-out. Nothing here is a real account or database.
 */

export const storageKeys = {
  authSession: 'smartdukaan.auth.session',
  session: 'smartdukaan.demo.session',
  shop: 'smartdukaan.demo.shop',
  theme: 'smartdukaan.demo.theme',
} as const

export function readStorage(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export function writeStorage(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* Private mode can block storage. The demo still works until refresh. */
  }
}

export function removeStorage(key: string) {
  try {
    localStorage.removeItem(key)
  } catch {
    /* Ignore storage failures in the demo. */
  }
}
