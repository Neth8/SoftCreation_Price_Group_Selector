# SPGS 2026-11-04 — login, Ordexa tracking, quotation selection

## Included
1. Login starts with blank username; optional Remember Me (30 days) uses a server-issued random bearer token. Token is stored in browser localStorage only when Remember Me is selected; otherwise in sessionStorage. Logout revokes the server token. Accounts remain in existing `spgs_users`.
2. Dedicated view of Ordexa dispatch tracking in Order Fulfilment, refreshed while the tab is active. It uses `dispatch_notes` and a session-gated SQL RPC. The tracking read does not change Ordexa dispatch data.
3. Converted PI/SO lines already come from checked quotation lines in the original code. The Stores payload now excludes `use:false` and nonpositive quantities as a further safeguard.

## Deployment
1. Back up Supabase and the existing SPGS deployment.
2. Run `INSTALL_SESSION_TRACKING_20261104.sql` in Supabase SQL Editor. **Verify actual Ordexa dispatch note field names with a known tracking number.** The RPC supports common field names; your Ordexa schema may use others. A missing tracking number in SPGS does not mean Ordexa failed to save it.
3. Deploy the updated project, clear stale browser cache and reopen SPGS.
4. Test login without Remember Me, with Remember Me, browser restart, logout, disabled account, password change.
5. Test quotation with 3 lines, select 2, convert to PI, check PI and the `softcreation_sales_order_delivery_lines` corresponding to Ordexa.
6. Update an Ordexa tracking number and open SPGS Order Fulfilment (allow up to 12 seconds for the next active-tab refresh).

## Security limitations
- Existing SPGS authentication still exposes plaintext passwords to the client from `spgs_users`. The new session functions only protect remembered sessions; they do **not** make the old authentication architecture fully secure.
- Token in localStorage is accessible to scripts on the same origin. Prevent untrusted scripts and XSS, and migrate to HttpOnly secure cookies / server session API when possible.
- The session-issuing RPC has no lockout/rate limiting; use API gateway rate limiting before wide exposure.
- Row Level Security for SPGS business tables remains unchanged.
- The tracking RPC returns up to 500 dispatch notes with tracking numbers for any valid SPGS session; restrict to fulfilment permissions in a subsequent server-side authorization revision if broader staff access is inappropriate.
- The Ordexa tracking payload may require a schema-specific read mapping; this has not been verified against the live database.

## Verification
Run Node syntax checks on JS files; then perform actual browser and Supabase tests. No live DB mutations were run during packaging.
