import { expect, test } from '@playwright/test'
import { circle, joinTerms, mockRoscaReads } from './rosca-read-fixtures'

test('the organiser sends payout positions without opening memberships or collecting collateral', async ({ page }) => {
  await mockRoscaReads(page, { duration: 10 })
  const organiser = { id: 'owner', role: 'CIRCLE_ADMIN', status: 'ACTIVE' }
  await page.addInitScript(user => localStorage.setItem('user', JSON.stringify(user)), organiser)
  await page.route('**/api/users/me', route => route.fulfill({ json: { data: organiser } }))
  const draft = { ...circle, status: 'DRAFT', payoutLogic: 'ADMIN_ASSIGNED', maxSlotsPerUser: 3, isRequestingUserAdmin: true }
  await page.route('**/api/rosca/family', route => route.fulfill({ json: { data: draft } }))
  await page.route('**/api/admin/rosca/family', route => route.fulfill({ json: { data: draft } }))
  await page.route('**/api/admin/rosca/family/slot-offers', route => route.fulfill({ json: { message: 'Slot offer created' } }))
  await page.goto('/rosca/family?view=manage')
  await page.getByRole('button', { name: 'Offer slots', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Customer’s Ajoti email').fill('ade@example.com')
  await dialog.getByRole('textbox', { name: 'Offered payout positions' }).click()
  for (const position of [1, 5, 8]) {
    await page.getByRole('option', { name: `Position ${position}`, exact: true }).click()
  }
  await dialog.getByLabel('Customer’s Ajoti email').click()
  const request = page.waitForRequest(req => req.url().endsWith('/slot-offers') && req.method() === 'POST')
  await dialog.getByRole('button', { name: 'Send slot offer' }).click()
  expect((await request).postDataJSON()).toEqual({ email: 'ade@example.com', offeredPositions: [1, 5, 8] })
  await expect(page.getByText('Slot offer sent.')).toBeVisible()
})

test('the customer confirms all offered positions and each payment method together', async ({ page }) => {
  await mockRoscaReads(page, { duration: 10 })
  await page.route('**/api/rosca/invite-preview/offer', route => route.fulfill({ json: { data: {
    circle: { ...circle, adminName: 'Circle Admin' },
    expiresAt: '2027-01-01T00:00:00Z',
    terms: joinTerms,
    offeredPositions: [1, 5, 8],
  } } }))
  await page.route('**/api/rosca/join-by-invite', route => route.fulfill({ json: { data: {
    id: 'slot-a', paymentMethod: 'MANUAL',
  } } }))
  await page.goto('/rosca/invite/offer')
  await expect(page.getByText(/₦15,000.00 across 3 slots/)).toBeVisible()
  await expect(page.getByText('Payout position 8')).toBeVisible()
  const confirm = page.getByRole('button', { name: 'Accept slots' })
  await expect(confirm).toBeDisabled()
  await page.getByRole('textbox', { name: 'Contribution payment method' }).nth(1).click()
  await page.getByRole('option', { name: 'Automatic', exact: true }).click()
  await page.getByRole('checkbox', { name: /authorize deductions for the slots set to Automatic/ }).check()
  const request = page.waitForRequest(req => req.url().endsWith('/join-by-invite') && req.method() === 'POST')
  await confirm.click()
  expect((await request).postDataJSON()).toEqual({
    token: 'offer', accepted: true, termsHash: joinTerms.hash,
    slotPaymentMethods: ['MANUAL', 'AUTOMATIC', 'MANUAL'],
  })
  await expect(page.getByText(/You accepted 3 slots in Family Ajo/)).toBeVisible()
})

test('an additional slot can be accepted before verifying a payout account', async ({ page }) => {
  await mockRoscaReads(page, { duration: 10 })
  await page.route('**/api/rosca/my-join-requests', route => route.fulfill({ json: { data: [
    { circleId: circle.id, membershipId: 'existing-slot', status: 'ACTIVE' },
  ] } }))
  await page.route('**/api/rosca/invite-preview/extra-slot', route => route.fulfill({ json: { data: {
    circle: { ...circle, adminName: 'Circle Admin' },
    expiresAt: '2027-01-01T00:00:00Z',
    terms: joinTerms,
    offeredPositions: [5],
  } } }))
  await page.route('**/api/rosca/join-by-invite', route => route.fulfill({ json: { data: {
    id: 'new-slot', paymentMethod: 'MANUAL',
  } } }))

  await page.goto('/rosca/invite/extra-slot')
  await expect(page.getByText('You’ve been offered 1 additional slot')).toBeVisible()
  await expect(page.getByText('Add a bank account verified in your name before receiving a payout from an additional slot.')).toBeVisible()
  const consent = page.getByRole('checkbox')
  const accept = page.getByRole('button', { name: 'Accept slot', exact: true })
  await consent.check()
  await accept.click()
  await expect(page.getByText('Slot accepted', { exact: true })).toBeVisible()
  await expect(page.getByText(/You accepted 1 additional slot in Family Ajo/)).toBeVisible()
})
