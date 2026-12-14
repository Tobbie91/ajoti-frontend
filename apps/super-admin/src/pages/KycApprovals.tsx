import { notifications } from '@mantine/notifications'
import { CustomerDocuments, documentReviewEnabled } from './KycDocumentReviews'
import { Link } from 'react-router-dom'
import { ReportDownloads } from '@/components/ReportDownloads'
import { collectReportPages } from '@/utils/report-export'
import { buildReport } from '@/utils/report-builders'
import * as reportApi from '@/utils/api'
import { useEffect, useRef, useState } from 'react'
import {
  Title,
  Text,
  Stack,
  Group,
  TextInput,
  Select,
  Table,
  Badge,
  ActionIcon,
  Pagination,
  Card,
  Drawer,
  Skeleton,
  Alert,
  Divider,
  Modal,
  Textarea,
  Button,
  Tabs,
  SimpleGrid,
  ThemeIcon,
  ScrollArea,
  Code,
  SegmentedControl,
  Collapse,
} from '@mantine/core'
import { useDisclosure } from '@mantine/hooks'
import {
  IconSearch,
  IconEye,
  IconAlertCircle,
  IconUser,
  IconCheck,
  IconX,
  IconShieldCheck,
  IconRefresh,
  IconChevronDown,
  IconChevronUp,
} from '@tabler/icons-react'
import {
  listKycQueue,
  listKycIssues,
  getKycDetail,
  approveKyc,
  rejectKyc,
  overrideKycLevel,
  getProviderIdentity,
  reverifyProviderIdentity,
  type KycQueueRow,
} from '@/utils/api'
import { SortableTh } from '@/components/SortableTh'
import { useSortState, sortRows, rowNumber } from '@/utils/sorting'

const STATUS_TAB = ['ISSUES', 'PENDING', 'APPROVED', 'REJECTED'] as const
type KycStatusTab = typeof STATUS_TAB[number]

const STATUS_COLOR: Record<string, string> = {
  ISSUES: 'orange',
  PENDING: 'yellow',
  APPROVED: 'green',
  REJECTED: 'red',
}

const APPROVAL_SOURCE_LABEL: Record<string, string> = {
  SYSTEM_AUTO: 'Auto-approved (Mono webhook)',
  SUPERADMIN: 'Manually approved (staff)',
  LEGACY_MANUAL: 'Manually approved (legacy)',
}

function fmt(iso: string | null) {
  if (!iso) return '-'
  return new Date(iso).toLocaleDateString('en-NG', {
    day: '2-digit', month: 'short', year: 'numeric',
  })
}

function pendingLabel(record: KycQueueRow) {
  if (record.providerStatus === 'ambiguous') return { label: 'Needs review', color: 'orange' }
  if (record.step?.startsWith('PROVE_PENDING')) return { label: 'Waiting for Mono', color: 'blue' }
  return { label: 'Needs review', color: 'orange' }
}

function maskSensitiveData(value: unknown, key = ''): unknown {
  if (/nin|bvn|encrypted.?number|number.?encrypted|document.?number|passport.?number|licen[cs]e.?no|licen[cs]e.?number/i.test(key)) {
    return value == null ? value : '••••••'
  }
  if (Array.isArray(value)) return value.map((item) => maskSensitiveData(item))
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([childKey, childValue]) => [
        childKey,
        maskSensitiveData(childValue, childKey),
      ]),
    )
  }
  return value
}

function RawDataToggle({ data }: { data: Record<string, unknown> }) {
  const [opened, { toggle }] = useDisclosure(false)
  return (
    <Stack gap={4}>
      <Button
        variant="subtle"
        color="gray"
        size="compact-xs"
        onClick={toggle}
        rightSection={opened ? <IconChevronUp size={12} /> : <IconChevronDown size={12} />}
        style={{ alignSelf: 'flex-start' }}
      >
        {opened ? 'Hide safe data' : 'View safe data'}
      </Button>
      <Collapse in={opened}>
        <ScrollArea h={220} type="auto">
          <Code block fz="xs" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
            {JSON.stringify(maskSensitiveData(data), null, 2)}
          </Code>
        </ScrollArea>
      </Collapse>
    </Stack>
  )
}

