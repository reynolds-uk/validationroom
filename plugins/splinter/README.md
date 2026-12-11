# vr/splinter

An advisory plugin that runs [Supabase's splinter](https://github.com/supabase/splinter) lints against the local database. Each lint row becomes one advisory note in the report and receipt. It cannot set a rule's outcome.

`splinter.sql` is vendored from the splinter repository and carries the PostgreSQL Licence (see `LICENSE-splinter`). It runs inside a read-only transaction with a statement timeout, so a lint cannot change the database.

The plugin is part of the first-party registry entry `vr/splinter`.
