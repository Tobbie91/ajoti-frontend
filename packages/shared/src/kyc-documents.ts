export const kycDocumentStatuses = {
  VERIFYING: 'Mono verification required',
  REVIEW_REQUIRED: 'Awaiting staff approval',
  VERIFICATION_FAILED: 'Mono verification failed',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
} as const

export interface KycDocumentSubmission {
  id: string
  userId?: string
  fromLevel: number
  targetLevel: 2 | 3
  status: keyof typeof kycDocumentStatuses
  version: number
  monoUrl: string | null
  providerVerifiedAt: string | null
  providerOutcome: string | null
  governmentIdType: string | null
  proofOfAddressType: string | null
  address: Record<string, string> | null
  createdAt: string
  rejectionReason?: string | null
  reviewReason?: string | null
  files: { id: string; field: string; contentType: string; size: number }[]
}

export interface KycDocumentPage {
  page: number
  limit: number
  data: KycDocumentSubmission[]
}

export const kycDocumentFileLabels: Record<string, string> = {
  governmentIdFront: 'Government ID front',
  governmentIdBack: 'Government ID back',
  proofOfAddress: 'Proof of address',
}

export const governmentIdTypes = {
  NIN_SLIP: 'NIN slip / National ID card',
  PASSPORT: 'Passport',
  DRIVERS_LICENSE: 'Driver’s licence',
  PVC_CARD: 'Voter’s ID',
}

export const proofOfAddressTypes = {
  UTILITY_BILL: 'Utility bill',
  BANK_STATEMENT: 'Bank statement',
  TENANCY_AGREEMENT: 'Tenancy agreement',
  GOVERNMENT_ADDRESS_DOCUMENT: 'Government address document',
}

export function openKycDownload(url: string) {
  const download = new URL(url)
  if (download.protocol !== 'https:' || !download.pathname.startsWith('/api/kyc-files/')) {
    throw new Error('The download link is invalid. Request a fresh link.')
  }
  const link = document.createElement('a')
  link.href = download.href
  link.referrerPolicy = 'no-referrer'
  link.click()
}

export function kycDocumentsEnabled(baseUrl: string, setting?: string) {
  return setting === 'true' ||
    (setting !== 'false' && /^https:\/\/(staging-)?api\.ajoti\.com\/?$/.test(baseUrl))
}
