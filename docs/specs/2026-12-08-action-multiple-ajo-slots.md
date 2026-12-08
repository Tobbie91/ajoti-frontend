# Multiple Ajo slots

The frontend uses membership IDs for slot-specific approvals, payout assignments, contribution history, contribution payments and payment preferences. Each slot request records its own terms acceptance and payment method. Additional requests are available in Draft and require a verified withdrawal account under the backend policy. The three-group cap counts distinct ongoing circles.

Create and Edit expose the per-customer slot cap. Profile and the joined-circle view let customers choose an active slot. Payout positions are editable in Draft and must be unique with space between the same customer's slots. Account-wide debt and loan limits are unchanged.

Backend contract reviewed against staging promotion PR #171. The pending-request dossier returns membership IDs without slot numbers. The frontend uses a shortened membership reference there when a number is absent. Mocked browser tests cover slot-specific payment and preference changes, additional requests at the group cap, the Draft gate, isolated approval, and payout position validation. Live financial acceptance requires the staging backend and approved test accounts.
