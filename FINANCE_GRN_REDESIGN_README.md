# Finance — GRN Costing Register

## Update
- Replaces the visible Finance job-usage dashboard with a searchable, paginated register of confirmed Stores GRNs.
- Stores/GRN replaces the existing Finance PDF button with "Transferred to Finance" after the GRN has been received and any variance explanation is complete.
- The Finance tab contains one row per confirmed GRN and a downloadable costing PDF. Download does not mutate production-job status.
- All old production/job/GRN records, audit trails, PDF functions, and DB tables remain unchanged. There is no SQL migration.
- Finance register refreshes while active every 12 seconds from the app's currently synchronized state; cross-device freshness relies on existing SPGS REST polling, not new Realtime subscriptions.
- Keeps existing access checks (admin / finance_view / finance_grn). No new permissions.

## Costing accuracy
- PDF lists confirmed receipt and variance figures and fetches JBRs linked to the exact production job (not merely product-wide).
- Estimates m² as sum of JBR width(mm) × length(m) / 1000 for fully die-cut linked JBRs.
- Uses the *current* Admin rate, not a historical rate snapshot. Labels estimates accordingly. Historical GRNs might not have source JBR linkage; reports show unavailable costs instead of inventing them.
- Difference between JBR cut rolls and received rolls is a reconciliation gap, **not** automatically confirmed waste.
- No labor, core, overhead, or other costs are silently included; this is a material-only estimate, not an approved total manufacturing cost.
- No separate persisted transfer event is created: a reconciled GRN is considered available to Finance via its existing durable GRN record. A later requirement for approval/finance posting needs a dedicated workflow and DB tables.

## Deploy
1. Back up the current SPGS ZIP and Supabase data.
2. Deploy the complete updated web project and hard-refresh browsers.
3. In Stores/GRN, complete a receive/count; confirm the action now reads Transferred to Finance when eligible.
4. Open Finance and verify all eligible GRNs appear, searchable and paginated, with one PDF action per row.
5. Test a variance GRN awaiting factory reason: it stays pending and does not show in Finance until explained.
6. Verify linked JBR area and material rates manually on a sample report.

## Source changes
- js/60-finance-grn-register.js (new, isolated override after existing modules)
- css/modern-glass.css (new scoped styles)
- index.html (module registration)

## Validation
Syntax checks of all JS modules and ZIP integrity succeeded. Live browser, Supabase permissions and PDF download were not executed here.
