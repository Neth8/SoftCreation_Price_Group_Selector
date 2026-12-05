# Production Control — SoftCreation source orders and SO selection

## Changes
- Existing Production Control only, no SQL or Supabase changes.
- SO lines whose customer name is exactly `SoftCreation (Pvt) Ltd` (case/whitespace insensitive) are orange, with a matching orange KPI card and item-level card.
- Other SO line status colours (to plan / already assigned / partially assigned) are retained.
- Each outstanding SO line in the Production Request planning table has a checkbox; select all and clear selection controls are included.
- All eligible SO lines are initially checked (legacy default).
- The selection changes the SO demand quantity used in the request and the allocations sent when adding that item to the production basket. Unchecked orders are omitted from that request.
- The summary cards and demand reporting continue to describe *all* open orders, not only selected ones, to avoid misrepresenting total demand.
- The orange SoftCreation demand is a subset of the open demand, not an additional quantity.

## Deploy
1. Back up the current SPGS deployment and database.
2. Replace deployment files with the included package, or copy only `js/41-production-control-planner.js`, `css/index.css`, and `index.css` to matching paths.
3. Hard refresh the browser (Ctrl + Shift + R).
4. In Production Control → Production Request, choose an item and check the SO list.
5. Uncheck an SO; verify Selected SO demand and proposed request quantity decrease accordingly. Add item and verify the production request allocations contain only checked SO lines.

## Important boundaries
- This update does not alter SQL or automatic approval rules.
- It does not alter the Demand / Sales Orders report totals, or any existing order's saved status.
- Row selections are transient to the browser tab (until reload).
- The version of SPGS in the supplied ZIP is the source of this patch; if a newer deployment exists, merge the three files instead of overwriting unrelated recent work.

## Validation
- Node.js JavaScript syntax check passed. Live browser/database testing not performed.
