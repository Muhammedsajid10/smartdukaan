import type { JobStatus, SimProvider } from '@/types/domain'

export const productCategories = [
  'Chargers',
  'Cables',
  'Audio',
  'Protection',
  'Pouches',
  'Power',
  'Memory',
  'Other',
] as const

export const simProviders: SimProvider[] = ['Jio', 'Airtel', 'Vi', 'BSNL']

export const expenseCategories = [
  'Rent',
  'Electricity',
  'Staff refreshments',
  'Delivery',
  'Packaging',
  'Internet',
  'Other',
] as const

export const jobStatusLabels: Record<JobStatus, string> = {
  received: 'Received',
  in_progress: 'In progress',
  ready: 'Ready',
  delivered: 'Delivered',
}

export const stockStatusLabels = {
  verified: 'Verified',
  count_needed: 'Count needed',
  unknown: 'Unknown',
} as const
