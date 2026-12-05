# ELP HYBRID systemwide rename

1. Back up Supabase affected tables/database, web ZIP, and printer service code.
2. Arrange a maintenance window. Ask all SPGS users to close the app and stop other clients writing to the database.
3. Deploy this complete website ZIP (excluding the supplied SQL/README assets if your web host only accepts site files).
4. Execute `MIGRATE_DT_TOP_TO_ELP_HYBRID.sql` **once** in Supabase SQL Editor (it uses a transaction). The Settings rate was already migrated to 176 in the prior step and will be kept.
5. Run `VERIFY_ELP_HYBRID.sql`; active entity types should show no DT TOP except `audit`.
6. Hard refresh SPGS on all phones/PCs; check calculator (ELP HYBRID 176/m²), an old Item Master entry, quotation, PI, Stores Sales Order, and production view.

Important: Past audit rows, immutable source snapshots, source payload hashes and old print jobs remain unchanged. Their previously printed original material wording is preserved. New operational fields and actively edited records use ELP HYBRID. If your project has other services reading source snapshots directly, those historic documents may retain the original wording.

This is a code + SQL migration, not verified in the live Supabase database. Run from a verified backup and test on staging if available.
