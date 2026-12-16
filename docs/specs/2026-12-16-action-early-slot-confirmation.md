# Confirm the slot before paying a future cycle

Members reported paying ahead when they meant to pay another slot. Joined cards and group details now identify the group, slot when available, cycle and remaining contribution before wallet review. Going back submits nothing. Current-cycle payments and the existing debt-first payment request are unchanged.

Local clean `pnpm build:admin` passed. All 22 mocked desktop and mobile cases passed, including cancellation, reopening, paying the other slot, sequential early payments, partial contributions and debt recovery.

```sh
E2E_BASE_URL=http://localhost:5176 pnpm exec playwright test future-cycle-contribution multiple-ajo-slots debt-first-payment shared-circle-stage4 -g 'each slot has|final future cycle|early payments and payment preferences|debt|partial payment' --reporter=list --timeout=16000
```

No live funds, ledger entries or provider calls were tested. No deployment.

## Other slots in the same group

When another active slot has a known outstanding current contribution, the early confirmation offers a switch to that slot’s wallet review. The member can still continue with the original future cycle. The switch does not submit a payment. Unavailable balances are excluded.

Clean `pnpm build:admin` passed. Six mocked desktop and mobile cases passed, including switching from joined cards and group details, cancelling, submitting the selected membership and current cycle once, and retaining sequential future payments.

```sh
E2E_BASE_URL=http://localhost:5176 pnpm exec playwright test future-cycle-contribution multiple-ajo-slots shared-circle-stage4 -g 'each slot has|final future cycle|early payments and payment preferences' --reporter=list --timeout=25000
```