function LookupEvidenceCard({
  label,
  evidence,
  accountName,
  accountDob,
}: {
  label: string
  evidence: Record<string, unknown>
  accountName?: string
  accountDob?: string | null
}) {
  const status = typeof evidence.status === 'string' ? evidence.status : 'successful'
  const lookupType = typeof evidence.lookupType === 'string' ? evidence.lookupType : '-'
  const reference = typeof evidence.reference === 'string' ? evidence.reference : undefined
  const verifiedAt = typeof evidence.verifiedAt === 'string' ? evidence.verifiedAt : undefined
  const verifiedName = [evidence.firstName, evidence.lastName]
    .filter((part) => typeof part === 'string')
    .join(' ')
  const verifiedDob = typeof evidence.dateOfBirth === 'string' ? evidence.dateOfBirth : undefined
  const field = (key: string) => typeof evidence[key] === 'string' ? evidence[key] as string : undefined

  return (
    <Card withBorder radius="md" p="sm">
      <Stack gap="xs">
        <Group justify="space-between">
          <Text fw={600} fz="sm">{label}</Text>
          <Badge color={status === 'successful' ? 'green' : 'red'} variant="light">{status}</Badge>
        </Group>
        <SimpleGrid cols={2} spacing="xs">
          <InfoRow label="Lookup Type" value={lookupType.replaceAll('_', ' ')} />
          <InfoRow label="Verified At" value={verifiedAt ? fmt(verifiedAt) : '-'} />
          {accountName && <InfoRow label="Account Name" value={accountName} />}
          {verifiedName && <InfoRow label="Mono Verified Name" value={verifiedName} />}
          {accountDob && <InfoRow label="Account Date of Birth" value={fmt(accountDob)} />}
          {verifiedDob && <InfoRow label="Mono Date of Birth" value={fmt(verifiedDob)} />}
          {field('middleName') && <InfoRow label="Mono Middle Name" value={field('middleName')!} />}
          {field('gender') && <InfoRow label="Mono Gender" value={field('gender')!} />}
          {field('nationality') && <InfoRow label="Mono Nationality" value={field('nationality')!} />}
          {field('ninLastFour') && <InfoRow label="NIN (last 4)" value={field('ninLastFour')!} />}
          {field('bvnLastFour') && <InfoRow label="BVN (last 4)" value={field('bvnLastFour')!} />}
          {field('documentLastFour') && <InfoRow label="Government ID (last 4)" value={field('documentLastFour')!} />}
          {reference && <InfoRow label="Reference" value={reference} />}
        </SimpleGrid>
      </Stack>
    </Card>
  )
}

