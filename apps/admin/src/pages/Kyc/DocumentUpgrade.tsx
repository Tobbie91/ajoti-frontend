import { Alert, Button, Checkbox, Group, Paper, Stack, Text, TextInput, Title } from '@mantine/core'
import { Link } from 'react-router-dom'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { governmentIdTypes, kycDocumentFileLabels, kycDocumentStatuses, proofOfAddressTypes, type KycDocumentPage, type KycDocumentSubmission } from '@ajoti/shared'
import { getKycStatus, submitNok, type KycStatus } from '@/utils/api'
import {
  beginIdentity, cancelIdentity, downloadDocument, getIdentity, getOnboarding, getSubmission, getSubmissionPage,
  openMono, saveResidentialProfile, uploadDocuments, type OnboardingRequirements,
} from './document-api'

const addressFields = [
  ['address', 'Street address', 5, 255], ['city', 'City', 2, 100],
  ['state', 'State', 2, 100], ['country', 'Country', 2, 100],
] as const
const acceptedTypes = ['image/jpeg', 'image/png', 'application/pdf']
const inputClass = 'block w-full rounded-md border border-gray-300 p-2 text-sm'
const isOpen = (item: KycDocumentSubmission) => ['VERIFYING', 'REVIEW_REQUIRED', 'VERIFICATION_FAILED'].includes(item.status)

function AddressFields({ profile }: { profile: KycStatus }) {
  return addressFields.map(([key, label, minLength, maxLength]) => (
    <TextInput key={key} name={key} label={label} required minLength={minLength} maxLength={maxLength}
      defaultValue={profile[key] ?? (key === 'country' ? 'Nigeria' : '')} />
  ))
}

