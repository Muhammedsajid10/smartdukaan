import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { EmptyState, PageHeader } from '@/components/shared/common'

export function NotFoundPage() {
  return (
    <>
      <PageHeader title="Page not found" />
      <EmptyState title="That screen is not part of SmartDukaan" body="Use the menu to get back to a shop module." />
      <Button asChild className="w-fit">
        <Link to="/">Back to dashboard</Link>
      </Button>
    </>
  )
}
