import { expect, test } from '@playwright/test'
import { circle, joinTerms, mockRoscaReads } from './rosca-read-fixtures'

const first = { membershipId: 'slot-a', slotNumber: 1, status: 'ACTIVE', payoutPosition: 1 }
const second = { membershipId: 'slot-b', slotNumber: 2, status: 'ACTIVE', payoutPosition: 3 }
const multiCircle = {
  ...circle,
  maxSlotsPerUser: 2,
  userMemberships: [first, second],
  members: [first, second].map(slot => ({ ...slot, userId: 'member', name: 'Test Member', position: slot.payoutPosition })),
}

test('each slot has its own history, contribution and profile preference', async ({ page }) => {
  await mockRoscaReads(page, { duration: 5 })
  await page.route('**/api/rosca/my-participations', route => route.fulfill({ json: { data: [multiCircle] } }))
  await page.route('**/api/rosca/family', route => route.fulfill({ json: { data: multiCircle } }))
  const writes: unknown[] = []
  const preferenceWrites: unknown[] = []
  const methods: Record<string, string> = { 'slot-a': 'MANUAL', 'slot-b': 'MANUAL' }
  await page.route('**/api/rosca/family/contributions**', route => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/payment-preference')) {
      if (route.request().method() === 'PATCH') {
        const body = route.request().postDataJSON()
        preferenceWrites.push(body)
        methods[body.membershipId] = body.paymentMethod
        return route.fulfill({ json: { data: { paymentMethod: body.paymentMethod } } })
      }
      return route.fulfill({ json: { data: { paymentMethod: methods[url.searchParams.get('membershipId') ?? ''] } } })
    }
    if (!url.pathname.endsWith('/contributions')) return route.fallback()
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON()
      writes.push(body)
      return route.fulfill({ json: { data: {
        id: 'partial', membershipId: body.membershipId, cycleNumber: body.cycleNumber,
        amount: '1500000', penaltyAmount: '0', paidAt: '2026-11-01T00:00:00Z', status: 'COMPLETED',
      } } })
    }
    const membershipId = url.searchParams.get('membershipId')
    return route.fulfill({ json: { data: membershipId === 'slot-a' ? [{
      id: 'receipt-a', membershipId, cycleNumber: 2, amount: '5000000', penaltyAmount: '0',
      paidAt: '2026-11-01T00:00:00Z',
    }] : [] } })
  })

  await page.goto('/rosca?tab=joined')
  await expect(page.getByText(/Slot 1 · ACTIVE · Payout position 1/)).toBeVisible()
  await expect(page.getByText(/Slot 2 · ACTIVE · Payout position 3/)).toBeVisible()
  const early = page.getByRole('button', { name: 'Pay Cycle 3 Early' })
  const review = page.getByRole('dialog')
  await early.click()
  await expect(review).toContainText('Family Ajo')
  await expect(review).toContainText('Slot 1 · Cycle 3')
  await expect(review).toContainText('₦50,000.00 remaining')
  await expect(review.getByRole('button', { name: 'Confirm & Pay' })).toHaveCount(0)
  await expect(review).toContainText('Slot 2 · Cycle 2 · ₦50,000.00 outstanding')
  await review.getByRole('button', { name: 'Pay Slot 2 instead' }).click()
  await expect(review).toContainText('Slot 2')
  await expect(review).toContainText('Cycle 2')
  expect(writes).toEqual([])
  await review.getByRole('button', { name: 'Cancel' }).click()
  await early.click()
  await review.getByRole('button', { name: 'Continue to Cycle 3 · Slot 1' }).click()
  expect(writes).toEqual([])
  await review.getByRole('button', { name: 'Cancel' }).click()
  await early.click()
  await review.getByRole('button', { name: 'Go back' }).click()
  expect(writes).toEqual([])
  await page.goto('/rosca/family?tab=growth&membershipId=slot-a')
  await page.getByRole('button', { name: 'Pay next cycle early' }).click()
  await review.getByRole('button', { name: 'Pay Slot 2 instead' }).click()
  await expect(page.getByRole('textbox', { name: 'Participation slot', includeHidden: true })).toHaveValue(/Slot 2/)
  expect(writes).toEqual([])
  const payment = page.getByRole('dialog')
  await expect(payment).toContainText('Slot 2')
  await expect(payment).toContainText('₦50,000.00')
  await payment.getByRole('button', { name: 'Confirm & Pay' }).click()
  expect(writes).toEqual([{ membershipId: 'slot-b', cycleNumber: 2 }])

  await page.goto('/my-profile')
  const section = page.getByRole('region', { name: 'Ajo contribution preferences' })
  const circlePicker = section.getByRole('textbox', { name: 'Active circle' })
  const paymentPicker = section.getByRole('textbox', { name: 'Contribution payment method' })
  await circlePicker.click()
  await page.getByRole('option', { name: 'Family Ajo · Slot 2' }).click()
  await expect(paymentPicker).toHaveValue('Manual')
  await paymentPicker.click()
  await page.getByRole('option', { name: 'Automatic', exact: true }).click()
  await section.getByRole('button', { name: 'Save payment preference' }).click()
  await expect(section.getByText('Payment preference saved')).toBeVisible()
  expect(preferenceWrites).toEqual([{ membershipId: 'slot-b', paymentMethod: 'AUTOMATIC' }])
  await circlePicker.click()
  await page.getByRole('option', { name: 'Family Ajo · Slot 1' }).click()
  await expect(paymentPicker).toHaveValue('Manual')
})

