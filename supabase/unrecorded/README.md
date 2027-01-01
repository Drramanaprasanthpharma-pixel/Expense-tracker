# SQL that is not in the remote migration history

Moved out of `supabase/migrations/` so that no tool runs it automatically. Do not run it against production without checking the live schema first.

- `202612260001`, `202612260002`, `202612280001`: same SQL (ignoring comments and transaction lines) as recorded versions `20261226123852`, `20261226123908`, `20261230052349`.
- `20261226130000`, `20261226130100`, `20261226200000`, `202612300001`, `202612300002`, `202701010001`, `202701010002`: no identical record. The live structure they affected is captured in `20261217000000_baseline.sql` and `20261230104010_reconcile_live_schema.sql`, built from a live schema export.
