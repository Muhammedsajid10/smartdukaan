import { ErrorState, PageHeader } from '@/components/shared/common'

export function DeniedPage() {
  return (
    <>
      <PageHeader title="Not available" description="This sample role cannot open that module." />
      <ErrorState
        title="Owner access only"
        body="Sign in with the owner sample account to open expenses, reports, and settings."
      />
    </>
  )
}
