# Production Control Product Identity & Item Selector Ordering — 2026-11-05

## Changed modules
- `js/41-production-control-planner.js`: Production Control now matches equivalent manufacturing specifications across item IDs and pathways. Uses a deterministic existing Item Master ID as a canonical planning key where possible, or a specification key where no master match exists. Preserves source Sales Order references and allocations. Existing policy settings under a legacy item key remain readable. Numbered, numerically sorted item selector.
- `js/02-core-engine.js`: Numbered/numerically sorted master-item selection, customer special-pricing item selection, and Item Master display. Database IDs and prices remain unchanged.
- `js/15-customer-item-master.js`: Customer Item Master picker numerically sorted and numbered; prices and customer-specific histories stay attached to original item IDs.

## Deployment
1. Back up existing SPGS website and Supabase database.
2. Deploy the updated entire ZIP and hard-refresh browser clients.
3. Verify that equivalent Sales Order items display once in the **Production Control production request planner** and group their outstanding source demands.
4. Verify Master and customer item pickers maintain their original pricing and selections.
5. Verify existing approved Production Control requests, item policies and linked source orders are unchanged.

## Scope and important limitations
- No SQL migration is required. Historical Item Master, Sales Order, Production Control and manufacturing records are not rewritten, deleted, or merged.
- The canonical planning key is based on description, normalized size, material, layout, labels/roll, and unit. If your manufacturing operation distinguishes products further by adhesive, core size, winding orientation or grade not represented by these fields, add those fields to the identity before relying on automatic grouping.
- This update combines planner demand from equivalent **Sales Order line specifications**, not historical Production Control request records. The register retains distinct past requests for auditability.
- Item selector numbering is presentation-only, and selected internal IDs remain unchanged. Other unrelated selection menus were not redesigned.
- Existing JBR product aggregation modules have their own matching logic and were not rewritten; validate any existing multi-ID JBR legacy data before a future systemwide historical identity migration.
- JavaScript syntax and ZIP checks were performed; live Supabase and UI testing was not possible in this environment.
