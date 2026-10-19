import { useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { Header } from '@/components/layout/header'
import { MobileNav } from '@/components/layout/mobile-nav'
import { Sidebar } from '@/components/layout/sidebar'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'

export function AppLayout() {
  const location = useLocation()
  const [openPath, setOpenPath] = useState<string | null>(null)
  const open = openPath === location.pathname
  function setOpen(next: boolean) {
    setOpenPath(next ? location.pathname : null)
  }

  return (
    <div className="min-h-svh bg-background text-foreground">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <div className="flex min-h-svh">
        <Sidebar className="sticky top-0 hidden h-svh lg:flex" />
        <div className="flex min-w-0 flex-1 flex-col">
          <Header onMenu={() => setOpen(true)} />
          <main id="main" tabIndex={-1} className="flex-1 px-4 py-5 pb-24 outline-none lg:px-6 lg:pb-8">
            <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
              <Outlet />
            </div>
          </main>
        </div>
      </div>
      <MobileNav onMore={() => setOpen(true)} />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="top-0 left-0 h-svh max-h-none w-72 max-w-[85vw] translate-x-0 translate-y-0 rounded-none p-0">
          <DialogTitle className="sr-only">Navigation</DialogTitle>
          <DialogDescription className="sr-only">Shop modules</DialogDescription>
          <Sidebar onNavigate={() => setOpen(false)} className="w-full border-0" />
        </DialogContent>
      </Dialog>
    </div>
  )
}
