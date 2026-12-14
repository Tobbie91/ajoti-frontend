import { notifications } from '@mantine/notifications'
import { Alert, Box, Button, Group, Loader, Paper, Stack, Text, Textarea, Title } from '@mantine/core'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { governmentIdTypes, kycDocumentsEnabled, kycDocumentFileLabels, kycDocumentStatuses, openKycDownload, proofOfAddressTypes, type KycDocumentPage, type KycDocumentSubmission } from '@ajoti/shared'
import { ApiError, authRequest, BASE_URL } from '@/utils/api/client'

export const documentReviewEnabled = kycDocumentsEnabled(BASE_URL, import.meta.env.VITE_KYC_DOCUMENT_UPGRADES)

const root = '/api/superadmin/kyc/documents'
const errorText = (error: unknown) => error instanceof Error ? error.message : 'The request could not be completed.'

function CustomerName({ userId }: { userId?: string }) {
  const [name, setName] = useState<string>()

  useEffect(() => {
    if (!userId) return
    let active = true
    authRequest<{ user?: { firstName?: string; lastName?: string; email?: string } }>(
      `/api/superadmin/kyc/${encodeURIComponent(userId)}`, { method: 'GET' },
    ).then(({ user }) => {
      if (active) setName([user?.firstName, user?.lastName].filter(Boolean).join(' ').trim() || user?.email || '')
    }).catch(() => { if (active) setName('') })
    return () => { active = false }
  }, [userId])

  return <strong>{userId && name === undefined ? 'Loading name…' : name || 'Customer name unavailable'}</strong>
}

function DocumentPreview({ path, label }: { path: string; label: string }) {
  const [preview, setPreview] = useState<{ url: string; pdf: boolean } | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    let url: string | undefined
    async function load() {
      const response = await fetch(BASE_URL + path, {
        credentials: 'include', headers: { 'X-Auth-Scope': 'staff' },
        cache: 'no-store', signal: controller.signal,
      })
      if (!response.ok) throw new Error('Cannot open this document. Check your staff session and try again.')
      const file = await response.blob()
      if (controller.signal.aborted) return
      if (!['image/jpeg', 'image/png', 'application/pdf'].includes(file.type)) {
        throw new Error('Preview unavailable for this file type. Use Download instead.')
      }
      url = URL.createObjectURL(file)
      setPreview({ url, pdf: file.type === 'application/pdf' })
    }
    void load().catch(err => { if (!controller.signal.aborted) setError(errorText(err)) })
    return () => {
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [path])

  if (error) return <Alert color="red">{error}</Alert>
  if (!preview) return <Loader aria-label="Loading document" />
  return preview.pdf
    ? <iframe title={label} src={preview.url} width="100%" height="560" />
    : <img alt={label} src={preview.url} style={{ maxWidth: '100%', maxHeight: '70vh', objectFit: 'contain' }} />
}

function DocumentFiles({ item }: { item: KycDocumentSubmission }) {
  const path = `${root}/${encodeURIComponent(item.id)}`
  const [viewing, setViewing] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function download(id: string) {
    setBusy(true)
    setError('')
    try {
      const { url } = await authRequest<{ url: string }>(`${path}/files/${encodeURIComponent(id)}/link`, { method: 'GET' })
      openKycDownload(url)
    } catch (err) { setError(errorText(err)) } finally { setBusy(false) }
  }

  return (
    <>
      {error && <Alert color="red">{error}</Alert>}
      <Group gap="xs">
        {item.files.map(file => (
          <Group key={file.id} gap="xs">
            <Button size="xs" variant="outline" onClick={() => setViewing(viewing === file.id ? null : file.id)}>
              {viewing === file.id ? 'Close' : 'View'} {kycDocumentFileLabels[file.field] ?? 'document'}
            </Button>
            <Button variant="light" size="xs" disabled={busy} onClick={() => void download(file.id)}>Download {kycDocumentFileLabels[file.field] ?? 'document'}</Button>
          </Group>
        ))}
      </Group>
      {item.files.filter(file => file.id === viewing).map(file => (
        <DocumentPreview key={file.id} path={`${path}/files/${encodeURIComponent(file.id)}`} label={kycDocumentFileLabels[file.field] ?? 'Document'} />
      ))}
    </>
  )
}

