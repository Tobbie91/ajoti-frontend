# Organiser slot offers

An organiser can offer payout positions to an existing customer in a Draft circle with admin-arranged payouts. Sending the offer uses the private invitation channel. It creates no memberships and reserves no collateral. Offered positions remain available until acceptance.

The invited customer sees the proposed positions, total collateral and contribution per cycle. They confirm the terms and a Manual or Automatic method for each slot. The backend rechecks the offer recipient, circle state, slot limits, positions, verified bank account requirements and current terms. It creates the accepted memberships and their separate collateral reserves in a serializable transaction. No separate organiser approval is needed after confirmation.

Backend commit 96cd622 includes a migration adding payout positions and the intended customer to stored invitations. The backend build and 12 mocked invite service tests passed. The clean frontend build and seven mocked Chromium tests passed. The staging database migration and live acceptance have not been run.
