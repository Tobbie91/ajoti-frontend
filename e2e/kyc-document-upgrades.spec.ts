import { expect, test } from '@playwright/test'

const submission = {
  id: 'submission-1', userId: 'member-1', fromLevel: 1, targetLevel: 2, version: 1,
  status: 'VERIFYING', monoUrl: 'https://mono.example.test/verify', createdAt: '2026-12-10T10:00:00Z',
  governmentIdType: 'PVC_CARD', files: [{ id: 'front', field: 'governmentIdFront', contentType: 'application/pdf', size: 12 }],
}

test('customer uploads both sides of a voter ID and keeps their existing tier until approval', async ({ page }) => {
  test.skip(!process.env.KYC_CUSTOMER_E2E_URL, 'Requires document-enabled customer app')
  let records: typeof submission[] = []
  let tier = 1
  await page.addInitScript(() => localStorage.setItem('user', JSON.stringify({ id: 'member-1', role: 'MEMBER', status: 'ACTIVE' })))
  await page.route(url => url.pathname.startsWith('/api/'), route => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/kyc/status')) return route.fulfill({ json: { kycLevel: tier, status: records[0] && tier === 1 ? 'PENDING' : 'APPROVED', nokSubmitted: true } })
    if (path.endsWith('/kyc/onboarding')) return route.fulfill({ json: { currentTier: tier, status: records[0] && tier === 1 ? 'PENDING' : 'APPROVED', missingIdentitiesForUpgrade: [], activeIdentityCheck: null } })
    if (path.endsWith('/documents') && route.request().method() === 'POST') {
      expect(route.request().headers()['content-type']).toMatch(/^multipart\/form-data; boundary=/)
      const body = route.request().postData()
      for (const field of ['governmentIdFront', 'governmentIdBack', 'targetLevel', 'consentConfirmed']) expect(body).toContain(`name="${field}"`)
      expect(body).toContain('PVC_CARD')
      records = [submission]
      return route.fulfill({ json: submission })
    }
    if (path.endsWith('/documents')) return route.fulfill({ json: { page: 1, limit: 20, data: records } })
    if (path.endsWith('/documents/submission-1')) return route.fulfill({ json: records[0] })
    return route.fulfill({ json: { data: { id: 'member-1', role: 'MEMBER', status: 'ACTIVE' } } })
  })
  await page.route('https://mono.example.test/verify', route => route.fulfill({ body: 'Hosted Mono verification' }))
  const url = `${process.env.KYC_CUSTOMER_E2E_URL}/kyc`
  await page.goto(url)
  await page.getByLabel('Government ID type').selectOption('PVC_CARD')
  const file = { name: 'document.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 test') }
  await page.getByLabel('Government ID front').setInputFiles(file)
  await page.getByLabel('Government ID back').setInputFiles(file)
  await page.getByRole('checkbox', { name: /consent to Ajoti/ }).check()
  await page.getByRole('button', { name: 'Upload and continue to Mono' }).click()
  await expect(page).toHaveURL('https://mono.example.test/verify')

  records = [{ ...submission, status: 'REVIEW_REQUIRED' }]
  await page.goto(url)
  await expect(page.getByText('Awaiting staff approval', { exact: true })).toBeVisible()
  await expect(page.getByText('Current tier 1')).toBeVisible()
  tier = 2
  records = [{ ...submission, status: 'APPROVED' }]
  await page.getByRole('button', { name: 'Refresh status' }).click()
  await expect(page.getByText('Current tier 2')).toBeVisible()
  await expect(page.getByText('Apply for Tier 3')).toBeVisible()
})

