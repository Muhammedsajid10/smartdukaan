import { useState } from 'react'
import { ThemeToggle } from '@/components/layout/theme-toggle'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { DemoNote, PageHeader, SelectField, StatusBadge, TextField } from '@/components/shared/common'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useTheme } from '@/context/theme-context'
import { useDemoStore } from '@/context/demo-store'
import { useDemoAction } from '@/hooks/use-demo-action'
import { parseQty } from '@/lib/format'
import { demoError, demoSuccess } from '@/lib/toast'
import type { TeamRole } from '@/types/domain'

export function SettingsPage() {
  const { shop, shopId, data, actions } = useDemoStore()
  const { theme } = useTheme()
  const { pending, run } = useDemoAction()
  const [profileShop, setProfileShop] = useState(shopId)
  const [profile, setProfile] = useState(shop.profile)
  if (profileShop !== shopId) {
    setProfileShop(shopId)
    setProfile(shop.profile)
  }
  const [profileError, setProfileError] = useState('')
  const [threshold, setThreshold] = useState(String(data.preferences.lowStockThreshold))
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<TeamRole>('employee')
  const [teamError, setTeamError] = useState('')

  async function saveProfile() {
    const outcome = await run(() =>
      actions.updateProfile({
        name: profile.name,
        address: profile.address,
        phone: profile.phone,
        gstin: profile.gstin,
        receiptFooter: profile.receiptFooter,
      }),
    )
    if (!outcome) return
    if (!outcome.ok) {
      setProfileError(outcome.message)
      demoError(outcome.message)
      return
    }
    setProfileError('')
    demoSuccess('Demo shop profile updated')
  }

  async function savePrefs() {
    const value = parseQty(threshold)
    if (value === null) {
      demoError('Enter a whole number for the low-stock threshold.')
      return
    }
    const outcome = await run(() => actions.updatePreferences({ lowStockThreshold: value }))
    if (!outcome) return
    if (!outcome.ok) {
      demoError(outcome.message)
      return
    }
    demoSuccess('Demo preferences updated')
  }

  async function addMember() {
    const outcome = await run(() => actions.addTeamMember({ name, email, role }))
    if (!outcome) return
    if (!outcome.ok) {
      setTeamError(outcome.message)
      demoError(outcome.message)
      return
    }
    setName('')
    setEmail('')
    setTeamError('')
    demoSuccess('Demo staff row added')
  }

  return (
    <>
      <PageHeader title="Settings" description="Shop profile, sample staff, and how this browser shows the app." />
      <DemoNote>
        Theme is remembered in this browser. Staff added here are not real accounts and cannot sign in. Shop activity still resets on refresh.
      </DemoNote>
      <Tabs defaultValue="shop">
        <TabsList>
          <TabsTrigger value="shop">Shop profile</TabsTrigger>
          <TabsTrigger value="team">Team</TabsTrigger>
          <TabsTrigger value="preferences">Preferences</TabsTrigger>
        </TabsList>
        <TabsContent value="shop">
          <Card>
            <CardHeader>
              <CardTitle>{shop.profile.name}</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3">
              {profileError ? <p role="alert" className="text-sm text-destructive">{profileError}</p> : null}
              <TextField id="shop-name" label="Shop name" value={profile.name} onChange={(event) => setProfile({ ...profile, name: event.target.value })} />
              <TextField id="shop-address" label="Address" value={profile.address} onChange={(event) => setProfile({ ...profile, address: event.target.value })} />
              <TextField id="shop-phone" label="Phone" value={profile.phone} onChange={(event) => setProfile({ ...profile, phone: event.target.value })} />
              <TextField id="shop-gstin" label="GSTIN" value={profile.gstin} onChange={(event) => setProfile({ ...profile, gstin: event.target.value })} hint="Sample value. Leave blank if you do not want one on the demo receipt." />
              <TextField id="shop-footer" label="Receipt footer" value={profile.receiptFooter} onChange={(event) => setProfile({ ...profile, receiptFooter: event.target.value })} />
              <Button type="button" className="w-fit" disabled={pending} onClick={() => void saveProfile()}>
                Save shop profile
              </Button>
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="team" className="grid gap-4">
          <Table className="stack-rows">
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Role</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.team.map((member) => (
                <TableRow key={member.id}>
                  <TableCell label="Name">
                    {member.name}
                    {member.demo ? ' · Demo' : ''}
                  </TableCell>
                  <TableCell label="Email">{member.email}</TableCell>
                  <TableCell label="Role">
                    <StatusBadge status={member.role === 'owner' ? 'verified' : member.role === 'manager' ? 'pending' : 'unknown'} />
                    <span className="ml-2 capitalize">{member.role}</span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <Card>
            <CardHeader>
              <CardTitle>Add a demo staff row</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 md:grid-cols-2">
              {teamError ? <p role="alert" className="text-sm text-destructive md:col-span-2">{teamError}</p> : null}
              <TextField id="staff-name" label="Name" value={name} onChange={(event) => setName(event.target.value)} />
              <TextField id="staff-email" label="Email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} />
              <SelectField
                id="staff-role"
                label="Role"
                value={role}
                onValueChange={(value) => setRole(value as TeamRole)}
                options={[
                  { value: 'employee', label: 'Employee' },
                  { value: 'manager', label: 'Manager' },
                  { value: 'owner', label: 'Owner' },
                ]}
              />
              <div className="md:col-span-2">
                <Button type="button" disabled={pending} onClick={() => void addMember()}>
                  Add to demo list
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="preferences">
          <Card>
            <CardContent className="grid gap-4 pt-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium">Theme</p>
                  <p className="text-xs text-muted-foreground">
                    {theme === 'dark' ? 'Dark' : 'Light'} is saved in this browser. The navbar toggle uses the same choice.
                  </p>
                </div>
                <ThemeToggle />
              </div>
              <TextField
                id="threshold"
                label="Low-stock threshold"
                inputMode="numeric"
                value={threshold}
                onChange={(event) => setThreshold(event.target.value)}
                hint="Verified products at or below this quantity show as low stock."
              />
              <label className="flex items-center justify-between gap-3 text-sm">
                <span>Show demo hints</span>
                <Switch
                  checked={data.preferences.showDemoHints}
                  onCheckedChange={(checked) => {
                    const outcome = actions.updatePreferences({ showDemoHints: checked === true })
                    if (!outcome.ok) demoError(outcome.message)
                  }}
                  aria-label="Show demo hints"
                />
              </label>
              <Button type="button" className="w-fit" disabled={pending} onClick={() => void savePrefs()}>
                Save threshold
              </Button>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </>
  )
}
