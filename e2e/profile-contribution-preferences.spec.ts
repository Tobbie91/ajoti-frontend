import { expect, test } from '@playwright/test'
import { circle, mockRoscaReads } from './rosca-read-fixtures'

test('profile changes only the selected active circle and shows the saved join default', async ({ page }) => {
  await mockRoscaReads(page, { duration: 5 })
  await page.route('**/api/users/me', route => route.fulfill({ json: { data: {
    id: 'member', firstName: 'Test', lastName: 'Member', role: 'MEMBER', status: 'ACTIVE',
    defaultContributionPaymentMethod: 'AUTOMATIC',
  } } }))
  await page.route('**/api/rosca/my-participations', route => route.fulfill({ json: { data: [
    circle,
    { ...circle, id: 'friends', name: 'Friends Ajo' },
    { ...circle, id: 'draft', name: 'Draft Ajo', status: 'DRAFT' },
    { ...circle, id: 'former', name: 'Former Ajo', userMembershipStatus: 'COMPLETED' },
  ] } }))
  const updates: { id: string; payload: unknown }[] = []
  const methods: Record<string, string> = { family: 'MANUAL', friends: 'AUTOMATIC' }
  await page.route('**/api/rosca/*/contributions/payment-preference', route => {
    const id = new URL(route.request().url()).pathname.split('/')[3]
    if (route.request().method() === 'PATCH') {
      const payload = route.request().postDataJSON()
      updates.push({ id, payload })
      methods[id] = payload.paymentMethod
    }
    return route.fulfill({ json: { data: { paymentMethod: methods[id] } } })
  })

  await page.goto('/my-profile', { waitUntil: 'domcontentloaded' })
  const section = page.getByRole('region', { name: 'Ajo contribution preferences' })
  await expect(section.getByText(/Default for future joins:/)).toContainText('Automatic')
  const circles = section.getByRole('textbox', { name: 'Active circle' })
  const method = section.getByRole('textbox', { name: 'Contribution payment method' })
  const save = section.getByRole('button', { name: 'Save payment preference' })

  await circles.click()
  await expect(page.getByRole('option', { name: 'Draft Ajo' })).toHaveCount(0)
  await expect(page.getByRole('option', { name: 'Former Ajo' })).toHaveCount(0)
  await page.getByRole('option', { name: 'Family Ajo' }).click()
  await expect(method).toHaveValue('Manual')
  await method.click()
  await page.getByRole('option', { name: 'Automatic', exact: true }).click()
  await expect(section.getByText(/15 minutes before the deadline/)).toBeVisible()
  expect(updates).toEqual([])
  await save.click()
  await expect(section.getByText('Payment preference saved')).toBeVisible()

  await circles.click()
  await page.getByRole('option', { name: 'Friends Ajo' }).click()
  await expect(method).toHaveValue('Automatic')
  await expect(section.getByText('Payment preference saved')).toHaveCount(0)
  await method.click()
  await page.getByRole('option', { name: 'Manual', exact: true }).click()
  await save.click()
  await expect(section.getByText('Payment preference saved')).toBeVisible()
  expect(updates).toEqual([
    { id: 'family', payload: { paymentMethod: 'AUTOMATIC' } },
    { id: 'friends', payload: { paymentMethod: 'MANUAL' } },
  ])
  await expect(section.getByText(/Default for future joins:/)).toContainText('Automatic')
})
