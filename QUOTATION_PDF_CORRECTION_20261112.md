# Quotation PDF preview/download correction — 12 November 2026

## Root cause
The 11 November `js/66-safe-quotation-native-pdf.js` module swapped the PDF action for an HTML print page. Its CSS forced `.docbody` / `.docfoot` to flow statically and used 16 mm print margins. But SoftCreation quotation pages rely on exact A4 `.paper` dimensions (794x1123), letterhead background and absolute-positioned content. The previous replacement therefore could display scrambled positions and/or wrong page breaks. The previous solution also did not actually download a PDF.

## Fix
- PDF button for saved or current quotation builds **the same A4 pages** as the quotation viewer (`scBuildQuotationPagesV1019`).
- Uses one-page-at-a-time html2canvas capture at moderate resolution, inserting each image into a real multi-page jsPDF document.
- Releases canvases between pages; prevents two simultaneous PDF generations.
- Opens real PDF in the browser viewer and shows **Download PDF** in the preview tab. If browser blocks popups, the PDF downloads directly.
- On errors, supplies a print/SAVE-AS-PDF fallback using the **already paginated** A4 pages, proper page size, letterhead background and absolute positioning. Do not use normal HTML flow for the quotation pages.
- Does not change document data, quotation value calculations, products, device pricing, database, permissions, or other modules. PI export remains unchanged.

## Files changed
- `js/14-quotation-continuation.js` (exposes existing page builder to PDF module; no pagination algorithm changes)
- `js/66-safe-quotation-native-pdf.js` (replaces incorrect HTML print output with real PDF)

## Installation
1. Back up your current application files.
2. Deploy the entire ZIP contents to the same SPGS web root, preserving file paths.
3. Hard refresh using Ctrl+Shift+R.
4. Open a saved device quotation, select PDF, inspect the **real PDF** shown in the new tab and select Download PDF.
5. Confirm letterhead, device images, item prices, page count, terms, footer, and quotation total against your sample `SC-Q-2026-1012-01-R1.pdf` (3 A4 pages). Also test a one-page regular quotation and a PI.
6. Allow popups for the SPGS domain. If the libraries cannot load, use the fallback's Save as PDF option and enable Background graphics for the letterhead.

## Test status
Both modified JavaScript files pass `node --check` syntax validation. Live in-app PDF rendering could not be verified in this environment, so inspect the exported PDF before sending it to customers. No migrations required.