export function CustomerDocuments({ userId, onReviewed, missingDetails, children }: {
  userId: string
  onReviewed: () => void
  missingDetails: string[]
  children: React.ReactNode
}) {
  const [item, setItem] = useState<KycDocumentSubmission | null>()
  const [error, setError] = useState('')

  useEffect(() => {
    if (!userId) return
    const controller = new AbortController()
    const { signal } = controller
    async function load() {
      setError('')
      setItem(undefined)
      // The staff inbox exposes only active submissions and has no customer filter.
      for (let page = 1; !signal.aborted; page++) {
        const result = await authRequest<KycDocumentPage>(`${root}?page=${page}`, { method: 'GET', signal })
        if (signal.aborted) return
        const match = result.data.find(row => row.userId === userId)
        if (match || !result.limit || result.data.length < result.limit) {
          setItem(match ?? null)
          return
        }
      }
    }
    void load().catch(err => { if (!signal.aborted) setError(errorText(err)) })
    return () => controller.abort()
  }, [userId])

  if (error) return <Alert color="red">{error}</Alert>
  if (item === undefined) return <Loader size="sm" aria-label="Finding customer documents" />
  if (!item) return (
    <>
      <Text size="sm" c="dimmed">No documents are available for this customer in the active review queue.</Text>
      {children}
    </>
  )
  return <DocumentReview id={item.id} userId={userId} missingDetails={missingDetails} onReviewed={onReviewed} />
}

function MonoEvidence({ evidence }: { evidence: unknown }) {
  function record(value: unknown): Record<string, unknown> {
    return value && typeof value === 'object' ? value as Record<string, unknown> : {}
  }
  function text(value: unknown) {
    return typeof value === 'string' ? value.trim() : ''
  }
  function joined(values: unknown) {
    return Array.isArray(values) ? values.map(text).filter(Boolean).join(', ') : ''
  }

  const data = record(record(evidence).data ?? evidence)
  const person = record(data.personal_info)
  const name = [person.first_name, person.middle_name, person.last_name].map(text).filter(Boolean).join(' ')
  const dob = new Date(text(person.date_of_birth))
  const fields = [
    ['Name on Mono record', name || text(data.name)],
    ['Date of birth', Number.isNaN(dob.getTime()) ? '' : dob.toLocaleDateString('en-GB', { dateStyle: 'long', timeZone: 'UTC' })],
    ['Email', joined(person.email_addresses)],
    ['Phone', joined(person.phone_numbers)],
    ['Gender', text(person.gender)],
    ['Nationality', text(person.nationality)],
    ['Residence', joined([person.address_line_1, person.address_line_2, person.lga_of_residence, person.state_of_residence])],
    ['Place of origin', joined([person.lga_of_origin, person.state_of_origin])],
    ['Mono record status', text(data.status).replaceAll('_', ' ')],
    ['On Mono’s blacklist', typeof data.is_blacklisted === 'boolean' ? (data.is_blacklisted ? 'Yes' : 'No') : ''],
  ]
  if (Array.isArray(data.identities)) {
    for (const entry of data.identities) {
      const identity = record(entry)
      const type = text(identity.id).toUpperCase()
      const digits = text(identity.number).replace(/\D/g, '')
      if (['BVN', 'NIN'].includes(type) && digits.length > 4) fields.push([type, 'Ending in ' + digits.slice(-4)])
    }
  }

  return (
    <Paper component="section" aria-label="Mono evidence" withBorder p="sm" radius="md">
      <Text fw={600}>Mono identity details</Text>
      {fields.some(([, value]) => value) ? fields.map(([label, value], index) => value && (
        <Box key={index} mt="xs" style={{ overflowWrap: 'anywhere' }}>
          <Text size="xs" c="dimmed">{label}</Text>
          <Text size="sm">{value}</Text>
        </Box>
      )) : <Text size="sm">Mono returned no readable identity details.</Text>}
    </Paper>
  )
}

