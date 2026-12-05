# SPGS — November 9 focused workflow update

Based on the uploaded `SoftCreation_SPGS_Product_Identity_Sorted_Selectors_20261105(1).zip`.

## Changes included

1. **New Document → Add Devices**: While adding devices, the heavy printable preview is paused so item-row updates avoid synchronous full document pagination/rendering. The user can select **Refresh Quotation Preview** when ready. The actual document lines and price calculation are unchanged. This is a render-performance mitigation; physical-device browser testing is still required.
2. **Approved Prices → Sales Orders → Customer / Company**: Adds an **Admin-only ERP customer search** using the same `erp-customer-search` Edge Function used by Manual Invoices. Matching ERP customers can select the related SPGS customer **only when that customer has an approved/converted PI**; unmatched ERP customers are clearly labelled as not eligible for repeat Sales Orders. Existing locked PI prices and customer authorization remain intact. An unrestricted ERP-only SO workflow is *not* introduced.
3. **Production Control**: Additional production reason only appears and is required when extra production quantity is greater than zero. It is not required when extra quantity equals zero. Admin and Supabase validation may independently apply their own rules.
4. **Products**: Each consolidated card displays underlying Production Order numbers, statuses, requested quantities and units.
5. **Mixed production / dispatch-ready product**: Product cards now explicitly state that some jobs are still in production while other **QC-approved, Finished** source jobs have remaining dispatchable stock. Existing packed-carton allocation and anti-double-dispatch checks are preserved. No unapproved in-production rolls can be dispatched. **Splitting a single ongoing job into simultaneously active and finished sub-lots is not implemented**; doing so safely needs a separate QC sub-lot and traceable stock-release design.

## No database migration

No Supabase schema changes. Do not overwrite existing history. Hard refresh after web deployment. Test Device Quotation add 5 devices, ERP search with matched/unmatched customers, zero vs extra production reasons, mixed-status product cards, and dispatch quantities before production rollout.

## Notes

The ERP edge function is called with the browser's existing Supabase key. Its authorization limitations are unchanged. Do not treat displaying ERP customers as permission to create new Sales Orders without an approved PI.
