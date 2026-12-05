# Saved quotation PDF freeze — safe native printing update

## Why this update exists
The previous export still invoked custom synchronous A4 page measurement and html2canvas rasterization, which can leave Brave/Chrome unresponsive on saved quotations.

## Fix
- Quotations (`type: 'Q'`) now bypass the heavy canvas-based PDF exporter.
- Selecting PDF opens a new lightweight print-ready browser window. The browser automatically opens its print dialog; choose **Save as PDF**.
- The new window also includes a **Print / Save as PDF** button in case the automatic dialog does not open.
- Multi-page pagination is now performed by the browser using A4 print layout; quotation rows and device cards are kept together where possible.
- Pro Forma Invoice (PI) PDF export continues to use the pre-existing code.
- All previously supplied Production Control, dispatch, CUPS and login modules are retained.

## Functional tradeoff
This is deliberately not a direct `.pdf` file download for quotations. Native **Save as PDF** replaces memory-heavy screenshot-to-PDF generation. The native printable layout keeps quotation content, amounts and device photos, but does not guarantee the exact same page breaks or full-page letterhead artwork as the former screenshot renderer. It is important to inspect the resulting PDF before sending it to customers.

## Files changed
- `index.html` (adds one script)
- `js/66-safe-quotation-native-pdf.js` (new, isolated override)

No database migration. No saved orders or quotations rewritten.

## Test
1. Deploy ZIP and Ctrl+Shift+R.
2. In Quotation List click PDF for a saved device quotation.
3. Brave/Chrome opens a new tab/window and print dialog. Choose Save as PDF.
4. Verify quantities, price, device photos, page breaks, and footer.
5. Download a PI PDF and confirm the previous behavior remains intact.

Popups must be permitted for the SPGS site. This has passed static JS checks only, not a live browser test.
