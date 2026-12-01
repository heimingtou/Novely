# Historical source snapshot — do not execute

`20261130-main-schema-snapshot.sql` preserves the exact bytes of
`database/schema.sql` at main commit
`9a5aeea4086e829482717de337a43c17e43a9378` for PC01 review.

The inherited BE02.1 header describes a 19-table target, but this snapshot's body
contains 21 tables and no counter functions/triggers or supporting indexes. Its
split/duplicate FK definitions are context output, not executable migration DDL.
Local rollback-only diagnostics confirm duplicate constraint error42710 and,
after renaming that duplicate in a diagnostic copy only, invalid FK error42830.
Preserving this snapshot does not assert that it matches any live database.

The canonical empty-database target remains `../schema.sql`: the reviewed BE01
19-table blueprint plus nullable `genres.description` from main. Existing
21-table databases use the migration/runbook flow, never this target file.
Cloud application of `20261130_01_add_genre_description.sql`, its runtime grants
and strict admission compatibility require separate review; PC01 applies none.
