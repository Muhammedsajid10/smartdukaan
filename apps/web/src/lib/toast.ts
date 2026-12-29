import { toast } from 'sonner'

export function success(title: string) {
  toast.success(title)
}

export function demoSuccess(title: string) {
  toast.success(title, {
    description: 'Demo session only. Nothing was saved to a database.',
  })
}

export function demoError(message: string) {
  toast.error(message)
}

export function failure(message: string) {
  toast.error(message)
}