test('a member at the group cap can request one additional slot in a Draft circle', async ({ page }) => {
  await mockRoscaReads(page, { duration: 5 })
  const draft = { ...multiCircle, status: 'DRAFT', userMemberships: [first], filledSlots: 1 }
  await page.route('**/api/rosca/family', route => route.fulfill({ json: { data: draft } }))
  await page.route('**/api/rosca/my-join-requests', route => route.fulfill({ json: { data: [] } }))
  await page.route('**/api/rosca/join-eligibility', route => route.fulfill({ json: { data: {
    limit: 3, remaining: 0, ongoingMemberships: 3, canJoin: false,
  } } }))
  const joins: unknown[] = []
  await page.route('**/api/rosca/family/join', route => {
    joins.push(route.request().postDataJSON())
    return route.fulfill({ json: { data: { id: 'slot-b', paymentMethod: 'AUTOMATIC', status: 'PENDING' } } })
  })
  await page.goto('/rosca/family')
  await page.getByRole('button', { name: 'Request another slot' }).click()
  await expect(page.getByText(/additional slot reserves its own collateral/)).toBeVisible()
  await page.getByRole('textbox', { name: 'Contribution payment method' }).click()
  await page.getByRole('option', { name: 'Automatic', exact: true }).click()
  await page.getByRole('checkbox', { name: /authorize automatic wallet deductions/ }).check()
  await page.getByRole('button', { name: 'Submit slot request' }).click()
  await expect(page.getByText('Slot request submitted · Automatic contributions')).toBeVisible()
  expect(joins).toEqual([{ accepted: true, termsHash: joinTerms.hash, paymentMethod: 'AUTOMATIC' }])
})