test('staff loads evidence and reloads the submission version after a review conflict', async ({ page }) => {
  test.skip(!process.env.KYC_STAFF_E2E_URL, 'Requires document-enabled staff app')
  let current = { ...submission, status: 'REVIEW_REQUIRED', providerOutcome: 'successful', providerVerifiedAt: '2026-12-10T10:05:00Z' }
  const staff = { id: 'staff-1', role: 'STAFF', staffRole: 'SUPERADMIN' }
  await page.addInitScript(value => localStorage.setItem('superadmin_user', JSON.stringify(value)), staff)
  let verified = false
  const versions: number[] = []
  await page.route(url => url.pathname.startsWith('/api/'), route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path.endsWith('/kyc/member-1')) return route.fulfill({ json: { user: { firstName: 'Ada', lastName: 'Okeke' } } })
    if (path.startsWith('/api/superadmin/kyc/documents')) expect(request.headers()['x-auth-scope']).toBe('staff')
    if (path.endsWith('/documents')) return route.fulfill({ json: { page: 1, limit: 20, data: current.status === 'APPROVED' ? [] : [current] } })
    if (path.endsWith('/files/front')) return route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64') })
    if (path.endsWith('/verification')) return route.fulfill({ json: { status: 'successful', data: {
      personal_info: { first_name: 'Example', last_name: 'Customer', date_of_birth: '1990-01-05' },
      identities: [{ id: 'nin', number: '00000001234' }], is_blacklisted: false,
    } } })
    if (path.endsWith('/review')) {
      const body = request.postDataJSON()
      versions.push(body.expectedVersion)
      expect(body.decision).toBe('APPROVE')
      expect(body.reason).toBe('Reviewed uploaded documents and Mono evidence.')
      if (body.expectedVersion === 1) {
        current = { ...current, version: 2 }
        return route.fulfill({ status: 409, json: { message: 'Submission changed' } })
      }
      current = { ...current, status: 'APPROVED', version: 3 }
      return route.fulfill({ json: current })
    }
    if (path.endsWith('/documents/submission-1')) return route.fulfill({ json: verified ? current : submission })
    return route.fulfill({ json: { data: staff } })
  })
  await page.goto(`${process.env.KYC_STAFF_E2E_URL}/kyc-approvals/documents`)
  await expect(page.getByText('Ada Okeke')).toBeVisible()
  await page.getByRole('button', { name: 'Open submission' }).click()
  await expect(page.getByText('Ada Okeke')).toHaveCount(2)
  await expect(page.getByText(/member-1/)).toHaveCount(0)
  await expect(page.getByText(/Approval requires successful Mono/)).toBeVisible()
  await page.getByRole('button', { name: 'View Government ID front' }).click()
  await expect(page.getByRole('img', { name: 'Government ID front' })).toHaveJSProperty('naturalWidth', 1)
  verified = true
  await page.getByRole('button', { name: 'Refresh inbox' }).click()
  await expect(page.getByText(/Approval requires successful Mono/)).toHaveCount(0)
  await page.getByRole('button', { name: 'Load Mono evidence' }).click()
  await expect(page.getByLabel('Mono evidence')).toContainText('Example Customer')
  await expect(page.getByLabel('Mono evidence')).toContainText('5 January 1990')
  await expect(page.getByLabel('Mono evidence')).toContainText('Ending in 1234')
  await expect(page.getByLabel('Mono evidence')).not.toContainText('00000001234')
  const approve = page.getByRole('button', { name: 'Approve', exact: true })
  const reason = page.getByRole('textbox', { name: 'Review reason' })
  await expect(approve).toBeDisabled()
  await reason.fill('Reviewed uploaded documents and Mono evidence.')
  await approve.click()
  await expect(page.getByRole('alert').filter({ hasText: 'latest version is loaded' })).toBeVisible()
  await expect(reason).toHaveValue('')
  await reason.fill('Reviewed uploaded documents and Mono evidence.')
  await approve.click()
  await expect(page.getByText(/Tier 1 → Tier 2 · Approved/)).toBeVisible()
  expect(versions).toEqual([1, 2])
})

test('staff previews only the selected customer’s active documents in the KYC drawer', async ({ page }) => {
  test.skip(!process.env.KYC_STAFF_E2E_URL, 'Requires document-enabled staff app')
  const staff = { id: 'staff-1', role: 'STAFF', staffRole: 'SUPERADMIN' }
  await page.addInitScript(value => localStorage.setItem('superadmin_user', JSON.stringify(value)), staff)
  await page.route(url => url.pathname.startsWith('/api/'), route => {
    const url = new URL(route.request().url())
    const path = url.pathname
    if (path.endsWith('/kyc/member-1')) return route.fulfill({ json: {
      userId: 'member-1', user: { firstName: 'Example', lastName: 'Customer' }, kycLevel: 1, status: 'PENDING',
    } })
    if (path.endsWith('/documents')) {
      const first = url.searchParams.get('page') === '1'
      return route.fulfill({ json: { limit: 1, data: [first ? { ...submission, id: 'other', userId: 'other' } : submission] } })
    }
    if (path.endsWith('/documents/submission-1')) return route.fulfill({ json: {
      ...submission, version: 7, status: 'REVIEW_REQUIRED', providerOutcome: 'successful', providerVerifiedAt: '2026-12-10T10:05:00Z',
    } })
    if (path.endsWith('/documents/submission-1/review')) {
      expect(route.request().method()).toBe('POST')
      expect(route.request().postDataJSON()).toEqual({ decision: 'APPROVE', expectedVersion: 7, reason: 'Matched ID and verification.' })
      return route.fulfill({ json: { ...submission, status: 'APPROVED', version: 8 } })
    }
    if (path.endsWith('/submission-1/files/front')) return route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64') })
    if (path.includes('/kyc')) return route.fulfill({ json: { data: [], meta: { total: 0 } } })
    return route.fulfill({ json: { data: staff } })
  })
  await page.goto(`${process.env.KYC_STAFF_E2E_URL}/kyc-approvals?userId=member-1`)
  const drawer = page.getByRole('dialog', { name: 'KYC Review' })
  await drawer.getByRole('button', { name: 'View documents' }).click()
  await drawer.getByRole('button', { name: 'View Government ID front' }).click()
  await expect(drawer.getByRole('img', { name: 'Government ID front' })).toHaveJSProperty('naturalWidth', 1)
  const approve = drawer.getByRole('button', { name: 'Approve', exact: true })
  await expect(approve).toBeDisabled()
  await drawer.getByRole('textbox', { name: 'Review reason' }).fill('Matched ID and verification.')
  await approve.click()
  await expect(page.getByText('KYC documents approved successfully.')).toBeVisible()
  await expect(drawer).toBeHidden()
})
