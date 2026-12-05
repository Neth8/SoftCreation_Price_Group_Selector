# Saved quotation freeze / PDF stuck correction (12 Nov 2026)

## Root causes addressed
- The saved quotation Open action ran buildDocHTML and then rebuilt a fully measured A4 pagination stack synchronously on the UI thread. This caused the saved quotation view to stall on image-heavy and large quotations.
- The previous PDF handler then built the same A4 pages again, loaded two CDN scripts, waited on remote images/fonts, and rasterised each page with html2canvas. Its new tab could remain on "Preparing" when any of these steps stalled.

## Change
- Added `js/67-quotation-freeze-rescue.js`, loaded after existing 66 script.
- Saved quotation Open uses a single lightweight HTML render. All quotation content is shown on a scrollable document rather than repeatedly measuring pages. Original saved data is not altered.
- Quotation PDF buttons now open a ready-to-print A4 document immediately. It has a **Save PDF / Print** button, which uses Chrome/Edge native print and **Save as PDF**. No CDN libraries and no canvas capture are used for this route.
- For device quotations, A4 pages are grouped conservatively (first page 2 device cards, continuation pages 3 cards) and include summary and terms. Non-device quotations use row-count-based splits.
- PI PDF workflows and unrelated modules were not changed.

## Important limitation
The PDF action now opens a print-ready HTML view, not an automatically downloaded binary PDF. Users must click **Save PDF / Print** and select **Save as PDF**. Row-count grouping is not precise height measurement; very tall cards, long item descriptions or terms should be visually checked before saving. Print with A4, margins None, scale 100%, and background graphics enabled.

## Deploy
Replace the entire site project with the ZIP contents (back up first). Hard-refresh the browser with Ctrl+Shift+R. Verify Open saved quotation, PDF > Save PDF / Print, and print preview page breaks. If using hosting with cache layers, invalidate cached index.html, index.css, and js/67-quotation-freeze-rescue.js.