function VerificationDataCard({
  data,
  accountName,
  accountDob,
}: {
  data: Record<string, unknown>
  accountName?: string
  accountDob?: string | null
}) {
  const levels =
    data.levels && typeof data.levels === 'object' && !Array.isArray(data.levels)
      ? (data.levels as Record<string, Record<string, unknown>>)
      : null
  const lastAttempt =
    data.lastAttempt && typeof data.lastAttempt === 'object' && !Array.isArray(data.lastAttempt)
      ? (data.lastAttempt as Record<string, unknown>)
      : null
  const submittedDocument =
    data.submittedDocument && typeof data.submittedDocument === 'object' && !Array.isArray(data.submittedDocument)
      ? (data.submittedDocument as Record<string, unknown>)
      : null
  const returnedIdentity =
    lastAttempt?.returnedIdentity && typeof lastAttempt.returnedIdentity === 'object' && !Array.isArray(lastAttempt.returnedIdentity)
      ? (lastAttempt.returnedIdentity as Record<string, unknown>)
      : null

  if (data.provider === 'mono_lookup' && levels) {
    return (
      <Stack gap="sm">
        {levels.level1 && (
          <LookupEvidenceCard
            label="Level 1 Identity Lookup"
            evidence={levels.level1}
            accountName={accountName}
            accountDob={accountDob}
          />
        )}
        {levels.level2 && (
          <LookupEvidenceCard
            label="Level 2 Government ID Lookup"
            evidence={levels.level2}
            accountName={accountName}
            accountDob={accountDob}
          />
        )}
        {submittedDocument !== null && (
          <Alert color="blue" title="Customer-submitted government ID">
            <Text fz="sm">
              {String(submittedDocument.type ?? 'Government ID')}
              {' '}ending in {String(submittedDocument.lastFour ?? '••••')}
            </Text>
          </Alert>
        )}
        {lastAttempt?.status === 'failed' && (
          <Alert color="red" title="Latest verification attempt failed">
            <Text fz="sm">
              {typeof lastAttempt.error === 'string'
                ? lastAttempt.error
                : 'Mono Lookup could not verify this identity.'}
            </Text>
          </Alert>
        )}
        {returnedIdentity !== null && (
          <LookupEvidenceCard
            label="Provider returned (not verified)"
            evidence={{ ...returnedIdentity, status: 'unverified' }}
            accountName={accountName}
            accountDob={accountDob}
          />
        )}
        <RawDataToggle data={data} />
      </Stack>
    )
  }

  if (data.provider === 'mono_lookup' && typeof data.lookupType === 'string') {
    return (
      <Stack gap="sm">
        <LookupEvidenceCard
          label={data.lookupType === 'mashup' ? 'Level 1 Identity Lookup' : 'Level 2 Government ID Lookup'}
          evidence={data}
          accountName={accountName}
          accountDob={accountDob}
        />
        <RawDataToggle data={data} />
      </Stack>
    )
  }

  const inner = (data?.data ?? data) as Record<string, unknown>
  const customer = inner?.customer as Record<string, string> | undefined
  const event = (data?.event ?? inner?.event) as string | undefined
  const status = inner?.status as string | undefined
  const kycLevel = inner?.kyc_level as string | undefined
  const reference = inner?.reference as string | undefined
  const createdAt = inner?.created_at as string | undefined
  const liveMode = inner?.live_mode as boolean | undefined

  return (
    <Stack gap="xs">
      <Group gap="xs" wrap="nowrap">
        <Badge color="gray" variant="light" size="sm">Legacy Prove</Badge>
        {status && (
          <Badge color={status === 'successful' ? 'green' : 'red'} variant="filled" size="sm">
            {status}
          </Badge>
        )}
        {kycLevel && <Badge color="blue" variant="light" size="sm">{kycLevel.replace('_', ' ').toUpperCase()}</Badge>}
        {liveMode === false && <Badge color="gray" variant="outline" size="sm">Sandbox</Badge>}
        {liveMode === true && <Badge color="teal" variant="outline" size="sm">Live</Badge>}
      </Group>
      {event && <Text fz="xs" c="dimmed">{event}</Text>}
      <SimpleGrid cols={2} spacing="xs">
        {accountName && <InfoRow label="Account Name" value={accountName} />}
        {customer?.name && <InfoRow label="Mono Verified Name" value={customer.name} />}
        {accountDob && <InfoRow label="Account Date of Birth" value={fmt(accountDob)} />}
        {customer?.email && <InfoRow label="Verified Email" value={customer.email} />}
        {customer?.phone && <InfoRow label="Verified Phone" value={customer.phone} />}
        {reference && <InfoRow label="Reference" value={reference} />}
        {createdAt && <InfoRow label="Verified At" value={fmt(createdAt)} />}
      </SimpleGrid>
      <RawDataToggle data={data} />
    </Stack>
  )
}

