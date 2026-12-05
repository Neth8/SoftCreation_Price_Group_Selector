# Saved Quotation PDF — Browser Freeze Fix (11 November 2026)

Baseline: SoftCreation_SPGS_Order_Row_And_Device_Preview_Fix_20261111(1).zip.

## Focused changes
- `js/14-quotation-continuation.js`: exported saved quotations with lower-memory, sequential A4 canvas capture. Each page is detached and its canvas released before moving on; allow browser event-loop yields between pages. Document content, A4 layout, letterhead and stored quotation information are unchanged. Above 18 pages, fall back to the native browser Print / Save as PDF flow rather than allocating an excessive number of canvases.
- `js/02-core-engine.js`: stop deep-cloning the entire saved quotation (including embedded images) before downloading; the PDF renderer reads the saved document without modifying it.

## Test
1. Deploy the entire ZIP and hard refresh (Ctrl+Shift+R).
2. Open Quotations → PDF for a previously saved quotation with device images.
3. Verify page layout and downloaded PDF, including number of pages, prices and images.
4. Test a saved regular label quotation and a saved PI to confirm no regression.
5. If printing falls back to the browser dialog, choose Save as PDF and check output.

No Supabase migration. Does not change Production Control, Sales Orders, Stores or printer modules.

Caveat: Static syntax verification and ZIP validation are not a substitute for live browser testing. Browser print dialogs may require a user gesture or popup permission; image-heavy files could still render slowly depending on device RAM. We deliberately prioritize a safe fallback rather than retaining the original memory-heavy path.
