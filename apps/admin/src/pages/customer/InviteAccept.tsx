import { useState, useEffect } from "react";
import { Checkbox, Text, Loader } from "@mantine/core";
import {
  IconArrowLeft,
  IconUsers,
  IconCircleCheck,
  IconAlertTriangle,
  IconClock,
} from "@tabler/icons-react";
import { useNavigate, useParams } from "react-router-dom";
import { ApiError, getInvitePreview, getMyJoinRequests, getUserProfile, joinByInvite } from "@/utils/api";
import type { ContributionPaymentMethod, InvitePreview } from "@/utils/api";
import { AutomaticContributionDetails, ContributionPaymentMethodSelect } from "@/components/ContributionPaymentMethodSelect";
import { formatKobo, kobo } from "@/utils/kobo";
import { useRoscaJoinEligibility } from "@/hooks/useRoscaJoinEligibility";

type PageState =
  | "loading-preview"
  | "confirm"
  | "submitting"
  | "success"
  | "error";

const PRIMARY = "#02A36E";

function formatNaira(kobo: string | number) {
  return `₦${(Number(kobo) / 100).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`;
}

function formatFreq(f: string) {
  return f.charAt(0) + f.slice(1).toLowerCase();
}

function formatWAT(value: string | null) {
  return value
    ? `${new Date(value).toLocaleString("en-NG", { timeZone: "Africa/Lagos" })} WAT`
    : "Not set yet";
}

