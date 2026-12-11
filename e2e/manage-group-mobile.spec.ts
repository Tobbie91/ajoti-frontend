import { expect, test } from '@playwright/test'
import { circle, mockRoscaReads } from './rosca-read-fixtures'

test('organisers can open every manage section and read member cards without horizontal scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 })
  await mockRoscaReads(page, { duration: 10 })
  const organiser = { id: 'owner', role: 'CIRCLE_ADMIN', status: 'ACTIVE' }
  await page.addInitScript(user => localStorage.setItem('user', JSON.stringify(user)), organiser)
  await page.route('**/api/users/me', route => route.fulfill({ json: { data: organiser } }))
  const draft = {
    ...circle,
    status: 'DRAFT',
    isRequestingUserAdmin: true,
    members: [{ ...circle.members[0], membershipId: 'slot-2', slotNumber: 2, name: 'Adebimpe Oluwafunmilayo Akinrimisi' }],
  }
  for (const endpoint of ['**/api/rosca/family', '**/api/admin/rosca/family']) {
    await page.route(endpoint, route => route.fulfill({ json: { data: draft } }))
  }

  await page.route('**/api/admin/rosca/family/contributions?round=1', route => route.fulfill({
    json: { data: {
      cycleNumber: 1,
      totalCollected: '5500000',
      contributions: [
        { contributionId: 'partial', userId: 'member', memberName: 'First slot', amount: '500000', isLate: true },
        { contributionId: 'full', userId: 'member', memberName: 'Second slot', amount: '5000000', isLate: false },
      ],
    } },
  }))

  await page.goto('/rosca/family?view=manage')
  const tabs = page.getByRole('tablist', { name: 'Manage group sections' })
  const members = tabs.getByRole('tab', { name: 'Member Management' })
  await expect(members).toHaveAttribute('aria-selected', 'true')
  const member = page.getByRole('row').filter({ hasText: 'Adebimpe Oluwafunmilayo Akinrimisi' })
  await expect(member).toContainText('Slot 2')
  await expect(member.getByText('Payout position', { exact: true })).toBeVisible()
  await expect(member.getByRole('button', { name: /assign position/i })).toBeVisible()

  for (const name of ['Member Management', 'Payment Oversight', 'Notifications & Reviews', 'Payouts', 'Contributions']) {
    const tab = tabs.getByRole('tab', { name, exact: true })
    const bounds = await tab.boundingBox()
    expect(bounds).toBeTruthy()
    expect(bounds!.x).toBeGreaterThanOrEqual(0)
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(320)
    await tab.click()
    await expect(tab).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('tabpanel')).toBeVisible()
    if (name === 'Payment Oversight') {
      const partial = page.getByRole('row').filter({ hasText: 'First slot' })
      await expect(partial.getByText('Partially paid', { exact: true })).toBeVisible()
      await expect(partial.getByText('Late', { exact: true })).toBeVisible()
      const full = page.getByRole('row').filter({ hasText: 'Second slot' })
      await expect(full.getByText('Paid', { exact: true })).toBeVisible()
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
    expect(await page.getByRole('tabpanel').locator('.manage-group-table').evaluateAll(tables =>
      tables.every(table => table.scrollWidth <= table.clientWidth + 1),
    )).toBe(true)
  }
})
