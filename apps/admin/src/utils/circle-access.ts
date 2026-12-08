import type { RoscaCircle } from './api/rosca'

/** Presentation capabilities only. Every API must enforce authorization itself. */
export function circleAccess(circle: RoscaCircle, userId: string) {
  const membership = circle.userMembershipStatus
    ?? circle.members?.find(member => member.userId === userId)?.status
  const ownStatuses = circle.userMemberships?.map(slot => slot.status) ?? [membership]
  const approvedMember = ownStatuses.some(status => status === 'ACTIVE' || status === 'COMPLETED')
  const preview = circle.previewOnly === true
  const manage = !preview && circle.isRequestingUserAdmin === true
  return {
    approvedMember: !preview && approvedMember,
    view: !preview && (approvedMember || manage),
    manage,
    sendChat: !preview && ownStatuses.includes('ACTIVE') && circle.status === 'ACTIVE',
  }
}