test('an active circle cannot submit another slot request', async ({ page }) => {
  await mockRoscaReads(page, { duration: 5 })
  await page.route('**/api/rosca/family', route => route.fulfill({ json: { data: { ...multiCircle, userMemberships: [first] } } }))
  await page.goto('/rosca/family')
  await expect(page.getByRole('textbox', { name: 'Participation slot' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Request another slot' })).toHaveCount(0)
  await page.goto('/rosca/family/join?addSlot=1')
  await expect(page.getByText('This circle has started or is closed.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Submit slot request' })).toBeDisabled()
})

test('an organiser approves only the selected pending slot', async ({ page }) => {
  await mockRoscaReads(page, { duration: 5 })
  const organiser = { id: 'owner', role: 'CIRCLE_ADMIN', status: 'ACTIVE' }
  await page.addInitScript(user => localStorage.setItem('user', JSON.stringify(user)), organiser)
  await page.route('**/api/users/me', route => route.fulfill({ json: { data: organiser } }))
  await page.route('**/api/admin/rosca/join-requests', route => route.fulfill({ json: { data: [{
    circleId: 'family', circleName: 'Family Ajo', pendingCount: 2,
  }] } }))
  const pending = [first, second].map(slot => ({
    ...slot, userId: 'member', name: 'Test Member', requestedAt: '2026-11-01T00:00:00Z',
    trustScore: 60, completedCycles: 0, onTimePaymentRate: null,
  }))
  let approved = false
  await page.route('**/api/admin/rosca/family/join-requests', route => route.fulfill({ json: {
    data: approved ? pending.slice(0, 1) : pending,
  } }))
  const targets: string[] = []
  await page.route('**/api/admin/rosca/family/slots/*/approve', route => {
    targets.push(new URL(route.request().url()).pathname)
    approved = true
    return route.fulfill({ json: { message: 'Slot approved' } })
  })
  await page.goto('/manage-join-request')
  await expect(page.getByText('Test Member · Slot 2')).toBeVisible()
  await page.getByRole('button', { name: 'Accept', exact: true }).nth(1).click()
  await page.getByRole('button', { name: 'Accept User' }).click()
  await expect(page.getByText('Request accepted successfully')).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
  await expect(page.getByText('Test Member · Slot 1')).toBeVisible()
  await expect(page.getByText('Test Member · Slot 2')).toHaveCount(0)
  expect(targets).toEqual(['/api/admin/rosca/family/slots/slot-b/approve'])
})

test('an organiser assigns three slots in one request without duplicate or adjacent positions', async ({ page }) => {
  await mockRoscaReads(page, { duration: 5 })
  const organiser = { id: 'owner', role: 'CIRCLE_ADMIN', status: 'ACTIVE' }
  await page.addInitScript(user => localStorage.setItem('user', JSON.stringify(user)), organiser)
  await page.route('**/api/users/me', route => route.fulfill({ json: { data: organiser } }))
  const assignments = [
    { ...multiCircle.members[0], position: 1 },
    { ...multiCircle.members[1], position: 3 },
    { ...multiCircle.members[1], membershipId: 'slot-c', slotNumber: 3, position: 6 },
    { ...multiCircle.members[0], membershipId: 'slot-other', slotNumber: 1, userId: 'other', name: 'Other Member', position: 2 },
  ]
  const draft = { ...multiCircle, status: 'DRAFT', payoutLogic: 'ADMIN_ASSIGNED', isRequestingUserAdmin: true, members: assignments }
  await page.route('**/api/rosca/family', route => route.fulfill({ json: { data: draft } }))
  await page.route('**/api/admin/rosca/family', route => route.fulfill({ json: { data: draft } }))
  const writes: unknown[] = []
  await page.route('**/api/admin/rosca/family/payout-config', route => {
    if (route.request().method() === 'PATCH') {
      writes.push(route.request().postDataJSON())
      return route.fulfill({ json: { message: 'Saved' } })
    }
    return route.fulfill({ json: { data: { payoutLogic: 'ADMIN_ASSIGNED', allAssigned: true, assignments } } })
  })
  await page.goto('/rosca/family?view=manage')
  await page.getByRole('row').filter({ hasText: 'Test Member · Slot 2' }).getByRole('button', { name: 'Assign Position' }).click()
  const dialog = page.getByRole('dialog')
  const choosePosition = async (slot: number, position: number) => {
    await dialog.getByRole('textbox', { name: `Slot ${slot} payout position` }).click()
    await page.getByRole('option', { name: `Position ${position}`, exact: true }).click()
  }
  const save = dialog.getByRole('button', { name: 'Save positions' })
  await choosePosition(2, 1)
  await save.click()
  await expect(dialog.getByText(/Use unique payout positions/)).toBeVisible()
  await choosePosition(2, 5)
  await save.click()
  await expect(dialog.getByText(/leave a gap between slots/)).toBeVisible()
  expect(writes).toEqual([])
  await choosePosition(3, 8)
  await save.click()
  await expect(dialog.getByText('Positions assigned', { exact: true })).toBeVisible()
  expect(writes).toEqual([{ payoutLogic: 'ADMIN_ASSIGNED', assignments: [
    { userId: 'member', membershipId: 'slot-a', position: 1 },
    { userId: 'other', membershipId: 'slot-other', position: 2 },
    { userId: 'member', membershipId: 'slot-b', position: 5 },
    { userId: 'member', membershipId: 'slot-c', position: 8 },
  ] }])
})
