import type { ShopProfile } from '@/types/domain'

export const shopProfiles: ShopProfile[] = [
  {
    id: 'main',
    name: 'Main Shop',
    address: 'SM Street, Kozhikode, Kerala 673001',
    phone: '0495 234 1100',
    gstin: '32ABCDE1234F1Z5',
    receiptFooter: 'Thank you. This demo bill is not a tax invoice.',
  },
  {
    id: 'beach',
    name: 'Beach Road Outlet',
    address: 'Beach Road, Kozhikode, Kerala 673032',
    phone: '0495 276 4410',
    gstin: '32ABCDE1234F1Z6',
    receiptFooter: 'Thank you for visiting Beach Road Outlet.',
  },
]

export function profileFor(id: ShopProfile['id']) {
  const profile = shopProfiles.find((shop) => shop.id === id)
  if (!profile) throw new Error(`Unknown shop ${id}`)
  return { ...profile }
}
