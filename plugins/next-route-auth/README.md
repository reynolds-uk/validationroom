# @validationroom/plugin-next-route-auth

ValidationRoom plugins for an app's API routes, in Next.js and TanStack Start apps: routes refuse requests without a session (`route_auth`), don't hand one user another's record (`route_isolation`), and webhook routes refuse a request with no signature or a wrong one (`webhook_signature`).

Part of [ValidationRoom](https://validationroom.com), which tests that an app's data access rules actually work. Start with `npx validationroom start`, then `npx validationroom`, in your app's folder; the [quickstart](https://validationroom.com/docs) has the details.

Apache-2.0.
