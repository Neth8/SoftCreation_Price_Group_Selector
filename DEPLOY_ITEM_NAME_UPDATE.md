# SoftCreation SPGS — Item Name Separator Cleanup

1. Back up the web project and Supabase affected tables (including history). Stop other sessions.
2. Deploy this complete ZIP, then hard-refresh Android and desktop clients.
3. Review and run `MIGRATE_ITEM_NAME_SEPARATORS.sql` in Supabase SQL Editor during maintenance.
4. Run `VERIFY_ITEM_NAME_SEPARATORS.sql`, sample-check stored item names in active and history records.
5. Test saved item selection, label calculator, quotation/PIs, orders, PDF and printer service.

The display compatibility layer removes spaced ` | ` from visible browser text but does not modify internal IDs/labelKey or the database itself. The SQL updates only human-readable name-like fields, including historical payloads and document snapshots, without changing amounts. Historical edits may affect audit immutability or source-hash validation, so retain backups and test a staging copy first. Existing printed paper receipts are unchanged; gateway printer service files are not included.
