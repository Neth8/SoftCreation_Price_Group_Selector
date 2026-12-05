# SoftCreation SPGS - 2026-11-03 operational fixes

## What's changed
1. Quotation→PI: The native PO/reference prompt was replaced by fields in the existing SPGS conversion modal. An optional PDF/JPG/PNG/WebP PO uploads to Supabase Storage (`customer-po-documents`), max 10 MB. Metadata (`poDocument`) is saved on the PI JSON record. The PI and linked Sales Order are only created after successful upload; if upload fails conversion stops.
2. Manual Invoice: Customer name/email/telephone can be overridden after auto-fill, while ERP customer ID remains linked. The invoice preview is debounced (350 ms) to reduce freezes on rapid item/device entry. Device quotation picker also prevents repeated Add clicks and gives UI a frame before executing the existing price-calculation logic.
3. Production Control: Search bar added to the top; searches visible rows in the selected sub-tab. Production logic, approvals, and quantities are unchanged.
4. Automatic polling: SPGS entity data + operational collections poll every ~12 seconds when visible, logged in and not editing. Production Control / Stores / cancelled-SO chips already had polling; Manual Invoice list now polls every 12s. No additional Supabase Realtime subscriptions were added. The previously present subscriptions are not removed by this update: whether they are active depends on existing deployment/configuration.

## Critical storage/security consideration
The app uses custom table-based authentication and a public browser Supabase key, *not* Supabase Auth user sessions. The optional INSERT RLS policy in `CREATE_CUSTOMER_PO_BUCKET.sql` permits anyone with that key to upload PO files. Private bucket plus no SELECT policy prevents normal anonymous reads, but this is NOT fully secure user-level authorization. The user can view PO files in Supabase Dashboard; browser download support is intentionally withheld until a server-side authorization layer exists. For sensitive PO documents, prefer an authenticated Edge Function/service that verifies an application session, rate-limits uploads, and issues short-lived signed access URLs.

## Deployment
1. Backup current site and Supabase, including Storage.
2. Review and run `CREATE_CUSTOMER_PO_BUCKET.sql` in the correct Supabase project (qyxgamverzdmhtvezbft). If you require strict file privacy, deploy authenticated upload endpoint before enabling uploads.
3. Upload the entire updated site, hard-refresh browser on all devices.
4. Test quotation→PI with and without PO attachment and confirm saved PI has `poDocument` metadata and Stores linked order is created once.
5. Test Manual Invoice editable customer fields and adding many item rows rapidly; test Device Quotation Add Device separately.
6. Test Production Control search under the various sub-tabs, cross-device polling, and failure recovery while forms are open.

## Limitations
- Device freeze root cause can't be conclusively isolated without a reproducible browser performance trace; this update reduces known heavy UI work and duplicate clicks, but doesn't guarantee all freezes are resolved.
- Search filters rendered rows on the active Production Control sub-tab, not server-side search across all historic pages.
- 12s polls increase REST reads/bandwidth and potentially database compute; disabling DB Realtime reduces Realtime traffic, not total database usage. Actual refresh can be delayed or skipped during editing or when app tab is hidden.
- Storage PO metadata is accessible in the saved PI record; actual private document download requires authorized server-side access or Supabase Dashboard.
