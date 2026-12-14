import { Alert, Box, Button, Group, Loader, Paper, Stack, Text, Textarea, Title } from '@mantine/core'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { governmentIdTypes, kycDocumentsEnabled, kycDocumentFileLabels, kycDocumentStatuses, openKycDownload, proofOfAddressTypes, type KycDocumentPage, type KycDocumentSubmission } from '@ajoti/shared'
import { ApiError, authRequest, BASE_URL } from '@/utils/api/client'

export const documentReviewEnabled = kycDocumentsEnabled(BASE_URL, import.meta.env.VITE_KYC_DOCUMENT_UPGRADES)

const root = '/api/superadmin/kyc/documents'
const errorText = (error: unknown) => error instanceof Error ? error.message : 'The request could not be completed.'

function DocumentReview({ id, onReviewed }: { id: string; onReviewed: () => void }) {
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
    setItem(await authRequest<KycDocumentSubmission>(path, { method: 'GET' }))
  }, [path])

  useEffect(() => { void reload().catch(err => setError(errorText(err))) }, [reload])

  async function run(action: () => Promise<void>) {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setError('')
    try { await action() } catch (err) { setError(errorText(err)) } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const canApprove = item?.status === 'REVIEW_REQUIRED' && item.providerOutcome === 'successful' && Boolean(item.providerVerifiedAt)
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
        onReviewed()
      } catch (err) {
        if (!(err instanceof ApiError) || err.code !== 409) throw err
        setReason('')
        await reload()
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
            <Text size="sm">Customer {item.userId} · Version {item.version}</Text>
            {item.governmentIdType && <Text size="sm">{governmentIdTypes[item.governmentIdType as keyof typeof governmentIdTypes] ?? item.governmentIdType}</Text>}
            {item.proofOfAddressType && <Text size="sm">{proofOfAddressTypes[item.proofOfAddressType as keyof typeof proofOfAddressTypes] ?? item.proofOfAddressType}</Text>}
            {item.address && <Text size="sm">{[item.address.address, item.address.city, item.address.state, item.address.country].filter(Boolean).join(', ')}</Text>}
            {item.governmentIdType === 'PVC_CARD' && <Alert>Mono verifies the customer’s identity. Compare its evidence with the Voter’s ID and review the document separately.</Alert>}
            <Group gap="xs">
              {item.files.map(file => (
                <Button key={file.id} variant="light" size="xs" disabled={busy} onClick={() => void run(async () => {
                  const { url } = await authRequest<{ url: string }>(`${path}/files/${encodeURIComponent(file.id)}/link`, { method: 'GET' })
                  openKycDownload(url)
                })}>Download {kycDocumentFileLabels[file.field] ?? 'document'}</Button>
              ))}
            </Group>
            <Group align="center">
              <Text size="sm">Mono verification {item.providerOutcome ?? 'pending'}</Text>
              <Button variant="light" size="xs" disabled={busy} onClick={() => void run(async () => {
                setEvidence(null)
                setEvidence(await authRequest<unknown>(`${path}/verification`, { method: 'GET' }))
              })}>Load Mono evidence</Button>
            </Group>
            {evidence != null && (
              <Box component="pre" aria-label="Mono evidence" p="sm" bg="gray.0"
                style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 400, overflow: 'auto' }}>
                {JSON.stringify(evidence, null, 2)}
              </Box>
            )}
            {item.reviewReason && <Text size="sm">Review reason · {item.reviewReason}</Text>}
            {canReview && (
              <>
                <Textarea label="Review reason" description="10–2,000 characters" value={reason} maxLength={2000}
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
        <Button variant="light" onClick={() => setRevision(value => value + 1)}>Refresh inbox</Button>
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
              <Text size="sm">Customer {item.userId} · {new Date(item.createdAt).toLocaleString()}</Text>
            </div>
            <Button variant={selected === item.id ? 'filled' : 'light'} onClick={() => setSelected(item.id)}>Open submission</Button>
          </Group>
        </Paper>
      ))}
      {selected && <DocumentReview key={selected} id={selected} onReviewed={() => setRevision(value => value + 1)} />}
    </Stack>
  )
}