function KycDetailDrawer({
  record,
  opened,
  onClose,
  onAction,
}: {
  record: KycQueueRow | null
  opened: boolean
  onClose: () => void
  onAction: () => void
}) {
  const [actionLoading, setActionLoading] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [rejectModal, { open: openReject, close: closeReject }] = useDisclosure(false)
  const [rejectionReason, setRejectionReason] = useState('')
  const [overrideLevel, setOverrideLevel] = useState<string>('')
  const [overrideLoading, setOverrideLoading] = useState(false)
  const [monoFetchLoading, setMonoFetchLoading] = useState(false)
  const [monoFetchError, setMonoFetchError] = useState<string | null>(null)
  const [monoLiveData, setMonoLiveData] = useState<Record<string, unknown> | null>(null)
  const [reverifyModal, { open: openReverify, close: closeReverify }] = useDisclosure(false)
  const [reverifyLevel, setReverifyLevel] = useState<'1' | '2'>('1')
  const [reverifyDocumentType, setReverifyDocumentType] = useState<'drivers_license' | 'international_passport' | null>(null)
  const [reverifyDocumentNumber, setReverifyDocumentNumber] = useState('')
  const [reverifyLoading, setReverifyLoading] = useState(false)
  const [reverifyError, setReverifyError] = useState<string | null>(null)

  useEffect(() => {
    setMonoLiveData(null)
    setMonoFetchError(null)
  }, [record?.userId])

  async function handleOverride() {
    if (!record || overrideLevel === '') return
    setOverrideLoading(true)
    setActionError(null)
    try {
      await overrideKycLevel(record.userId, Number(overrideLevel))
      onAction()
      onClose()
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Override failed')
    } finally {
      setOverrideLoading(false)
    }
  }

  async function handleMonoRefetch() {
    if (!record) return
    setMonoFetchLoading(true)
    setMonoFetchError(null)
    try {
      const data = await getProviderIdentity(record.userId)
      setMonoLiveData(data)
    } catch (err) {
      setMonoFetchError(err instanceof Error ? err.message : 'Failed to fetch from Mono')
    } finally {
      setMonoFetchLoading(false)
    }
  }

  const savedDocument = record?.verificationData?.submittedDocument as
    | { type?: string; encryptedNumber?: string; numberEncrypted?: string }
    | undefined
  const hasSavedDocument = typeof savedDocument?.encryptedNumber === 'string' || typeof savedDocument?.numberEncrypted === 'string'

  async function handleReverify() {
    if (!record) return
    if (
      reverifyLevel === '2' && !hasSavedDocument &&
      (!reverifyDocumentType || reverifyDocumentNumber.trim().length < 5)
    ) {
      setReverifyError('No saved document is available. Enter the government ID details.')
      return
    }
    setReverifyLoading(true)
    setReverifyError(null)
    try {
      const data =
        reverifyLevel === '1'
          ? await reverifyProviderIdentity(record.userId, { level: 1 })
          : await reverifyProviderIdentity(record.userId, {
              level: 2,
              ...(reverifyDocumentType ? { documentType: reverifyDocumentType } : {}),
              ...(reverifyDocumentNumber.trim()
                ? { documentNumber: reverifyDocumentNumber.trim().toUpperCase() } : {}),
            })
      setMonoLiveData(data)
      closeReverify()
      onAction()
    } catch (err) {
      setReverifyError(err instanceof Error ? err.message : 'Re-verification failed')
    } finally {
      setReverifyLoading(false)
    }
  }

  async function handleApprove() {
    if (!record) return
    setActionLoading(true)
    setActionError(null)
    try {
      await approveKyc(record.userId)
      notifications.show({ color: 'green', message: 'KYC approved successfully.' })
      onAction()
      onClose()
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Approve failed')
    } finally {
      setActionLoading(false)
    }
  }

  async function handleReject() {
    if (!record || !rejectionReason.trim()) return
    setActionLoading(true)
    setActionError(null)
    try {
      await rejectKyc(record.userId, rejectionReason.trim())
      notifications.show({ color: 'green', message: 'KYC rejected.' })
      closeReject()
      setRejectionReason('')
      onAction()
      onClose()
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Reject failed')
    } finally {
      setActionLoading(false)
    }
  }

  const u = record?.user
  const missingDetails = record?.missingKycDetails ?? []
  const needsCustomerDetails = missingDetails.length > 0
  const legacyActions = (
    <Group>
      <Button flex={1} color="green" leftSection={<IconCheck size={16} />} loading={actionLoading} disabled={needsCustomerDetails} onClick={handleApprove}>Approve</Button>
      <Button flex={1} color="red" variant="light" leftSection={<IconX size={16} />} onClick={openReject}>Reject</Button>
    </Group>
  )

  return (
    <>
      <Drawer opened={opened} onClose={onClose} title={<Text fw={600}>KYC Review</Text>} position="right" size="lg" padding="lg">
        {!record ? null : (
          <Stack gap="md">
            {needsCustomerDetails && (
              <Alert color="orange" title="Customer details required">
                Ask the customer to complete {missingDetails.join(', ')} from their own KYC page. Approval and positive level overrides require these verified details. Existing levels are preserved during recovery.
              </Alert>
            )}
            {actionError && (
              <Alert icon={<IconAlertCircle size={16} />} color="red" radius="md" onClose={() => setActionError(null)} withCloseButton>
                {actionError}
              </Alert>
            )}

            <Group gap="xs">
              <ThemeIcon size={48} radius="xl" variant="light" color="primary"><IconUser size={24} stroke={1.5} /></ThemeIcon>
              <Stack gap={2}>
                <Text fw={600} fz="lg">{u?.firstName} {u?.lastName}</Text>
                <Text fz="sm" c="dimmed">{u?.email}</Text>
              </Stack>
              <Group ml="auto" gap="xs">
                <Badge color="blue" variant="light">Level {record.kycLevel}</Badge>
                <Badge color={STATUS_COLOR[record.status] ?? 'gray'} variant="light">{record.status}</Badge>
              </Group>
            </Group>

            <SimpleGrid cols={2} spacing="xs">
              <InfoRow label="Phone" value={u?.phone ?? '-'} />
              <InfoRow label="Gender" value={u?.gender ?? '-'} />
              <InfoRow label="Date of Birth" value={u?.dob ? fmt(u.dob) : '-'} />
              <InfoRow label="Submitted" value={fmt(record.submittedAt)} />
              <InfoRow label="KYC Level" value={`Level ${record.kycLevel}`} />
              <InfoRow label="Step" value={record.step ?? '-'} />
              <InfoRow label="Mono Status" value={record.providerStatus ?? '-'} />
              <InfoRow label="Reviewed" value={record.reviewedAt ? fmt(record.reviewedAt) : '-'} />
              <InfoRow label="Approval Source" value={record.approvalSource ? APPROVAL_SOURCE_LABEL[record.approvalSource] ?? record.approvalSource : '-'} />
            </SimpleGrid>

            {opened && record.status === 'PENDING' && documentReviewEnabled && (
              <CustomerDocuments key={record.userId} userId={record.userId} needsDetails={needsCustomerDetails}
                onReviewed={() => { onAction(); onClose() }}>
                {legacyActions}
              </CustomerDocuments>
            )}

            {record.nextOfKinName && (
              <>
                <Divider label="Next of Kin" labelPosition="left" />
                <SimpleGrid cols={2} spacing="xs">
                  <InfoRow label="Name" value={record.nextOfKinName} />
                  <InfoRow label="Relationship" value={record.nextOfKinRelationship ?? '-'} />
                  <InfoRow label="Phone" value={record.nextOfKinPhone ?? '-'} />
                </SimpleGrid>
              </>
            )}

            {record.address && (
              <>
                <Divider label="Address" labelPosition="left" />
                <Text fz="sm">{[record.address, record.city, record.lga, record.state, record.country].filter(Boolean).join(', ')}</Text>
              </>
            )}

            <Divider label={<Group gap={4}><IconShieldCheck size={14} /><Text fz="xs">Identity Verification</Text></Group>} labelPosition="left" />
            <Group justify="space-between" align="center" mb={4}>
              <Stack gap={0}>
                <Text fz="xs" c="dimmed">Stored verification evidence</Text>
                <Text fz="xs" c="dimmed">Opening this review does not call Mono again.</Text>
              </Stack>
              <Group gap="xs">
                {record.verificationData &&
                  (record.verificationData as Record<string, unknown>).provider !== 'mono_lookup' && (
                    <Button
                      size="xs"
                      variant="subtle"
                      color="gray"
                      leftSection={<IconRefresh size={12} />}
                      loading={monoFetchLoading}
                      onClick={handleMonoRefetch}
                    >
                      Fetch legacy Prove
                    </Button>
                  )}
                <Button size="xs" variant="light" color="blue" onClick={openReverify}>
                  Run new Lookup
                </Button>
              </Group>
            </Group>
            {monoFetchError && <Alert color="red" radius="md" variant="light" mb={4}><Text fz="xs">{monoFetchError}</Text></Alert>}
            {monoLiveData ? (
              <VerificationDataCard
                data={monoLiveData}
                accountName={`${u?.firstName ?? ''} ${u?.lastName ?? ''}`.trim()}
                accountDob={u?.dob}
              />
            ) : record.verificationData ? (
              <VerificationDataCard
                data={record.verificationData as Record<string, unknown>}
                accountName={`${u?.firstName ?? ''} ${u?.lastName ?? ''}`.trim()}
                accountDob={u?.dob}
              />
            ) : (
              <Text fz="sm" c="dimmed">No stored identity verification evidence yet.</Text>
            )}

            {record.rejectionReason && (
              <Alert color="red" radius="md" variant="light">
                <Text fz="xs" fw={500}>Previous rejection reason:</Text>
                <Text fz="sm">{record.rejectionReason}</Text>
              </Alert>
            )}

            {record.status === 'PENDING' && !documentReviewEnabled && legacyActions}

            <Divider label="Manual Override" labelPosition="left" />
            <Stack gap="xs">
              <Text fz="xs" c="dimmed">Set a KYC level after the customer completes verified identity and next-of-kin details. Resetting to Level 0 remains available.</Text>
              <Group gap="sm" align="flex-end">
                <SegmentedControl
                  value={overrideLevel}
                  onChange={setOverrideLevel}
                  data={[
                    { label: 'Level 0', value: '0' },
                    { label: 'Level 1', value: '1' },
                    { label: 'Level 2', value: '2' },
                    { label: 'Level 3', value: '3' },
                  ]}
                  disabled={overrideLoading}
                  size="xs"
                />
                <Button size="xs" color="orange" loading={overrideLoading} disabled={overrideLevel === '' || overrideLevel === String(record.kycLevel) || (needsCustomerDetails && Number(overrideLevel) > 0)} onClick={handleOverride}>
                  Set Level
                </Button>
              </Group>
            </Stack>
          </Stack>
        )}
      </Drawer>

      <Modal opened={reverifyModal} onClose={closeReverify} title="Run a new Mono Lookup" size="sm">
        <Stack gap="md">
          <Alert color="yellow" title="This can incur a Mono charge">
            Only run another Lookup when the stored evidence is insufficient or identity details must be checked again.
          </Alert>
          {reverifyError && <Alert color="red">{reverifyError}</Alert>}
          <Select
            label="Verification level"
            value={reverifyLevel}
            onChange={(value) => setReverifyLevel(value === '2' ? '2' : '1')}
            data={[
              { value: '1', label: 'Level 1 - NIN + BVN Mashup Lookup' },
              { value: '2', label: 'Level 2 - Government ID Lookup' },
            ]}
          />
          {reverifyLevel === '2' && (
            <>
              {hasSavedDocument && (
                <Alert color="blue" variant="light">
                  A saved {savedDocument?.type?.replaceAll('_', ' ') ?? 'government ID'} is available.
                  Leave the fields blank to verify it again, or enter corrected details below.
                </Alert>
              )}
              <Select
                label="Government ID type"
                value={reverifyDocumentType}
                onChange={(value) =>
                  setReverifyDocumentType(
                    value as 'drivers_license' | 'international_passport' | null,
                  )
                }
                data={[
                  { value: 'drivers_license', label: "Driver's Licence" },
                  { value: 'international_passport', label: 'International Passport' },
                ]}
              />
              <TextInput
                label="Government ID number"
                value={reverifyDocumentNumber}
                onChange={(event) =>
                  setReverifyDocumentNumber(
                    event.currentTarget.value.replace(/[^A-Za-z0-9-]/g, '').slice(0, 30),
                  )
                }
              />
            </>
          )}
          <Group justify="flex-end">
            <Button variant="default" onClick={closeReverify}>Cancel</Button>
            <Button color="blue" loading={reverifyLoading} onClick={handleReverify}>
              Confirm & Run Lookup
            </Button>
          </Group>
        </Stack>
      </Modal>

      <Modal opened={rejectModal} onClose={closeReject} title="Reject KYC" size="sm">
        <Stack gap="md">
          <Text fz="sm" c="dimmed">Provide a reason. The user will see this and can resubmit their documents.</Text>
          <Textarea placeholder="e.g. Selfie does not match government ID..." value={rejectionReason} onChange={(e) => setRejectionReason(e.currentTarget.value)} rows={4} autosize />
          <Group justify="flex-end">
            <Button variant="default" onClick={closeReject}>Cancel</Button>
            <Button color="red" loading={actionLoading} disabled={!rejectionReason.trim()} onClick={handleReject}>Confirm Rejection</Button>
          </Group>
        </Stack>
      </Modal>
    </>
  )
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return <Stack gap={2}><Text fz="xs" c="dimmed">{label}</Text><Text fz="sm" fw={500}>{value || '-'}</Text></Stack>
}

