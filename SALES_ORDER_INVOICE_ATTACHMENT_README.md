# Optional invoice PDF on Sales Orders — November 4, 2026

## Scope
- **Approved Prices → Sales Order creation** now includes an optional invoice PDF selector beside the existing PO file attachment.
- Invoice and PO files are distinct: `invoiceAttachment` and `poAttachment` on the same saved Sales Order. The linked fulfilment plan also includes invoice metadata.
- PDF only (10 MB maximum). Uploads before order save; if an upload fails, the Sales Order is not submitted and the user sees the error.
- Sales Order list and View show the invoice attachment name and an Open Invoice action.
- No change to price calculations, receipt generation, or login.

## Deployment
1. Backup application and database.
2. Review and run `CREATE_SALES_ORDER_INVOICE_BUCKET.sql` on the right Supabase project.
3. Deploy this ZIP and hard-refresh browser.
4. Create a small test Sales Order with and without invoice; verify `spgs` record has `invoiceAttachment` and that object exists under `sales-order-invoice-pdfs/sales-orders/{soId}/`.
5. Check on a second device, and test previous Sales Orders remain readable.

## Security — action required before sensitive uploads
SPGS users log in via an application-owned user table, not Supabase Auth identities. The included INSERT policy permits any holder of the browser publishable key to upload into this private bucket. This **does not establish user-level upload authorization** and may be abused. File type/size limits are not a substitute for authentication. For sensitive invoices, configure an authenticated backend upload service and revoke the anon INSERT policy.

The bucket grants **no anonymous SELECT**: while metadata and the Open Invoice button are visible in SPGS, actual invoice downloads require a server-side authenticated download/signed-URL endpoint. Otherwise the button reports a permission error. Do not enable anonymous SELECT just to make it work.

As with the prior PO upload implementation, an uploaded file can be orphaned if an additional step fails before order persistence; a server-side cleanup job is advisable.

## Validation
Syntax checks and ZIP integrity can be verified locally. Supabase permissions, browser upload and secure download were not tested against production.
