import { useEffect, useState } from "react";
import { Button, Select, Text } from "@mantine/core";
import { ContributionPaymentPreference } from "@/pages/customer/growth/ContributionPaymentPreference";
import { approvedCircleSlots } from "@/utils/rosca-slots";
import { getMyParticipations, type ContributionPaymentMethod } from "@/utils/api";

export function ProfileContributionPreferences({
  defaultMethod,
  profileLoading,
}: {
  defaultMethod: ContributionPaymentMethod | null;
  profileLoading: boolean;
}) {
  const [circles, setCircles] = useState<{ value: string; label: string; circleId: string; membershipId?: string }[] | null>(null);
  const [circleId, setCircleId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    getMyParticipations()
      .then((memberships) => {
        if (!active) return;
        let userId = "";
        try {
          const user = JSON.parse(localStorage.getItem("user") ?? "{}");
          userId = user.id ?? user._id ?? "";
        } catch { /* Prefer the authenticated response's own slots. */ }
        setCircles(memberships.filter((circle) => circle.status === "ACTIVE").flatMap((circle) => {
          const slots = approvedCircleSlots(circle, userId);
          if (slots.length) return slots.filter((slot) => slot.status === "ACTIVE").map((slot) => ({
            value: slot.membershipId,
            label: `${circle.name} · Slot ${slot.slotNumber}`,
            circleId: circle.id,
            membershipId: slot.membershipId,
          }));
          return circle.userMembershipStatus === "ACTIVE" && (circle.maxSlotsPerUser ?? 1) === 1
            ? [{ value: circle.id, label: circle.name, circleId: circle.id }]
            : [];
        }));
      })
      .catch(() => {
        if (active) setLoadError(true);
      });
    return () => { active = false; };
  }, [attempt]);

  const selected = circles?.find((circle) => circle.value === circleId);

  return (
    <section aria-labelledby="ajo-contribution-heading" className="mb-5 flex flex-col gap-3 rounded-2xl border border-[#E5E7EB] bg-white p-6">
      <Text id="ajo-contribution-heading" component="h2" fw={700} size="sm">Ajo contribution preferences</Text>
      <Text size="sm">
        Default for future joins: <strong>{profileLoading ? "Loading…" : defaultMethod === "AUTOMATIC" ? "Automatic" : defaultMethod === "MANUAL" ? "Manual" : "Unavailable"}</strong>
      </Text>
      <Text size="sm" c="dimmed">
        Confirm the payment method when you join each circle. Use the circle selector below to change how you pay an active circle.
      </Text>
      {loadError ? (
        <div>
          <Text role="alert" size="sm" c="red">Unable to load your active circles.</Text>
          <Button size="xs" variant="subtle" onClick={() => {
            setLoadError(false);
            setAttempt((value) => value + 1);
          }}>Try again</Button>
        </div>
      ) : circles === null ? (
        <Text role="status" size="sm">Loading active circles…</Text>
      ) : circles.length === 0 ? (
        <Text size="sm" c="dimmed">You have no active circles to manage.</Text>
      ) : (
        <>
          <Select
            label="Active circle"
            placeholder="Choose a circle"
            value={circleId}
            onChange={setCircleId}
            data={circles}
          />
          {selected && <ContributionPaymentPreference key={selected.value} circleId={selected.circleId} membershipId={selected.membershipId} />}
        </>
      )}
    </section>
  );
}