function DocumentForm({ target, profile, busy, onSubmit }: {
  target: 2 | 3
  profile: KycStatus
  busy: boolean
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
}) {
  const [governmentId, setGovernmentId] = useState('PASSPORT')
  const needsBack = governmentId === 'DRIVERS_LICENSE' || governmentId === 'PVC_CARD'
  const fields = target === 3 ? ['proofOfAddress'] : needsBack ? ['governmentIdFront', 'governmentIdBack'] : ['governmentIdFront']
  return (
    <form onSubmit={onSubmit}>
      <Stack gap="sm">
        <Title order={3}>Apply for Tier {target}</Title>
        <Text size="sm" c="dimmed">Upload your documents to Ajoti, then complete Mono verification. Mono may ask for its own evidence. Your tier changes after staff approval.</Text>
        <input type="hidden" name="targetLevel" value={target} />
        {target === 2 ? (
          <label>Government ID type
            <select className={inputClass} name="governmentIdType" value={governmentId} onChange={event => setGovernmentId(event.target.value)}>
              {Object.entries(governmentIdTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
        ) : (
          <>
            <label>Proof of address type
              <select className={inputClass} name="proofOfAddressType">
                {Object.entries(proofOfAddressTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <AddressFields profile={profile} />
          </>
        )}
        {governmentId === 'PVC_CARD' && target === 2 && (
          <Text size="sm">Mono verifies your identity. Ajoti staff separately review the uploaded Voter’s ID.</Text>
        )}
        <Text size="sm" c="dimmed">JPEG, PNG or PDF. Up to 5 MiB per file.</Text>
        {fields.map(field => (
          <label key={field}>{kycDocumentFileLabels[field]}
            <input className={inputClass} type="file" name={field} accept={acceptedTypes.join(',')} required />
          </label>
        ))}
        <Checkbox name="consentConfirmed" value="true" required label="I consent to Ajoti reviewing my documents and to Mono verification." />
        <Button type="submit" loading={busy}>Upload and continue to Mono</Button>
      </Stack>
    </form>
  )
}

function SubmissionStatus({ item, busy, run }: {
  item: KycDocumentSubmission
  busy: boolean
  run: (action: () => Promise<void>) => Promise<void>
}) {
  return (
    <Stack gap="xs">
      <Text fw={600}>{kycDocumentStatuses[item.status]}</Text>
      {item.governmentIdType === 'PVC_CARD' && (
        <Text size="sm">Mono identity verification and Ajoti staff review of your Voter’s ID are separate checks.</Text>
      )}
      {item.status === 'VERIFYING' && item.monoUrl && (
        <Button disabled={busy} onClick={() => void run(async () => openMono(item.monoUrl!))}>Continue with Mono</Button>
      )}
      {item.status === 'VERIFYING' && !item.monoUrl && <Text size="sm">The Mono link is not ready yet. Refresh status to check again.</Text>}
      {item.status === 'VERIFICATION_FAILED' && <Text size="sm">Staff cannot approve this submission. Contact support for help with your next attempt.</Text>}
      {item.rejectionReason && <Alert color="red" title="Rejection reason">{item.rejectionReason}</Alert>}
      <Group gap="xs">
        {item.files.map(file => (
          <Button key={file.id} size="xs" variant="light" disabled={busy}
            onClick={() => void run(() => downloadDocument(item.id, file.id))}>
            Download {kycDocumentFileLabels[file.field] ?? 'document'}
          </Button>
        ))}
      </Group>
    </Stack>
  )
}

export function DocumentUpgrade({ initialProfile }: { initialProfile: KycStatus }) {
  const [profile, setProfile] = useState(initialProfile)
  const [requirements, setRequirements] = useState<OnboardingRequirements | null>(null)
  const [latest, setLatest] = useState<KycDocumentSubmission | null>(null)
  const [history, setHistory] = useState<KycDocumentPage | null>(null)
  const [selected, setSelected] = useState<KycDocumentSubmission | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const refreshingRef = useRef(false)
  const actionRef = useRef(false)

  const refresh = useCallback(async () => {
    if (refreshingRef.current) return
    refreshingRef.current = true
    setRefreshing(true)
    try {
      const [current, onboarding, firstPage] = await Promise.all([getKycStatus(), getOnboarding(), getSubmissionPage(1)])
      const first = firstPage.data[0]
      const [detail, identity] = await Promise.all([
        first ? getSubmission(first.id) : null,
        onboarding.activeIdentityCheck ? getIdentity(onboarding.activeIdentityCheck.id) : null,
      ])
      setProfile(current)
      setRequirements({ ...onboarding, activeIdentityCheck: identity })
      setLatest(detail)
      setSelected(item => item?.id === detail?.id ? detail : item)
      setHistory(previous => previous && previous.page > 1 ? previous : firstPage)
    } finally {
      setRefreshing(false)
      refreshingRef.current = false
    }
  }, [])

  const reportError = (err: unknown) => setError(err instanceof Error ? err.message : 'The request could not be completed.')
  useEffect(() => {
    const refreshVisible = () => {
      if (!document.hidden && !actionRef.current) void refresh().catch(reportError)
    }
    refreshVisible()
    const timer = window.setInterval(refreshVisible, 15_000)
    window.addEventListener('focus', refreshVisible)
    document.addEventListener('visibilitychange', refreshVisible)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', refreshVisible)
      document.removeEventListener('visibilitychange', refreshVisible)
    }
  }, [refresh])

  async function run(action: () => Promise<void>) {
    if (actionRef.current || refreshingRef.current) return
    actionRef.current = true
    setBusy(true)
    setError('')
    try { await action() } catch (err) { reportError(err) } finally {
      actionRef.current = false
      setBusy(false)
    }
  }

  function handleUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const body = new FormData(event.currentTarget)
    void run(async () => {
      const files = [...body.values()].filter((value): value is File => value instanceof File)
      if (!files.length || files.length > 2 || files.some(file => !file.size || file.size > 5 * 1024 * 1024 || !acceptedTypes.includes(file.type))) {
        throw new Error('Choose up to two JPEG, PNG or PDF files, each no larger than 5 MiB.')
      }
      const item = await uploadDocuments(body)
      setLatest(item)
      if (item.monoUrl) openMono(item.monoUrl)
      else await refresh()
    })
  }

  function submitIdentity(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    void run(async () => {
      const nin = String(fields.get('nin') ?? '').trim()
      const bvn = String(fields.get('bvn') ?? '').trim()
      if (!nin && !bvn) throw new Error('Enter at least one identity number.')
      const check = await beginIdentity({ ...(nin && { nin }), ...(bvn && { bvn }), consentConfirmed: true })
      if (check.monoUrl && check.status === 'VERIFYING') openMono(check.monoUrl)
      else await refresh()
    })
  }

  const identity = requirements?.activeIdentityCheck
  const missing = requirements?.missingIdentitiesForUpgrade ?? []
  const target = profile.kycLevel === 1 ? 2 : 3
  const isTierOneOnboarding = profile.kycLevel === 0
  const needsNextOfKin = isTierOneOnboarding ? profile.step === 'NOK_REQUIRED' : !profile.nokSubmitted
  const needsAddress = requirements?.profileCompletionRequired || requirements?.missingProfileForUpgrade
  const pending = latest?.targetLevel === target && isOpen(latest)
  const blocked = busy || refreshing

  return (
    <Stack maw={600} mx="auto" p="md">
      <Group justify="space-between">
        <Title order={2}>Identity verification</Title>
        <Button component={Link} to="/my-profile" variant="subtle">Back to profile</Button>
      </Group>
      <Group justify="space-between">
        <Text fw={600}>{isTierOneOnboarding ? 'Tier 1 verification' : `Current tier ${profile.kycLevel}`}</Text>
        <Button variant="light" loading={refreshing} disabled={busy} onClick={() => void run(refresh)}>Refresh status</Button>
      </Group>
      {error && <Alert color="red" role="alert">{error}</Alert>}
      {!requirements ? <Text>{refreshing ? 'Loading verification requirements…' : 'Refresh to load your verification requirements.'}</Text> : (
        <Paper withBorder p="md" radius="md">
          {profile.kycLevel >= 3 ? <Text>You’ve completed Tier 3 verification.</Text> :
            pending && latest ? <SubmissionStatus item={latest} busy={blocked} run={run} /> :
            requirements.status === 'PENDING' && !identity && !isTierOneOnboarding ? (
              <Stack>
                <Text>An existing KYC verification or review is in progress. Refresh to check for updates.</Text>
                {profile.monoUrl && <Button disabled={blocked} onClick={() => void run(async () => openMono(profile.monoUrl!))}>Continue with Mono</Button>}
              </Stack>
            ) : identity ? (
              <Stack>
                <Title order={3}>Mono identity verification</Title>
                <Text>{identity.status === 'VERIFYING' ? 'Complete verification with Mono.' : identity.status === 'FAILED' ? 'Mono verification failed. Cancel this attempt to start again.' : 'Your identity check is being reviewed.'}</Text>
                {identity.status === 'VERIFYING' && identity.monoUrl &&
                  <Button disabled={blocked} onClick={() => void run(async () => openMono(identity.monoUrl!))}>Continue with Mono</Button>}
                <Button variant="light" disabled={blocked} onClick={() => void run(async () => { await cancelIdentity(identity.id); await refresh() })}>Cancel identity check</Button>
              </Stack>
            ) : needsAddress ? (
              <form onSubmit={event => {
                event.preventDefault()
                const fields = new FormData(event.currentTarget)
                void run(async () => {
                  await saveResidentialProfile(Object.fromEntries(addressFields.map(([key]) => [key, String(fields.get(key)).trim()])))
                  await refresh()
                })
              }}>
                <Stack gap="sm">
                  <Title order={3}>Complete your residential profile</Title>
                  <AddressFields profile={profile} />
                  <Button type="submit" loading={busy} disabled={refreshing}>Save address</Button>
                </Stack>
              </form>
            ) : missing.length > 0 && !(isTierOneOnboarding && needsNextOfKin) ? (
              <form onSubmit={submitIdentity}>
                <Stack gap="sm">
                  <Title order={3}>Verify missing identity details</Title>
                  <Text size="sm">{isTierOneOnboarding ? 'Enter your BVN or NIN to verify your identity.' : 'Both BVN and NIN are needed for the upgrade. Ajoti reuses identity details you’ve already verified.'}</Text>
                  {missing.map(type => <TextInput key={type} name={type} label={type.toUpperCase()} required={missing.length === 1} inputMode="numeric" pattern="[0-9]{11}" maxLength={11} autoComplete="off" />)}
                  <Checkbox required label="I consent to Mono verifying these identity details." />
                  <Button type="submit" loading={busy} disabled={refreshing}>Continue to Mono</Button>
                </Stack>
              </form>
            ) : needsNextOfKin ? (
              <form onSubmit={event => {
                event.preventDefault()
                const fields = new FormData(event.currentTarget)
                void run(async () => {
                  await submitNok({
                    nextOfKinName: String(fields.get('name')).trim(),
                    nextOfKinRelationship: String(fields.get('relationship')).trim(),
                    nextOfKinPhone: String(fields.get('phone')).trim(),
                  })
                  await refresh()
                })
              }}>
                <Stack gap="sm">
                  <Title order={3}>Complete next-of-kin details</Title>
                  <TextInput name="name" label="Full name" required />
                  <TextInput name="relationship" label="Relationship" required />
                  <TextInput name="phone" label="Phone number" type="tel" required />
                  <Button type="submit" loading={busy} disabled={refreshing}>Save next of kin</Button>
                </Stack>
              </form>
            ) : isTierOneOnboarding ? <Text>Refresh to check your Tier 1 verification status.</Text> : (
              <Stack>
                {latest?.targetLevel === target && latest.status === 'REJECTED' && latest.rejectionReason &&
                  <Alert color="red" title="Previous submission rejected">{latest.rejectionReason}</Alert>}
                <DocumentForm key={target} target={target} profile={profile} busy={blocked} onSubmit={handleUpload} />
              </Stack>
            )}
        </Paper>
      )}
      {history && (history.data.length > 0 || history.page > 1) && (
        <Paper withBorder p="md" radius="md">
          <Stack gap="sm">
            <Title order={3}>Submission history</Title>
            {history.data.map(item => (
              <Group key={item.id} justify="space-between">
                <Text size="sm">Tier {item.targetLevel} · {kycDocumentStatuses[item.status]} · {new Date(item.createdAt).toLocaleDateString()}</Text>
                <Button size="xs" variant="light" disabled={blocked} onClick={() => void run(async () => setSelected(await getSubmission(item.id)))}>View submission</Button>
              </Group>
            ))}
            {selected && (
              <Paper withBorder p="sm" radius="md">
                <Stack gap="xs">
                  <Group justify="space-between">
                    <Text fw={600}>Tier {selected.targetLevel} submission</Text>
                    <Button size="xs" variant="subtle" onClick={() => setSelected(null)}>Close details</Button>
                  </Group>
                  <SubmissionStatus item={selected} busy={blocked} run={run} />
                </Stack>
              </Paper>
            )}
            <Group>
              <Button size="xs" variant="default" disabled={blocked || history.page === 1} onClick={() => void run(async () => setHistory(await getSubmissionPage(history.page - 1)))}>Previous</Button>
              <Text size="sm">Page {history.page}</Text>
              <Button size="xs" variant="default" disabled={blocked || history.data.length < history.limit} onClick={() => void run(async () => setHistory(await getSubmissionPage(history.page + 1)))}>Next</Button>
            </Group>
          </Stack>
        </Paper>
      )}
    </Stack>
  )
}
