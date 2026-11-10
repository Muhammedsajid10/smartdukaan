import { DEMO_PASSWORD } from '@/lib/constants'
import type { SessionUser } from '@/types/domain'

export const demoUsers: (SessionUser & { password: string })[] = [
  {
    id: 'u-owner',
    name: 'Rahim Koya',
    email: 'owner@smartdukaan.in',
    password: DEMO_PASSWORD,
    role: 'owner',
    shopIds: ['main', 'beach'],
    shops: [],
  },
  {
    id: 'u-staff',
    name: 'Anjali P',
    email: 'staff@smartdukaan.in',
    password: DEMO_PASSWORD,
    role: 'staff',
    shopIds: ['main'],
    shops: [],
  },
]

export function findDemoUser(email: string, password: string) {
  const normalized = email.trim().toLowerCase()
  return demoUsers.find((user) => user.email === normalized && user.password === password) ?? null
}

export function findDemoUserById(id: string) {
  return demoUsers.find((user) => user.id === id) ?? null
}
