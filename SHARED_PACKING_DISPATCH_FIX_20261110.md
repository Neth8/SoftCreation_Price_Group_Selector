# SPGS shared physical packing-batch dispatch fix (10 November 2026)

Baseline: `SoftCreation_SPGS_Five_Workflow_Fixes_20261109(2).zip`. This is a targeted change; no migration SQL.

## Why this update was needed

A packing batch of 710 rolls is physically one carton, but its finished balance is allocated among four production orders (10, 200, 350, 150). The existing dispatch modal opened the first production job only (10) and blocked selecting the 710-roll carton. Existing shared-allocation logic in the core engine was superseded by a later direct-customer dispatch override.

## Changes

- `js/02-core-engine.js`: expose the pre-existing shared physical-batch allocation engine and preserve direct-delivery metadata in shared dispatch records. Existing per-job production dispatch histories and quantities remain distinct.
- `js/33-packing-carton-dispatch.js`: allow a physical carton when the **aggregate shared-batch available balance** covers it; distinguish an exhausted carton from an allocation mismatch.
- `js/34-direct-customer-delivery.js`: use the shared-allocation engine only for multi-job physical batches, while preserving the normal direct-delivery and password checks. Prevent a mixed-customer batch from going to a single direct-delivery customer. Shared PDF includes the full carton and total quantity.
- `js/47-production-dispatch-queue.js`: correct the dispatch description in Products.
- `js/48-usb-receipt-print.js`: report whole-carton shared quantity on receipt copies, not only the first job's slice.
- `js/64-shared-batch-stores.js` (new): show one physical dispatch in Stores/GRN, use the full physically loaded quantity for Stores count, and create a single GRN with audit references to individual source-job allocations.
- `index.html`: add the new Stores reconciliation module.

## Safety / operational constraints

- **Do not assume an already dispatched box is still available.** Existing dispatch usage is aggregated across all contributing jobs.
- **No silent splitting of physical cartons.** Quantities remain locked to saved box counts. Split/repack must be recorded separately before partial-box dispatch.
- An entire carton can be dispatched only if the aggregated available balance covers it; source-job allocation is FIFO by production creation time, preserving source-job IDs.
- This update does **not** rewrite any existing dispatch/GRN records or backfill old shared shipments.
- Existing per-job dispatch history stays intact; a shared physical dispatch has one dispatch number and one Stores GRN. In production-job history it appears as allocation slices.
- Mixed-customer shared cartons can go to Stores, but cannot be sent directly to one customer through this shortcut.
- The app's browser-based state synchronization can still conflict across simultaneous users; for strong transaction guarantees this workflow should eventually be an atomic, server-authorized Supabase RPC. **Do not use for high-value live dispatch without first validating on a staging copy.**

## Test case

1. Back up current site and Supabase records. Deploy to a staging copy, hard refresh.
2. Open Products: `58mm x 40mm ELP HYBRID 1UP 800 pcs/roll`, Finished 710.
3. Open Dispatch Ready, then Dispatch Packing Batch. One carton with 710 should be selectable if unused and aggregate balance=710.
4. Lock Dispatch once, check one dispatch number with allocations `10 + 200 + 350 + 150 = 710` (ordering can differ by creation date), and only one physical 710-roll carton.
5. Check receipt and PDF show 710, not 10. Check Stores shows **one** 710-roll dispatch and can create **one** GRN.
6. Check dispatching the same carton again is blocked; verify no extra GRN/dispatch created.
7. Test normal single-job dispatch and direct customer delivery to verify compatibility.

**Validation performed:** JavaScript syntax and ZIP integrity. Live browser, Supabase, printer, and multi-user concurrency have not been tested here.