export function InviteAccept() {
  const navigate = useNavigate();
  const { eligibility, error: eligibilityError, reload } = useRoscaJoinEligibility();
  const { token } = useParams<{ token: string }>();
  const [state, setState] = useState<PageState>("loading-preview");
  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [alreadyInCircle, setAlreadyInCircle] = useState(false);
  const [hasActiveSlot, setHasActiveSlot] = useState(false);
  const [offeredMethods, setOfferedMethods] = useState<Record<number, ContributionPaymentMethod>>({});
  const [joinedSlot, setJoinedSlot] = useState<{ id: string; paymentMethod: ContributionPaymentMethod } | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<ContributionPaymentMethod>("MANUAL");

  useEffect(() => {
    window.scrollTo(0, 0);
    const isLoggedIn = Boolean(localStorage.getItem("user"));
    if (!isLoggedIn && token) {
      localStorage.setItem("pending_redirect", `/rosca/invite/${token}`);
      navigate("/login", { replace: true });
      return;
    }
    if (!token) return;
    let active = true;
    setState("loading-preview");
    setAgreed(false);
    setAlreadyInCircle(false);
    setHasActiveSlot(false);
    setOfferedMethods({});
    setErrorMessage("");
    Promise.all([getInvitePreview(token), getUserProfile(), getMyJoinRequests().catch(() => [])])
      .then(([data, profile, requests]) => {
        if (!active) return;
        setPaymentMethod(profile.defaultContributionPaymentMethod === "AUTOMATIC" ? "AUTOMATIC" : "MANUAL");
        setPreview(data);
        const circleRequests = requests.filter((slot) => slot.circleId === data.terms.snapshot.circle.id);
        setAlreadyInCircle(circleRequests.some((slot) => ["ACTIVE", "PENDING"].includes(slot.status)));
        setHasActiveSlot(circleRequests.some((slot) => slot.status === "ACTIVE"));
        setState("confirm");
      })
      .catch((err) => {
        if (!active) return;
        setErrorMessage(
          err instanceof Error
            ? err.message
            : "This invite is invalid or has expired.",
        );
        setState("error");
      });
    return () => { active = false; };
  }, [token, navigate]);

  const offeredPositions = preview?.offeredPositions ?? [];
  const isSlotOffer = offeredPositions.length > 0;
  const slotNoun = offeredPositions.length === 1 ? "slot" : "slots";
  const offeredSlotLabel = `${offeredPositions.length} ${hasActiveSlot ? "additional " : ""}${slotNoun}`;
  const methods = offeredPositions.map((position) => offeredMethods[position] ?? paymentMethod);
  const collateralPerSlot = kobo(preview?.terms.snapshot.collateral.amountKobo);
  const contributionPerSlot = kobo(preview?.terms.snapshot.circle.contributionAmountKobo);
  const slotCount = BigInt(offeredPositions.length);
  const offerTotalsReady = collateralPerSlot !== null && contributionPerSlot !== null;
  const authorizesAutomatic = isSlotOffer ? methods.includes("AUTOMATIC") : paymentMethod === "AUTOMATIC";
  const canJoin = Boolean(eligibility && (eligibility.canJoin || alreadyInCircle) && (!isSlotOffer || offerTotalsReady));

  async function handleAccept() {
    if (!token || !preview || !canJoin || !agreed) return;
    setState("submitting");
    try {
      const result = await joinByInvite(token, {
        accepted: true,
        termsHash: preview.terms.hash,
        ...(isSlotOffer ? { slotPaymentMethods: methods } : { paymentMethod }),
      });
      setJoinedSlot(result.data ?? null);
      setState("success");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Something went wrong";
      if (err instanceof ApiError && err.appCode === "ROSCA_TERMS_CHANGED") {
        try {
          setPreview(await getInvitePreview(token));
          setAgreed(false);
          setErrorMessage("The group terms changed. Review the updated terms and accept them again.");
          setState("confirm");
        } catch {
          setErrorMessage(message);
          setState("error");
        }
      } else {
        setErrorMessage(message);
        setState("error");
      }
    }
  }

  const expiresAt = preview ? new Date(preview.expiresAt) : null;
  const expiryStr = expiresAt
    ? expiresAt.toLocaleDateString("en-NG", {
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : "";

  return (
    <div className="mx-auto w-full max-w-[480px] px-6 py-12">
      <button
        onClick={() => navigate("/rosca")}
        className="mb-6 flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-[#E5E7EB] bg-white"
      >
        <IconArrowLeft size={18} color="#374151" />
      </button>

      {state === "loading-preview" && (
        <div className="flex flex-col items-center rounded-2xl border border-[#E5E7EB] bg-white px-8 py-16">
          <Loader color={PRIMARY} size="lg" />
          <Text fw={500} className="mt-4 text-[14px] text-[#6B7280]">
            Loading invite details…
          </Text>
        </div>
      )}

      {state === "confirm" && preview && (
        <div className="flex flex-col items-center rounded-2xl border border-[#E5E7EB] bg-white px-8 py-10">
          <div className="flex h-20 w-20 items-center justify-center rounded-full bg-[#D1FAE5]">
            <IconUsers size={36} color={PRIMARY} />
          </div>

          <Text
            fw={700}
            className="mt-6 text-center text-[22px] text-[#0F172A]"
          >
            {isSlotOffer ? `You’ve been offered ${offeredSlotLabel}` : "You've been invited!"}
          </Text>
          <Text
            fw={400}
            className="mt-1 text-center text-[13px] text-[#6B7280]"
          >
            <span className="font-semibold text-[#0F172A]">
              {preview.circle.adminName}
            </span>{" "}
            {isSlotOffer ? "has proposed these payout positions for you" : "invited you to join their savings circle"}
          </Text>

          {/* Circle detail card */}
          <div className="mt-6 w-full rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-5 py-4">
            <Text fw={700} className="text-[17px] text-[#0F172A]">
              {preview.circle.name}
            </Text>
            <div className="mt-3 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <Text fz={13} c="dimmed">
                  Contribution
                </Text>
                <Text fz={13} fw={600} style={{ color: PRIMARY }}>
                  {formatNaira(preview.circle.contributionAmount)}
                </Text>
              </div>
              <div className="flex items-center justify-between">
                <Text fz={13} c="dimmed">
                  Frequency
                </Text>
                <Text fz={13} fw={500}>
                  {formatFreq(preview.circle.frequency)}
                </Text>
              </div>
              <div className="flex items-center justify-between">
                <Text fz={13} c="dimmed">
                  Duration
                </Text>
                <Text fz={13} fw={500}>
                  {preview.circle.durationCycles} cycles
                </Text>
              </div>
              <div className="flex items-center justify-between">
                <Text fz={13} c="dimmed">
                  Slots
                </Text>
                <Text fz={13} fw={500}>
                  {preview.circle.filledSlots} / {preview.circle.maxSlots}{" "}
                  filled
                </Text>
              </div>
            </div>
          </div>

          {/* Expiry notice */}
          <div className="mt-3 flex w-full items-center gap-2 rounded-lg bg-[#FFFBEB] px-4 py-2.5">
            <IconClock size={14} color="#F59E0B" style={{ flexShrink: 0 }} />
            <Text fz={12} style={{ color: "#92400E" }}>
              Invite expires on <strong>{expiryStr}</strong>
            </Text>
          </div>

          <div className="mt-4 w-full rounded-xl border border-[#E5E7EB] bg-white px-5 py-4">
            <Text fw={700} className="text-[15px] text-[#0F172A]">Group terms</Text>
            <div className="mt-3 flex flex-col gap-2 text-[13px] text-[#4B5563]">
              <Text>Contribution: {formatNaira(preview.terms.snapshot.circle.contributionAmountKobo)} every {formatFreq(preview.terms.snapshot.circle.frequency)} for {preview.terms.snapshot.circle.durationCycles} cycles.</Text>
              <Text>First contribution deadline: {formatWAT(preview.terms.snapshot.circle.firstContributionDeadline)}. Admin-set cutoff: {preview.terms.snapshot.circle.contributionCutoffTime ?? "not set"}. Payout: {preview.terms.snapshot.circle.payoutTime}.</Text>
              <Text>Collateral to reserve: {formatNaira(preview.terms.snapshot.collateral.amountKobo)} ({(preview.terms.snapshot.collateral.ratioBps / 100).toFixed(2)}%). {isSlotOffer ? "Ajoti reserves this amount per slot when you accept the offer." : preview.terms.snapshot.collateral.reservation}</Text>
              <Text>{preview.terms.snapshot.collateral.beforeStart}</Text>
              <Text>Configured post-start exit share: {(preview.terms.snapshot.collateral.postStartExitPenaltyBps / 100).toFixed(2)}%. {preview.terms.snapshot.collateral.afterStart}</Text>
              <Text>{preview.terms.snapshot.collateral.lateFeeShortfall}</Text>
              <Text>Payout fee: {formatNaira(preview.terms.snapshot.payoutFee.flatFeeKobo)}. {preview.terms.snapshot.payoutFee.note}</Text>
              <Text>{preview.terms.snapshot.missedContribution.afterCutoffBeforeMidnight}</Text>
              <Text>{preview.terms.snapshot.missedContribution.afterMidnight}</Text>
              <Text>{preview.terms.snapshot.missedContribution.bridge}</Text>
              <Text>{preview.terms.snapshot.missedContribution.repeatDefault}</Text>
            </div>
          </div>

          {errorMessage && (
            <Text role="alert" c="red" fz={13} mt="sm">{errorMessage}</Text>
          )}

          {/* Before you accept */}
          <div className="mt-4 w-full rounded-xl border border-[#FEF3C7] bg-[#FFFBEB] px-5 py-4">
            <Text fw={600} className="text-[13px] text-[#92400E]">
              Before you accept
            </Text>
            <ul className="mt-2 flex flex-col gap-1.5">
              {[
                isSlotOffer
                  ? `Total collateral to reserve from your wallet: ${collateralPerSlot === null ? "Unavailable" : formatKobo((collateralPerSlot * slotCount).toString())} across ${offeredPositions.length} ${slotNoun}`
                  : "A collateral amount will be reserved from your wallet",
                ...(isSlotOffer ? [
                  `Total contribution per cycle: ${contributionPerSlot === null ? "Unavailable" : formatKobo((contributionPerSlot * slotCount).toString())}`,
                ] : []),
                ...(isSlotOffer && (alreadyInCircle || offeredPositions.length > 1) ? [
                  "Add a bank account verified in your name before receiving a payout from an additional slot.",
                ] : []),
                "This link is single-use and personal to you",
              ].map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <span className="mt-0.5 flex-shrink-0 text-[#F59E0B]">•</span>
                  <Text
                    fw={400}
                    className="text-[12px] leading-relaxed text-[#92400E]"
                  >
                    {item}
                  </Text>
                </li>
              ))}
            </ul>
          </div>

          <Text size="sm" c="dimmed" mt="md">
            {eligibilityError ? 'Could not check your participation limit.' : eligibility
              ? canJoin ? `${eligibility.ongoingMemberships} of ${eligibility.limit} ongoing groups joined or pending.`
                : `You can join up to ${eligibility.limit} ongoing groups at a time. Pending requests count toward this limit.`
              : 'Checking your participation limit…'}
          </Text>
          {eligibilityError && <button type="button" onClick={reload}>Check again</button>}
          <div className="mt-4 w-full">
            <Text size="sm" fw={600} mb="xs">Contribution payment method</Text>
            {isSlotOffer ? offeredPositions.map((position, index) => (
              <div key={position} className="mb-2">
                <Text size="sm" mb={4}>Payout position {position}</Text>
                <ContributionPaymentMethodSelect value={methods[index]} onChange={(method) => {
                  setOfferedMethods(previous => ({ ...previous, [position]: method }));
                  setAgreed(false);
                }} />
              </div>
            )) : <ContributionPaymentMethodSelect value={paymentMethod} onChange={(method) => {
              setPaymentMethod(method);
              setAgreed(false);
            }} />}
            {authorizesAutomatic && <AutomaticContributionDetails />}
          </div>

          <Checkbox
            mt="md"
            checked={agreed}
            onChange={(event) => setAgreed(event.currentTarget.checked)}
            label={authorizesAutomatic
              ? isSlotOffer
                ? "I accept the terms and collateral for these slots and authorize deductions for the slots set to Automatic."
                : "I accept the group terms and payout rules and authorize automatic wallet deductions for this circle."
              : isSlotOffer
                ? "I accept the terms, payout positions and collateral reservation for these slots."
                : "I have read and accept these group terms and payout rules."}
          />
          <div className="mt-7 flex w-full gap-3">
            <button
              onClick={() => navigate("/rosca")}
              className="flex-1 cursor-pointer rounded-xl border border-[#E5E7EB] py-3.5 text-[14px] font-semibold text-[#374151]"
            >
              Decline
            </button>
            <button
              onClick={handleAccept}
              disabled={!canJoin || !agreed}
              className="flex-1 cursor-pointer rounded-xl py-3.5 text-[14px] font-semibold text-white disabled:opacity-50 disabled:cursor-not-allowed"
              style={{ background: PRIMARY }}
            >
              {isSlotOffer ? (offeredPositions.length === 1 ? "Accept slot" : "Accept slots") : "Accept Invite"}
            </button>
          </div>
        </div>
      )}

      {state === "submitting" && (
        <div className="flex flex-col items-center rounded-2xl border border-[#E5E7EB] bg-white px-8 py-16">
          <Loader color={PRIMARY} size="lg" />
          <Text fw={700} className="mt-6 text-[18px] text-[#0F172A]">
            {isSlotOffer ? "Accepting slot offer…" : "Accepting invite…"}
          </Text>
          <Text fw={400} className="mt-1 text-[13px] text-[#6B7280]">
            Reserving your collateral
          </Text>
        </div>
      )}

      {state === "success" && (
        <div className="flex flex-col items-center rounded-2xl border border-[#E5E7EB] bg-white px-8 py-10">
          <div className="flex h-20 w-20 items-center justify-center rounded-full bg-[#D1FAE5]">
            <IconCircleCheck size={40} color={PRIMARY} />
          </div>
          <Text
            fw={700}
            className="mt-6 text-center text-[22px] text-[#0F172A]"
          >
            {isSlotOffer ? (offeredPositions.length === 1 ? "Slot accepted" : "Slots accepted") : "You've joined!"}
          </Text>
          {preview && (
            <Text
              fw={400}
              className="mt-2 text-center text-[14px] text-[#6B7280]"
            >
              {isSlotOffer ? `You accepted ${offeredSlotLabel} in ` : "You're now a member of " }
              <span className="font-semibold text-[#0F172A]">
                {preview.circle.name}{!isSlotOffer && joinedSlot?.paymentMethod ? ` · ${joinedSlot.paymentMethod === "AUTOMATIC" ? "Automatic" : "Manual"} contributions` : ""}
              </span>
              .
            </Text>
          )}
          <Text
            fw={400}
            className="mt-1 max-w-[300px] text-center text-[13px] text-[#9CA3AF]"
          >
            Your collateral has been reserved. You'll be notified once the
            circle starts.
          </Text>
          <button
            onClick={() => navigate("/rosca")}
            className="mt-8 w-full cursor-pointer rounded-xl py-3.5 text-[14px] font-semibold text-white"
            style={{ background: PRIMARY }}
          >
            Back to Groups
          </button>
        </div>
      )}

      {state === "error" && (
        <div className="flex flex-col items-center rounded-2xl border border-[#E5E7EB] bg-white px-8 py-10">
          <div className="flex h-20 w-20 items-center justify-center rounded-full bg-[#FEE2E2]">
            <IconAlertTriangle size={40} color="#EF4444" />
          </div>
          <Text
            fw={700}
            className="mt-6 text-center text-[22px] text-[#0F172A]"
          >
            {isSlotOffer ? "Slot offer could not be accepted" : "Invite failed"}
          </Text>
          <Text
            fw={400}
            className="mt-2 max-w-[320px] text-center text-[14px] leading-relaxed text-[#6B7280]"
          >
            {errorMessage || "This invite may have expired, already been used, or was sent to a different email."}
          </Text>
          <div className="mt-8 flex w-full gap-3">
            <button
              onClick={() => setState("confirm")}
              className="flex-1 cursor-pointer rounded-xl border border-[#E5E7EB] py-3.5 text-[14px] font-semibold text-[#374151]"
            >
              Try Again
            </button>
            <button
              onClick={() => navigate("/rosca")}
              className="flex-1 cursor-pointer rounded-xl py-3.5 text-[14px] font-semibold text-white"
              style={{ background: PRIMARY }}
            >
              Back to Groups
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
