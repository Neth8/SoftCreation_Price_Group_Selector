# SPGS order-row status colors and device preview correction

Base: User-uploaded SoftCreation_SPGS_Planner_Colors_Ubuntu_CUPS_20261111(1).zip.

## Changes
- Production Control: Sales Order table now shades the **entire row** by its stage: purple if already assigned to PR, green if still to plan, blue otherwise. Partially allocated rows show purple/green mixed shading. No quantities or production algorithms were changed.
- New Document: the paused device-quotation preview no longer displays the letterhead background over its status message. The Refresh Quotation Preview button restores the original paper and preview. No pricing or PDF export logic changed.

## Files edited
- js/41-production-control-planner.js
- js/14-quotation-continuation.js
- css/index.css

No database migration. Hard refresh after deployment. Test an SO that is fully assigned, one still to plan, and a partially allocated SO. Test adding a device and refreshing preview.
