# Ajo contribution payment preferences

Registration saves a default of Manual unless the customer selects Automatic. Direct and invitation joins read the saved profile default, display the current terms, and submit the accepted terms hash with the confirmed circle payment method. Changing the selection clears acceptance so the customer can review the choice before submitting. Active circles use their own payment preference endpoint.

The customer UI describes the 15-minute collection window, minute-by-minute retries until cutoff, available wallet funds, reserved collateral, debt priority, and partial payments. Confirmed partial payments display the amount paid and the remaining contribution. Pending transfers and debt-only repayments do not count toward paid contributions.

The clean customer production build and 12 focused, mocked desktop Chromium tests passed. Actual collection still requires staging deployment and activation. Production collection remains disabled.
