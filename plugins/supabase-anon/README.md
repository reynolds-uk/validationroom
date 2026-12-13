# @validationroom/plugin-supabase-anon

ValidationRoom plugin: checks what anonymous visitors can read through Supabase. It handles `private` rules, which can name tables and views; with `signed_in: true` signed-in test users must not read them either.

Part of [ValidationRoom](https://validationroom.com), which tests that an app's data access rules actually work. Start with `npx validationroom start`, then `npx validationroom`, in your app's folder; the [quickstart](https://validationroom.com/docs) has the details.

Apache-2.0.
