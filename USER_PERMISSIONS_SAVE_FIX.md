# User Access permissions persistence fix — 2026-11-04

Targeted changes: `js/10-supabase-bridge.js` and `js/40-user-edit-cleanup.js` only.

## Why it failed
The previous Update User button changed the browser state, scheduled a full asynchronous cloud save, reset the editor, and immediately said “updated”. A failed database write (or stale browser resync) could leave `spgs_users` unchanged. The bridge also re-posted every cached user on unrelated saves, risking stale permissions being restored.

## Changes
- Existing user create/update directly writes to the `spgs_users` REST table and waits for a single-record response.
- Performs independent database read-back of permissions, price categories, role, display and user link fields before success.
- Keeps the form and selected permissions in place when a save fails; shows the error.
- Disables the Update User button during the save to prevent duplicate submissions.
- Replaces full-user-list upserts during unrelated saves with per-account changed-row synchronization. No startup overwrite of cloud users.
- Keeps current SPGS login and existing password-confirmation flow unchanged.

## Deployment
1. Back up your deployed SPGS and the `spgs_users` table.
2. Deploy entire updated ZIP (or replace just the two modified JS modules).
3. Hard-refresh all SPGS clients. Log in as Admin.
4. Open Settings > Users, edit one non-admin account, change one permission, click Update User and complete the existing password gate.
5. Wait for “saved and verified in Supabase”, reopen the user, and refresh on a second device.
6. If save fails, inspect the browser Console and Supabase Network response, and verify RLS policies for `spgs_users`; don't weaken the policies blindly.

## Read-only Supabase verification SQL
```sql
SELECT username, role, permissions, price_category_ids, updated_at
FROM public.spgs_users
WHERE username = 'REPLACE_WITH_TEST_USERNAME';
```

## Limitations
- Live Supabase RLS and browser behavior could not be tested here.
- SPGS still uses its existing custom account/password design. This is not a comprehensive auth security redesign.
- An already-open account may need to sign out/in or reload to receive changed permissions, because its session and navigation may retain cached access.
