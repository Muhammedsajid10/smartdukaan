import { useRef, useState } from 'react'

export function useDemoAction() {
  const lock = useRef(false)
  const [pending, setPending] = useState(false)

  async function run<T>(work: () => T) {
    if (lock.current) return null
    lock.current = true
    setPending(true)
    try {
      await new Promise((resolve) => window.setTimeout(resolve, 650))
      return work()
    } finally {
      lock.current = false
      setPending(false)
    }
  }

  return { pending, run }
}
