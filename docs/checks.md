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

A check that calls `supabase:/rest/v1/<table>` counts towards the coverage of that
table, the same as a rule that names it.

At least one of the two `fail_if` fields is needed. When both are set, both
must match for the check to fail.

## What a check can't do

A check can only make the one request it names, to your local app or local
Supabase, as a test user. It never sees a service key, and the same rules
apply as for every plugin: it can't reach anything that isn't on your machine,
and a model can't change its outcome. Requests other than GET are sent with the
check's `body`, or an empty JSON object.

If the request errors or the app isn't running, the check comes back
`not_tested`, never as a pass.