function DocumentReview({ id, userId, missingDetails, onReviewed }: {
  id: string
  userId?: string
  missingDetails?: string[]
  onReviewed: () => void
}) {
  const [showFiles, setShowFiles] = useState(!userId)
  const path = `${root}/${encodeURIComponent(id)}`
  const [item, setItem] = useState<KycDocumentSubmission | null>(null)
  const [evidence, setEvidence] = useState<unknown>(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)

  const reload = useCallback(async () => {
    setItem(null)
    setEvidence(null)
    const latest = await authRequest<KycDocumentSubmission>(path, { method: 'GET' })
    if (userId && latest.userId !== userId) throw new Error('This submission does not belong to the selected customer.')
    setItem(latest)
    return latest
  }, [path, userId])

  useEffect(() => { void reload().catch(err => setError(errorText(err))) }, [reload])

  async function run(action: () => Promise<unknown>) {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setError('')
    try { await action() } catch (err) { setError(errorText(err)) } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const verified = item?.status === 'REVIEW_REQUIRED' && item.providerOutcome === 'successful' && Boolean(item.providerVerifiedAt)
  const canApprove = verified && !missingDetails?.length
  const canReview = item && !['APPROVED', 'REJECTED'].includes(item.status)
  const normalizedReason = reason.trim()
  const invalidReason = normalizedReason.length < 10 || normalizedReason.length > 2_000

  function review(decision: 'APPROVE' | 'REJECT') {
    if (!item || !canReview || invalidReason || (decision === 'APPROVE' && !canApprove)) return
    void run(async () => {
      try {
        const updated = await authRequest<KycDocumentSubmission>(`${path}/review`, {
          method: 'POST',
          body: JSON.stringify({ decision, expectedVersion: item.version, reason: normalizedReason }),
        })
        setItem(updated)
        setEvidence(null)
        setReason('')
        notifications.show({ color: 'green', message: decision === 'APPROVE' ? 'KYC documents approved successfully.' : 'KYC documents rejected.' })
        onReviewed()
      } catch (err) {
        if (!(err instanceof ApiError) || err.code !== 409) throw err
        const previousVersion = item.version
        setReason('')
        const latest = await reload()
        if (latest.version === previousVersion) throw err
        setError('The submission changed. The latest version is loaded. Review it before submitting a new decision.')
      }
    })
  }

  return (
    <Paper withBorder p="md" radius="md">
      <Stack gap="sm">
        <Group justify="space-between">
          <Title order={3}>Submission details</Title>
          <Button size="xs" variant="light" disabled={busy} onClick={() => void run(reload)}>Reload details</Button>
        </Group>
        {error && <Alert color="red" role="alert">{error}</Alert>}
        {!item ? (!error && <Loader aria-label="Loading submission" />) : (
          <>
            <Text fw={600}>Tier {item.fromLevel} → Tier {item.targetLevel} · {kycDocumentStatuses[item.status]}</Text>
            <Text size="sm"><CustomerName key={item.userId} userId={item.userId} /> · Version {item.version}</Text>
            {item.governmentIdType && <Text size="sm">{governmentIdTypes[item.governmentIdType as keyof typeof governmentIdTypes] ?? item.governmentIdType}</Text>}
            {item.proofOfAddressType && <Text size="sm">{proofOfAddressTypes[item.proofOfAddressType as keyof typeof proofOfAddressTypes] ?? item.proofOfAddressType}</Text>}
            {item.address && <Text size="sm">{[item.address.address, item.address.city, item.address.state, item.address.country].filter(Boolean).join(', ')}</Text>}
            {item.governmentIdType === 'PVC_CARD' && <Alert>Mono verifies the customer’s identity. Compare its evidence with the Voter’s ID and review the document separately.</Alert>}
            {userId && <Button variant="light" onClick={() => setShowFiles(!showFiles)}>
              {showFiles ? 'Hide documents' : 'View documents'}
            </Button>}
            {showFiles && <DocumentFiles key={item.version} item={item} />}
            <Group align="center">
              <Text size="sm">Mono verification {item.providerOutcome?.replaceAll('_', ' ') ?? 'pending'}</Text>
              <Button variant="light" size="xs" disabled={busy} onClick={() => void run(async () => {
                setEvidence(null)
                setEvidence(await authRequest<unknown>(`${path}/verification`, { method: 'GET' }))
              })}>Load Mono evidence</Button>
            </Group>
            {evidence != null && <MonoEvidence evidence={evidence} />}
            {item.reviewReason && <Text size="sm">Review reason · {item.reviewReason}</Text>}
            {canReview && (
              <>
                {!verified && <Alert color="yellow">
                  {item.status === 'VERIFICATION_FAILED'
                    ? 'Approval is blocked because Mono verification failed.'
                    : item.providerOutcome === 'successful' && !item.providerVerifiedAt
                      ? 'Mono has not supplied a verification time. Reload details before approving.'
                      : item.providerOutcome === 'successful'
                        ? 'The submission is not ready for staff review. Reload details to check its status.'
                        : 'Approval requires successful Mono verification. Reload details after verification completes.'}
                </Alert>}
                {!!missingDetails?.length && <Alert color="yellow">Approval requires the customer to complete {missingDetails.join(', ')}.</Alert>}
                <Textarea label="Review reason" description="Required for approval or rejection. Use 10 to 2,000 characters."
                  error={invalidReason && (normalizedReason.length ? `Enter ${10 - normalizedReason.length} more characters to enable a decision.` : 'Enter a review reason to enable a decision.')} value={reason} maxLength={2000}
                  onChange={event => setReason(event.currentTarget.value)} disabled={busy} autosize minRows={3} />
                <Group>
                  <Button disabled={busy || invalidReason || !canApprove} onClick={() => review('APPROVE')}>Approve</Button>
                  <Button color="red" variant="light" disabled={busy || invalidReason} onClick={() => review('REJECT')}>Reject</Button>
                </Group>
              </>
            )}
          </>
        )}
      </Stack>
    </Paper>
  )
}

export function KycDocumentReviews() {
  const [page, setPage] = useState(1)
  const [result, setResult] = useState<KycDocumentPage | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    let active = true
    setResult(null)
    setError('')
    authRequest<KycDocumentPage>(`${root}?page=${page}`, { method: 'GET' })
      .then(data => { if (active) setResult(data) })
      .catch(err => { if (active) setError(errorText(err)) })
    return () => { active = false }
  }, [page, revision])

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>KYC document review</Title>
        <Button component={Link} to="/kyc-approvals" variant="light">Back to KYC Approvals</Button>
      </Group>
      <Group>
        <Button variant="light" onClick={() => { setRefresh(value => value + 1); setRevision(value => value + 1) }}>Refresh inbox</Button>
        <Button variant="default" disabled={page === 1} onClick={() => setPage(value => value - 1)}>Previous</Button>
        <Text size="sm">Page {page}</Text>
        <Button variant="default" disabled={!result || result.data.length < result.limit} onClick={() => setPage(value => value + 1)}>Next</Button>
      </Group>
      {error && <Alert color="red" role="alert">{error}</Alert>}
      {!result && !error && <Loader aria-label="Loading document submissions" />}
      {result?.data.length === 0 && <Text c="dimmed">No submissions on this page.</Text>}
      {result?.data.map(item => (
        <Paper key={item.id} withBorder p="sm" radius="md">
          <Group justify="space-between">
            <div>
              <Text fw={600}>Tier {item.fromLevel} → Tier {item.targetLevel} · {kycDocumentStatuses[item.status]}</Text>
              <Text size="sm"><CustomerName key={item.userId} userId={item.userId} /> · {new Date(item.createdAt).toLocaleString()}</Text>
            </div>
            <Button variant={selected === item.id ? 'filled' : 'light'} onClick={() => setSelected(item.id)}>Open submission</Button>
          </Group>
        </Paper>
      ))}
      {selected && <DocumentReview key={`${selected}-${refresh}`} id={selected} onReviewed={() => setRevision(value => value + 1)} />}
    </Stack>
  )
}
