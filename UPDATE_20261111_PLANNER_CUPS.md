# SoftCreation SPGS — November 11 Production Control & Ubuntu Brave CUPS update

Baseline: user-uploaded `SoftCreation_SPGS_Shared_Packing_Dispatch_Fix_20261110(1).zip`.

## Changes
- Production Control: four color-coded planner statistics with distinct descriptions linking open SO, assigned PR, outstanding demand, and pipeline to the Build a production request table. No quantities/formulas altered.
- Existing USB receipt dispatch module: success notice distinguishes the *opening of a print dialog* from a confirmed printed receipt.
- New `js/65-ubuntu-cups-receipts.js`: opt-in Ubuntu/Brave print-dialog receipt provider using the existing `printDispatchReceiptV1127` hook, plus a test print and manual reprint of recent dispatches. It does not replace the dispatch function or mutate any order records.
- Existing WebUSB option remains enabled when CUPS mode is off.

## Use on Ubuntu
1. Install the Gprinter in Ubuntu Settings → Printers (verify `lpstat -p -d`). Make sure a plain browser test prints first.
2. Deploy the full ZIP, refresh Brave with Ctrl+Shift+R, open SPGS → Printers → USB.
3. Under Ubuntu/Brave CUPS, select **Test Ubuntu Print**, choose the installed Gprinter in the browser dialog, set 80mm paper and print.
4. Only if the test works, tick **Use Ubuntu CUPS for future dispatch receipts** on that computer. After a successful new dispatch lock, the app will ask you to confirm the factory and delivery copies through the browser print dialog.
5. **Print Selected Receipt** deliberately reprints two clearly marked REPRINT copies.

## Limitations / cautions
- This DOES NOT open USB devices directly or bypass Brave Snap WebUSB restrictions. CUPS must be configured by the operating system.
- Browser print dialogs are not automatic silent ESC/POS: cutter commands and page sizing depend on CUPS driver, printer settings and paper definition.
- `window.print()` cannot certify that paper physically printed.
- Avoid printing again after a submitted dispatch until you confirm a receipt is actually required.
- Full JS syntax and ZIP structure checked, but printing on user's Ubuntu hardware and live Supabase flow have not been tested.
