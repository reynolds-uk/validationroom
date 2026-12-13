# @validationroom/plugin-supabase-isolation

ValidationRoom plugins: each user can only read, change and delete their own rows (`isolation`), and users can't change protected columns on their own rows, such as their role or plan (`protected_columns`).

Part of [ValidationRoom](https://validationroom.com), which tests that an app's data access rules actually work. Start with `npx validationroom start`, then `npx validationroom`, in your app's folder; the [quickstart](https://validationroom.com/docs) has the details.

Apache-2.0.
