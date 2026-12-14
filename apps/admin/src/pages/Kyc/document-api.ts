import { kycDocumentsEnabled, openKycDownload, type KycDocumentPage, type KycDocumentSubmission } from '@ajoti/shared'
import { authRequest, BASE_URL } from '@/utils/api/client'

export const documentUpgradesEnabled = kycDocumentsEnabled(BASE_URL, import.meta.env.VITE_KYC_DOCUMENT_UPGRADES)

const documents = '/api/kyc/documents'
const onboarding = '/api/kyc/onboarding'

export interface IdentityCheck {
  id: string
  status: 'VERIFYING' | 'REVIEW_REQUIRED' | 'VERIFIED' | 'FAILED' | 'CANCELLED'
  monoUrl: string | null
}

export interface OnboardingRequirements {
  currentTier: number
  status: string
  missingIdentitiesForUpgrade: ('nin' | 'bvn')[]
  profileCompletionRequired: boolean
  missingProfileForUpgrade: boolean
  activeIdentityCheck: IdentityCheck | null
}

export const getOnboarding = () => authRequest<OnboardingRequirements>(onboarding, { method: 'GET' })
export const getSubmissionPage = (page: number) => authRequest<KycDocumentPage>(`${documents}?page=${page}`, { method: 'GET' })
export const getSubmission = (id: string) => authRequest<KycDocumentSubmission>(`${documents}/${encodeURIComponent(id)}`, { method: 'GET' })
export const uploadDocuments = (body: FormData) => authRequest<KycDocumentSubmission>(documents, { method: 'POST', body })

export function beginIdentity(body: { nin?: string; bvn?: string; consentConfirmed: true }) {
  return authRequest<IdentityCheck | { id: null; status: 'ALREADY_VERIFIED'; monoUrl: null }>(`${onboarding}/identity`, {
    method: 'POST', body: JSON.stringify(body),
  })
}

export function getIdentity(id: string) {
  return authRequest<IdentityCheck>(`${onboarding}/identity/${encodeURIComponent(id)}`, { method: 'GET' })
}

export function cancelIdentity(id: string) {
  return authRequest<IdentityCheck>(`${onboarding}/identity/${encodeURIComponent(id)}/cancel`, { method: 'POST' })
}

export function saveResidentialProfile(body: Record<string, string>) {
  return authRequest<OnboardingRequirements>(`${onboarding}/profile`, { method: 'PUT', body: JSON.stringify(body) })
}

export async function downloadDocument(id: string, fileId: string) {
  const { url } = await authRequest<{ url: string }>(
    `${documents}/${encodeURIComponent(id)}/files/${encodeURIComponent(fileId)}/link`, { method: 'GET' },
  )
  openKycDownload(url)
}

export function openMono(url: string) {
  if (new URL(url).protocol !== 'https:') throw new Error('Mono verification link is unavailable.')
  window.location.assign(url)
}
