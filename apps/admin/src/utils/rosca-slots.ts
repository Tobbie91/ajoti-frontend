import type { RoscaCircle, RoscaMembershipSlot } from "@/utils/api/rosca";

export function ownCircleSlots(circle: RoscaCircle, userId: string): RoscaMembershipSlot[] {
  if (circle.userMemberships?.length) return circle.userMemberships;
  if (!userId) return [];
  return (circle.members ?? []).flatMap((member) =>
    member.userId === userId && member.membershipId
      ? [{
          membershipId: member.membershipId,
          slotNumber: member.slotNumber ?? 1,
          status: member.status ?? "",
          payoutPosition: member.position ?? null,
        }]
      : [],
  );
}

export function approvedCircleSlots(circle: RoscaCircle, userId: string) {
  return ownCircleSlots(circle, userId).filter((slot) =>
    slot.status === "ACTIVE" || slot.status === "COMPLETED",
  );
}
