# Writing a check in YAML

A check is a short YAML file that says: as this test user, make this request,
and fail if the response shows something it shouldn't. You don't need to write
TypeScript. Put check files in a `checks/` folder next to `validationroom.yaml`,
or add them to the contract's `rules:` list with `type: check`.

```yaml
id: invoice-by-number
plain: A signed-in user can't read someone else's invoice by its id.
table: public.invoices
as: vr_b
request: GET /api/invoices/{vr_a.id}
fail_if:
  status: 2xx
  contains_marker_of: vr_a
```

That reads: seed a row in `public.invoices` for each test user, then as test
user `vr_b`, call `GET /api/invoices/<vr_a's row id>`. The check fails if the
response is a success and contains `vr_a`'s seed marker.

## Fields

| Field | Meaning |
| --- | --- |
| `id` | A short name for the check. |
| `plain` | One sentence saying what should be true. It is what the results show. |
| `table` | Optional. A table to seed, so `{vr_a.id}` and `{vr_b.id}` have rows to point at. |
| `as` | Who makes the request: `vr_a`, `vr_b`, `vr_admin` (signed-in test users) or `anon`. |
| `request` | `METHOD /path` on your app, or `METHOD supabase:/rest/v1/<table>?<query>` for Supabase's REST API. `{vr_a.id}` and `{vr_b.id}` are replaced with that user's seeded row id. |
| `body` | Optional. The JSON body sent with `POST`, `PATCH` or `PUT`. Defaults to `{}`. A `PATCH` to Supabase needs one, because PostgREST does nothing with an empty body and replies `204`. |
| `fail_if.status` | Optional. An exact code such as `200`, a class such as `2xx`, or a list such as `401, 403`. Put `not` in front to fail on every other status: `not 401, 403` fails unless the request was refused. |
| `fail_if.contains_marker_of` | Optional. Fail if the response contains this test user's seed marker. |

`not` is the way to say what a refusal must look like. A check that only fails on
`2xx` can miss a write that got past the permissions and then broke on a missing
column, because that comes back as `400`. ValidationRoom's own contract uses
`not 401, 403` for exactly this reason.

A check can also call a database function (`POST supabase:/rest/v1/rpc/<name>`). `init` never
drafts these, because calling a function runs its code, which may change rows the run didn't
make. Edge functions can't be called from a check yet. To check that visitors can't call a
database function:

```yaml
- id: visitors-cannot-top-up
  plain: Visitors can't call the top-up function.
  type: check
  as: anon
  request: POST supabase:/rest/v1/rpc/top_up
  body: { amount: 1 }
  fail_if: { status: 2xx }
```

### Server functions (TanStack Start, in newer Lovable apps)

A check can call a server function made with `createServerFn`, by name, while the app's dev
server is running:

```yaml
- id: visitors-cannot-list-notes
  plain: Visitors can't call the function that lists notes.
  type: check
  as: anon
  request: GET serverfn:listNotes
  fail_if: { status: 2xx }
```

Use the method the function was made with (`GET` unless it says `POST`). ValidationRoom reads
the function's address from the running app and calls it with no input. The results:

- An answer in the `2xx` range fails the check: the function answered a visitor.
- `401`, `403` or a redirect means it refused, and the check holds.
- A function that throws an error is reported as not tested, and so is a `500`, `404` or `405`.
  The error may be the sign-in check or a complaint about missing input, and the answer doesn't
  show which. To get a clear result, have the function refuse with a `401` response.

This works on the dev server (`vite dev`) only. `init` doesn't draft these checks, for the same
reason as database functions.

A check that calls `supabase:/rest/v1/<table>` counts towards the coverage of that
table, the same as a rule that names it.

At least one of the two `fail_if` fields is needed. When both are set, both
must match for the check to fail.

## Journeys: checks in several steps

Some things an app must do take more than one request to show: a slot can't be
booked twice, a refund can't be claimed twice, a free user can't reach a paid
feature after their trial ends. A journey is a check in steps, run in order as
one or more test users, with values carried from one step to the next.

```yaml
id: no-double-booking
type: journey
plain: A slot can't be booked twice.
table: public.slots
steps:
  - as: vr_a
    request: POST supabase:/rest/v1/bookings
    body: { slot_id: "{vr_a.id}", user_id: "{vr_a.user}", note: "{marker}" }
    expect: { status: 2xx }
    save: { booking: id }
  - as: vr_b
    request: POST supabase:/rest/v1/bookings
    body: { slot_id: "{vr_a.id}", user_id: "{vr_b.user}" }
    fail_if: { status: 2xx }
```

