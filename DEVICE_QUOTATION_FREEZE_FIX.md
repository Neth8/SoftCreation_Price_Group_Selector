# New Document → Add Devices freeze fix (2026-11-03)

Scope: **New Document**, Device Quotation picker. This does not change the Manual Invoice device editor.

Changes:
- `js/02-core-engine.js`: remove redundant `recalcLines()` after `renderLineRows()` (the renderer already recalculates). Close the device picker and show confirmation before deferred persistence to avoid blocking the picker before it closes.
- `js/14-quotation-continuation.js`: avoid repeating the expensive page measurement and page rebuilding on every edit of a Device Quotation. The normal device preview remains. **Quotation PDF pagination logic is retained** (paged PDF path unchanged).
- `js/59-nov3-device-responsive.js`: existing duplicate-click guard remains untouched.

No database migration is necessary. Login, device pricing/category permissions, records, PDF export and other workflows remain unchanged.

After deployment: hard-refresh the browser, open New Document > Device Quotation > Add Devices, add several device models consecutively, ensure totals/price tiers are correct, save/reopen, generate a multi-device PDF and verify all pages. Test on a copy or staging first. If freezing persists, capture Chrome DevTools Performance trace, console exceptions and data volume. Syntax checks do not replace a browser runtime test.
