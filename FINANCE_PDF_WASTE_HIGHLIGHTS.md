# Finance PDF enhancement

Changed only js/60-finance-grn-register.js.

Highlighted measured JBR input area (blue), area per actual cut roll (blue), and good roll material cost (green). Added potential waste rolls, area and cost in amber.

Formula: measured JBR area (m²) = sum(JBR width in mm × processed length in metres / 1000). Per-cut-roll area = measured area / actual cut rolls. Potential unaccounted rolls = max(0, cut rolls - received GRN rolls). Potential waste m² = potential rolls × per-cut-roll m². Potential waste cost = potential m² × current admin material rate.

IMPORTANT: This is potential/unaccounted material, not certified scrap. Material cost is not double-counted. If a JBR is shared between GRNs, a report repeats shared JBR area and must not be summed across GRNs. The material rate remains current rather than historically locked. No database migration.

Test Finance > GRN > Costing PDF.
