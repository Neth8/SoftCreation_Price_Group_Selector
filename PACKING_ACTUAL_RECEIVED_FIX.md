# Packing: Actual Rolls Received auto-calculation

In Products → Packing Count & Send to QC Check, **Actual Rolls Received** is now read-only and equals the sum of carton/box roll counts plus the loose roll count. It recalculates on box additions/removals, quantity edits, and just before the cloud save. It no longer defaults to the JBR planned target.

Example: JBR 32 rolls; boxes contain 15 + 16, loose 0 → Actual Received 31. The JBR vs receipt production variance is -1. This does not by itself establish that one roll is scrapped: the discrepancy must be physically reconciled.

Changes are limited to `js/27-grouped-packing.js`, `js/26-jbr-register.js`, and `js/24-approved-price-actions.js`. No database migration, material rate change, or production approval change is needed.

Deploy the full ZIP to replace the existing website, hard-refresh your browser, then verify carton edit/remove, loose rolls, QC save and readback. Existing saved batches retain their original snapshot values; re-opening before resaving recalculates the field from stored boxes and loose quantity.
