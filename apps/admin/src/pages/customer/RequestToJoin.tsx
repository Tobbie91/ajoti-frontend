import { useEffect, useState } from "react";
import {
  Text,
  Checkbox,
  Loader,
  Alert,
} from "@mantine/core";
import { IconArrowLeft, IconAlertCircle } from "@tabler/icons-react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { AutomaticContributionDetails, ContributionPaymentMethodSelect } from "@/components/ContributionPaymentMethodSelect";
import type { ContributionPaymentMethod } from "@/utils/api";
import { ownCircleSlots } from "@/utils/rosca-slots";
import { useRoscaJoinEligibility } from "@/hooks/useRoscaJoinEligibility";
import {
  ApiError,
  getMyJoinRequests,
  getRoscaCircle,
  getRoscaJoinTerms,
  getUserProfile,
  getWalletBalance,
  joinRoscaCircle,
  listRoscaCircles,
} from "@/utils/api";
import type { RoscaJoinTerms } from "@/utils/api";

export function RequestToJoin() {
  const navigate = useNavigate();
  const { id } = useParams();
  const [params] = useSearchParams();
  const addSlot = params.get("addSlot") === "1";
  const [alreadyInCircle, setAlreadyInCircle] = useState(false);
  const [joinUnavailable, setJoinUnavailable] = useState<string | null>(null);
  const { eligibility, error: eligibilityError, reload: reloadEligibility } = useRoscaJoinEligibility();
  const [isOrganiser, setIsOrganiser] = useState(false);
  const [loading, setLoading] = useState(false);
  const [detailsLoading, setDetailsLoading] = useState(true);
  const [requirementsLoaded, setRequirementsLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<ContributionPaymentMethod>("MANUAL");
  const [agreementError, setAgreementError] = useState<string | null>(null);
  const [joinTerms, setJoinTerms] = useState<RoscaJoinTerms | null>(null);
  const [availableKobo, setAvailableKobo] = useState(0);

  useEffect(() => {
    let active = true;
    if (!id) {
      setError("Group not found.");
      setDetailsLoading(false);
      return;
    }
    setDetailsLoading(true);
    setRequirementsLoaded(false);
    setAgreed(false);
    setError(null);
    setJoinUnavailable(null);
    setAlreadyInCircle(false);
    const circleRead = addSlot ? getRoscaCircle(id) : listRoscaCircles().then((circles) =>
      circles.find((item) => item.id === id) ?? getRoscaCircle(id));
    Promise.all([circleRead, getRoscaJoinTerms(id), getWalletBalance(), getUserProfile(), getMyJoinRequests()])
      .then(([circle, terms, balance, profile, requests]) => {
        if (!active) return;
        const own = ownCircleSlots(circle, profile.id);
        const liveIds = new Set([
          ...own.filter(slot => ["ACTIVE", "PENDING"].includes(slot.status)).map(slot => slot.membershipId),
          ...requests.filter(slot => slot.circleId === id && ["ACTIVE", "PENDING"].includes(slot.status)).map(slot => slot.membershipId),
        ]);
        const liveCount = liveIds.size || Number(circle.userMembershipStatus === "ACTIVE");
        setAlreadyInCircle(liveCount > 0);
        if (circle.status !== "DRAFT") setJoinUnavailable("This circle has started or is closed.");
        else if (circle.filledSlots >= circle.maxSlots) setJoinUnavailable("This circle is full.");
        else if (liveCount >= (circle.maxSlotsPerUser ?? 1)) setJoinUnavailable("You have reached this circle’s limit for slots per customer.");
        setIsOrganiser(circle.isRequestingUserAdmin ?? false);
        setJoinTerms(terms);
        setPaymentMethod(profile.defaultContributionPaymentMethod === "AUTOMATIC" ? "AUTOMATIC" : "MANUAL");
        setAvailableKobo(Number(balance.available ?? balance.total ?? 0));
        setRequirementsLoaded(true);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : "Unable to load joining requirements.");
        }
      })
      .finally(() => {
        if (active) setDetailsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id, addSlot]);

  const canJoin = Boolean(eligibility && (eligibility.canJoin || alreadyInCircle) && !joinUnavailable);
  const terms = joinTerms?.snapshot;
  const contributionKobo = Number(terms?.circle.contributionAmountKobo ?? 0);
  const requiredCollateralKobo = Number(terms?.collateral.amountKobo ?? 0);
  const collateralPercent = (terms?.collateral.ratioBps ?? 0) / 100;
  const shortfallKobo = Math.max(requiredCollateralKobo - availableKobo, 0);
  const hasSufficientBalance =
    requirementsLoaded && Boolean(joinTerms) && availableKobo >= requiredCollateralKobo;
  const formatNaira = (kobo: number) =>
    `₦${(kobo / 100).toLocaleString("en-NG", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  const formatWAT = (value: string | null) => value
    ? `${new Date(value).toLocaleString("en-NG", { timeZone: "Africa/Lagos" })} WAT`
    : "Not set yet";

  const handleSubmit = async () => {
    if (!canJoin || loading) return;
    if (!agreed) {
      setAgreementError("You must agree to the group rules and payout structure.");
      return;
    }
    if (!hasSufficientBalance) {
      setError(
        `Insufficient available balance. You need ${formatNaira(requiredCollateralKobo)}, have ${formatNaira(availableKobo)}, and are short by ${formatNaira(shortfallKobo)}.`,
      );
      return;
    }
    setAgreementError(null);
    setError(null);
    setLoading(true);
    try {
      if (!joinTerms) throw new Error("Current group terms are not available.");
      const result = await joinRoscaCircle(id!, { accepted: true, termsHash: joinTerms.hash, paymentMethod });
      navigate(isOrganiser ? `/rosca/groups/${id}` : `/rosca/${id}/summary`, {
        state: { membershipId: result.data?.id, paymentMethod: result.data?.paymentMethod },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to join group.";
      if (err instanceof ApiError && err.appCode === "ROSCA_TERMS_CHANGED" && id) {
        try {
          setJoinTerms(await getRoscaJoinTerms(id));
          setAgreed(false);
          setError("The group terms changed. Review the updated terms and accept them again.");
        } catch {
          setError(message);
        }
      } else {
        setError(message);
      }
      setLoading(false);
    }
  };

  if (detailsLoading || loading) {
    return (
      <div className="flex h-[60vh] flex-col items-center justify-center gap-5">
        <Loader size={48} color="#02A36E" />
        <div className="text-center">
          <Text fw={700} className="text-[20px] text-[#0F172A]">
            {loading ? "Sending your request..." : "Loading joining requirements..."}
          </Text>
          <Text fw={400} className="mt-2 text-[14px] text-[#6B7280]">
            Please wait
          </Text>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[600px] px-6 py-6">
      <div className="flex flex-col gap-6">
        {/* Back button + Title */}
        <div>
          <div className="flex items-center gap-3">
            <button
              aria-label="Back to group"
              onClick={() => navigate(isOrganiser ? `/rosca/groups/${id}` : `/rosca/${id}`)}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E5E7EB] bg-white"
            >
              <IconArrowLeft size={18} color="#374151" />
            </button>
            <Text fw={700} className="text-[22px] text-[#0F172A]">
              {addSlot ? "Request another slot" : isOrganiser ? "Join your group as a member" : "Request to Join Group"}
            </Text>
          </div>
          <Text fw={400} className="mt-2 ml-12 text-[14px] text-[#6B7280]">
            Review the terms and payment method for this slot.
          </Text>
        </div>

        {error && (
          <Alert
            icon={<IconAlertCircle size={16} />}
            color="red"
            radius="md"
            variant="light"
          >
            {error}
          </Alert>
        )}
        {joinUnavailable && <Alert color="yellow">{joinUnavailable}</Alert>}
        {alreadyInCircle && !joinUnavailable && <Text size="sm">Each additional slot reserves its own collateral. Add a bank account verified in your name before receiving a payout from an additional slot.</Text>}
        <Text size="sm" c="dimmed">
          {eligibilityError ? 'Unable to check your group participation limit.' : eligibility
            ? (eligibility.canJoin || alreadyInCircle) ? `${eligibility.ongoingMemberships} of ${eligibility.limit} ongoing groups, including pending requests.`
              : `You can join up to ${eligibility.limit} ongoing groups at a time. Pending requests count toward this limit.`
            : 'Checking your participation limit…'}
        </Text>
        {eligibilityError && <button type="button" onClick={reloadEligibility}>Check again</button>}

        {/* Form */}
        <div className="flex flex-col gap-5">
          <div className="rounded-xl border border-[#BFEBD1] bg-[#F0FDF4] px-5 py-4">
            <Text fw={700} className="text-[15px] text-[#0F172A]">
              Refundable collateral required: {formatNaira(requiredCollateralKobo)}
            </Text>
            <Text fw={400} className="mt-1 text-[13px] text-[#4B5563]">
              This is {collateralPercent}% of the {formatNaira(contributionKobo)} contribution. {isOrganiser ? 'Joining reserves this collateral and adds you as an active member. Managing a group alone does not give you a member slot.' : 'It is reserved when you submit your request; see the release and exit conditions below.'}
            </Text>
            <div className="mt-3 flex flex-col gap-1 text-[13px]">
              <Text>Available balance: <strong>{formatNaira(availableKobo)}</strong></Text>
              {shortfallKobo > 0 && (
                <Text c="red" fw={600}>You need {formatNaira(shortfallKobo)} more to continue.</Text>
              )}
            </div>
          </div>

          {terms && (
            <div className="rounded-xl border border-[#E5E7EB] bg-white px-5 py-4">
              <Text fw={700} className="text-[15px] text-[#0F172A]">Group terms</Text>
              <div className="mt-3 flex flex-col gap-2 text-[13px] text-[#4B5563]">
                <Text>Contribution: {formatNaira(contributionKobo)} every {terms.circle.frequency.toLowerCase()} for {terms.circle.durationCycles} cycles.</Text>
                <Text>First contribution deadline: {formatWAT(terms.circle.firstContributionDeadline)}. Admin-set cutoff: {terms.circle.contributionCutoffTime ?? "not set"}. Payout: {terms.circle.payoutTime}.</Text>
                <Text>{terms.collateral.reservation}</Text>
                <Text>{terms.collateral.beforeStart}</Text>
                <Text>Configured post-start exit share: {(terms.collateral.postStartExitPenaltyBps / 100).toFixed(2)}%. {terms.collateral.afterStart}</Text>
                <Text>{terms.collateral.lateFeeShortfall}</Text>
                <Text>Payout fee: {formatNaira(Number(terms.payoutFee.flatFeeKobo))}. {terms.payoutFee.note}</Text>
                <Text>{terms.missedContribution.afterCutoffBeforeMidnight}</Text>
                <Text>{terms.missedContribution.afterMidnight}</Text>
                <Text>{terms.missedContribution.bridge}</Text>
                <Text>{terms.missedContribution.repeatDefault}</Text>
              </div>
            </div>
          )}

          <div className="w-full">
            <Text size="sm" fw={600} mb="xs">Contribution payment method</Text>
            <ContributionPaymentMethodSelect value={paymentMethod} onChange={(method) => {
              setPaymentMethod(method);
              setAgreed(false);
            }} />
            {paymentMethod === "AUTOMATIC" && <AutomaticContributionDetails />}
          </div>

          <Checkbox
            label={paymentMethod === "AUTOMATIC"
              ? "I accept the group terms and payout rules and authorize automatic wallet deductions for this circle."
              : "I have read and accept these group terms and payout rules."}
            checked={agreed}
            onChange={(event) => {
              setAgreed(event.currentTarget.checked);
              if (event.currentTarget.checked) setAgreementError(null);
            }}
            error={agreementError}
            styles={{
              label: { fontSize: 13, color: "#374151", fontWeight: 500 },
              input: {
                borderColor: "#D1D5DB",
                "&:checked": {
                  backgroundColor: "#02A36E",
                  borderColor: "#02A36E",
                },
              },
            }}
          />

          <button
            onClick={handleSubmit}
            disabled={!hasSufficientBalance || !canJoin}
            className="mt-2 w-full rounded-xl bg-[#02A36E] py-4 text-[15px] font-semibold text-white disabled:cursor-not-allowed disabled:bg-[#9CA3AF]"
          >
            {addSlot ? 'Submit slot request' : isOrganiser ? 'Confirm & Join' : 'Request to Join'}
          </button>
        </div>
      </div>
    </div>
  );
}