const PAGE_SIZE = 20

export function KycApprovals() {
  const [activeTab, setActiveTab] = useState<KycStatusTab>('PENDING')
  const [records, setRecords] = useState<KycQueueRow[]>([])
  const [total, setTotal] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [selected, setSelected] = useState<KycQueueRow | null>(null)
  const [drawerOpened, { open: openDrawer, close: closeDrawer }] = useDisclosure(false)
  const directUserLoaded = useRef(false)

  type KycSortKey = 'name' | 'email' | 'submittedAt' | 'kycLevel' | 'status'
  const { sort, toggleSort } = useSortState<KycSortKey>()
  const sortedRecords = sortRows(records, sort, {
    name: (r) => `${r.user.firstName} ${r.user.lastName}`,
    email: (r) => r.user.email,
    submittedAt: (r) => (r.submittedAt ? new Date(r.submittedAt).getTime() : null),
    kycLevel: (r) => r.kycLevel,
    status: (r) => r.status,
  })

  useEffect(() => {
    if (searchTimer.current) clearTimeout(searchTimer.current)
    searchTimer.current = setTimeout(() => setDebouncedSearch(search), 400)
  }, [search])

  function fetchRecords() {
    setLoading(true)
    setError(null)
    const request = activeTab === 'ISSUES'
      ? listKycIssues({ page, limit: PAGE_SIZE })
      : listKycQueue({ page, limit: PAGE_SIZE, status: activeTab })
    request.then((res) => {
        const filtered = debouncedSearch
          ? res.data.filter((r) => {
              const q = debouncedSearch.toLowerCase()
              return r.user.firstName.toLowerCase().includes(q) || r.user.lastName.toLowerCase().includes(q) || r.user.email.toLowerCase().includes(q)
            })
          : res.data
        setRecords(filtered)
        setTotal(debouncedSearch ? filtered.length : res.meta.total)
        setTotalPages(debouncedSearch ? 1 : res.meta.totalPages)
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Failed to load KYC queue'))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    fetchRecords()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, activeTab, debouncedSearch])

  useEffect(() => {
    if (directUserLoaded.current) return
    const userId = new URLSearchParams(window.location.search).get('userId')
    if (!userId) return
    directUserLoaded.current = true
    getKycDetail(userId)
      .then((record) => {
        const typed = record as unknown as KycQueueRow
        setSelected(typed)
        setActiveTab((typed.status as KycStatusTab) || 'PENDING')
        openDrawer()
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Failed to load KYC record'))
  }, [openDrawer])

  function handleTabChange(tab: string | null) {
    if (!tab) return
    setActiveTab(tab as KycStatusTab)
    setPage(1)
    setSearch('')
  }

  function openDetail(record: KycQueueRow) {
    setSelected(record)
    openDrawer()
  }

  return (
    <Stack gap="md">
      <ReportDownloads title="KYC report" filename="kyc" disabled={loading || !!error || search !== debouncedSearch} filters={{ Tab: activeTab, Search: debouncedSearch }} load={async () => { const rows = await collectReportPages((page, limit) => activeTab === 'ISSUES' ? reportApi.listKycIssues({ page, limit }) : reportApi.listKycQueue({ page, limit, status: activeTab })); const query = debouncedSearch.toLowerCase(); return [buildReport('kyc', rows.filter(row => !query || `${row.user.firstName} ${row.user.lastName} ${row.user.email}`.toLowerCase().includes(query)), 'KYC queue')]; }} />
      <Group justify="space-between" align="center">
        <Title order={2}>KYC Approvals</Title>
        {documentReviewEnabled && <Button component={Link} to="/kyc-approvals/documents" variant="light">Document review inbox</Button>}
        <Text fz="sm" c="dimmed">{total} record{total !== 1 ? 's' : ''}</Text>
      </Group>

      <Tabs value={activeTab} onChange={handleTabChange}>
        <Tabs.List>
          {STATUS_TAB.map((s) => <Tabs.Tab key={s} value={s} color={STATUS_COLOR[s]}>{s.charAt(0) + s.slice(1).toLowerCase()}</Tabs.Tab>)}
        </Tabs.List>
      </Tabs>

      {activeTab === 'ISSUES' && (
        <Alert icon={<IconAlertCircle size={16} />} color="orange" variant="light" radius="md">
          Failed, ambiguous and stalled Mono identity checks appear here. Open a record to investigate its saved evidence.
        </Alert>
      )}
      {activeTab === 'PENDING' && (
        <Alert icon={<IconAlertCircle size={16} />} color="blue" variant="light" radius="md">
          All pending KYC records are shown here. “Waiting for Mono” means the provider session is still unresolved; “Needs review” means staff attention may be required.
        </Alert>
      )}

      <TextInput placeholder="Filter by name or email..." leftSection={<IconSearch size={16} />} value={search} onChange={(e) => { setSearch(e.currentTarget.value); setPage(1) }} w={280} size="sm" />

      {error && <Alert icon={<IconAlertCircle size={16} />} color="red" radius="md">{error}</Alert>}

      <Card withBorder p={0} radius="md">
        <Table.ScrollContainer minWidth={1150}>
          <Table verticalSpacing="sm" horizontalSpacing="md" layout="fixed">
            <Table.Thead>
              <Table.Tr style={{ backgroundColor: '#0B6B55' }}>
                <Table.Th style={{ color: 'white' }} w={44}>#</Table.Th>
                <SortableTh label="Name" sortKey="name" sort={sort} onSort={toggleSort} width={180} />
                <SortableTh label="Email" sortKey="email" sort={sort} onSort={toggleSort} width={230} />
                <Table.Th style={{ color: 'white' }} w={140}>Phone</Table.Th>
                <SortableTh label="Submitted" sortKey="submittedAt" sort={sort} onSort={toggleSort} width={140} />
                <SortableTh label="Level" sortKey="kycLevel" sort={sort} onSort={toggleSort} width={110} />
                <Table.Th style={{ color: 'white' }} w={160}>Step</Table.Th>
                <SortableTh label="Status" sortKey="status" sort={sort} onSort={toggleSort} width={150} />
                <Table.Th style={{ color: 'white' }} w={60} />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {loading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <Table.Tr key={i}>{Array.from({ length: 9 }).map((__, j) => <Table.Td key={j}><Skeleton h={20} radius="sm" /></Table.Td>)}</Table.Tr>
                ))
              ) : records.length === 0 ? (
                <Table.Tr><Table.Td colSpan={9}><Text ta="center" py="xl" c="dimmed">{search ? 'No records match your search' : `No ${activeTab.toLowerCase()} KYC submissions`}</Text></Table.Td></Table.Tr>
              ) : (
                sortedRecords.map((r, i) => {
                  const pending = pendingLabel(r)
                  return (
                    <Table.Tr key={r.id}>
                      <Table.Td><Text fz="sm" c="dimmed">{rowNumber(page, PAGE_SIZE, i)}</Text></Table.Td>
                      <Table.Td><Text fz="sm" fw={500}>{r.user.firstName} {r.user.lastName}</Text></Table.Td>
                      <Table.Td><Text fz="sm" c="dimmed">{r.user.email}</Text></Table.Td>
                      <Table.Td><Text fz="sm">{r.user.phone ?? '-'}</Text></Table.Td>
                      <Table.Td><Text fz="sm">{fmt(r.submittedAt)}</Text></Table.Td>
                      <Table.Td><Badge size="xs" variant="light" color="blue">Level {r.kycLevel}</Badge></Table.Td>
                      <Table.Td>
                        <Stack gap={3}>
                          <Text fz="xs" c="dimmed">{r.step}</Text>
                          {activeTab === 'ISSUES' && r.issueType && <Badge size="xs" variant="light" color="orange">{r.issueType.replaceAll('_', ' ')}</Badge>}
                          {activeTab !== 'ISSUES' && r.status === 'PENDING' && <Badge size="xs" variant="light" color={pending.color}>{pending.label}</Badge>}
                          {activeTab === 'ISSUES' && r.issueReason && <Text fz="xs" c="red" lineClamp={2}>{r.issueReason}</Text>}
                        </Stack>
                      </Table.Td>
                      <Table.Td><Badge color={STATUS_COLOR[r.status] ?? 'gray'} variant="filled" size="sm" radius="sm">{r.status}</Badge></Table.Td>
                      <Table.Td><ActionIcon variant="subtle" color="primary" onClick={() => openDetail(r)}><IconEye size={18} stroke={1.5} /></ActionIcon></Table.Td>
                    </Table.Tr>
                  )
                })
              )}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      </Card>

      <Group justify="space-between">
        <Text fz="sm" c="dimmed">{total > 0 ? `Showing ${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, total)} of ${total}` : 'No records'}</Text>
        {totalPages > 1 && <Pagination total={totalPages} value={page} onChange={setPage} size="sm" color="primary" />}
      </Group>

      <KycDetailDrawer record={selected} opened={drawerOpened} onClose={closeDrawer} onAction={fetchRecords} />
    </Stack>
  )
}
