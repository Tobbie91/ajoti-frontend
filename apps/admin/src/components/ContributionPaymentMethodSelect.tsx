import { Select, Text } from "@mantine/core";
import type { ContributionPaymentMethod } from "@/utils/api";

export function ContributionPaymentMethodSelect({
  value,
  onChange,
  disabled,
  placeholder,
}: {
  value: ContributionPaymentMethod | null;
  onChange: (value: ContributionPaymentMethod) => void;
  disabled?: boolean;
  placeholder?: string;
}) {
  return (
    <Select
      aria-label="Contribution payment method"
      value={value}
      onChange={(method) => {
        if (method === "MANUAL" || method === "AUTOMATIC") onChange(method);
      }}
      disabled={disabled}
      placeholder={placeholder}
      data={[
        { value: "MANUAL", label: "Manual" },
        { value: "AUTOMATIC", label: "Automatic" },
      ]}
      allowDeselect={false}
    />
  );
}

export function AutomaticContributionDetails() {
  return (
    <Text size="sm" c="dimmed" mt="xs">
      Ajoti can collect your outstanding contribution from your available wallet balance during the
      15 minutes before the deadline. Collection is only for active members who opt in. Ajoti retries
      every minute until cutoff and preserves reserved collateral. Outstanding debts are repaid
      first, so a deduction may only repay debt. If your wallet covers part of the contribution,
      a top-up before cutoff can cover the rest. You can switch back to Manual before collection begins.
    </Text>
  );
}