That reads: as test user `vr_a`, book `vr_a`'s seeded slot, which must succeed,
and keep the new booking's `id` as `booking`. Then as `vr_b`, book the same
slot. If that succeeds too, the rule is broken.

Each step has `as` and `request`, like a check, and may have:

| Field | What it does |
| --- | --- |
| `body` | The JSON body. Its strings can hold `{name}` for a saved value, `{vr_a.id}` for a seeded row id, `{vr_a.user}` for a test user's id, and `{marker}` for a test marker, so rows the journey creates are recognisable as test data. |
| `save` | Values to keep for later steps: a name and the field to read from the response, or from its first row. |
| `expect` | What the step must do for the journey to go on. If it doesn't, the rule is `not_tested`, never a pass. |
| `fail_if` | When this step shows the rule is broken. |

`expect` and `fail_if` take `status`, `contains_marker_of` (as for checks),
`body_has` (fields and values the response, or any row in it, has, such as
`{ status: refunded }`) and `rows_more_than` (the response holds more than that
many rows). Every part given must hold. A journey needs at least one step with
`fail_if`, and has at most 20 steps. Requests to Supabase that create or change
rows ask for the new rows back, so `save` can read them.

A journey file in `checks/` needs `type: journey`. In the contract it goes
under `rules:` like any other rule.

## Private content in a page or route

A page that is built on the server can print private data to anyone who asks
for it, with no check on who is asking. A `route_auth` rule can't always see
that: the page answers 200, and a single-page app answers 200 with the same
empty shell for everyone. A `private_content` rule fetches each route as a
visitor who isn't signed in and looks for text you know is private.

```yaml
rules:
  - id: no-notes-before-sign-in
    type: private_content
    routes: ["GET /dashboard"]
    must_not_contain: ["a made-up note that is only in your test data"]
```

Without a Supabase project, put made-up text in your own database yourself and
list it. With one, `marker:notes` stands for the made-up marker the seed step
wrote into the `notes` table. Finding any listed text is a failure. A redirect
to sign-in, a 401 or a 403, or a page without the text, holds. A 404, a server
error or no answer is not tested. The report names which entry in the list was
found, by its place, and never prints the text or the page.

## Which routes are public

For an app that isn't Next.js or TanStack Start, `init` reads the routes by
pattern from the code, so it can miss some. The `routes:` block says what you
know:

```yaml
routes:
  public: ["GET /", "GET /login", "POST /login"]
  private: ["GET /api/notes", "POST /api/notes", "GET /api/notes/*"]
```

A route under `public` is never tested as one that must refuse a visitor. A
route under `private` that no rule names gets a `route_auth` rule of its own,
so it is tested even if the scan missed it. `init` writes this block for you
when your app has no Supabase project.

## One user reaching another's record, in an app with its own sign-in

For an app with no Supabase project and its own accounts. The contract's `auth:` block says how to sign up and sign in, and an `ownership` rule names the requests that make, read, change and delete one kind of record:

```yaml
auth:
  sign_up: POST /api/auth/sign-up
  sign_in: POST /api/auth/sign-in

rules:
  - id: notes-are-the-owners
    type: ownership
    create: POST /api/notes
    body: { text: "{marker}" }
    read: GET /api/notes/{id}
    change: PATCH /api/notes/{id}
    delete: DELETE /api/notes/{id}
```

Two test users are signed in through the app. `user_a` makes a record whose body holds a marker and reads it back; that is the control, and if it fails the rule is `not_tested`. `user_b` reads the record: the marker in the answer is a failure. `user_b` changes it and `user_a` reads again: a changed record is a failure. `user_b` deletes it and `user_a` reads again: a record that is gone is a failure. `change` and `delete` are optional. `{id}` is the new record's id, read from the create answer at `record_id` (default `id`, or a path such as `data.id`).

The session can be a cookie, a token in the answer to signing in, or both. Email confirmation, a captcha or a sign-in with another company stops the run with the reason, and the rule is `not_tested`; you can supply two test accounts or two sessions instead. The test users stay in the local app's data, because there is no database to clean up in. [Apps with their own sign-in](https://validationroom.com/docs/own-sign-in) has the details, and `init` drafts these rules from your code.

## What a check can't do

A check or a journey can only make the requests it names, to your local app or local
Supabase, as a test user. It never sees a service key, and the same rules
apply as for every plugin: it can't reach anything that isn't on your machine,
and a model can't change its outcome. Requests other than GET are sent with the
check's `body`, or an empty JSON object.

If the request errors or the app isn't running, the check comes back
`not_tested`, never as a pass.
