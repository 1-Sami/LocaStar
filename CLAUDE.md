# LocaStar

A map of things to actually go and do — courts, trails, slopes, festivals —
described by the people who have been there. Native app for iOS and Android.

## Layout

pnpm workspace. Four places code lives, and the split matters:

| Path | What belongs here |
|---|---|
| `apps/mobile/src/app/` | Screens. File-based routes (Expo Router). |
| `apps/mobile/src/components/` | Shared UI. |
| `apps/web/src/pages/` | The website. Astro, file-based routes, server-rendered on Cloudflare. |
| `packages/shared/src/api/` | **Every Supabase query.** Screens call these, never `supabase.from(...)` directly. |
| `supabase/migrations/` | Schema and RLS, numbered `NNNN_name.sql`. |
| `supabase/functions/_shared/email/` | **The one email layout.** Plain `.mjs` so Deno and Node can both import it. |
| `supabase/templates/` | **Generated — never hand-edit.** `npm run emails` writes these from the layout above. |
| `apps/mobile/scripts/` | Node build tooling — not app code. |
| `tools/` | One-off data tooling, e.g. the OpenStreetMap importer. Never shipped. |

`packages/shared` has no React and no DOM. It targets ES2020, so `console` is
not available there. Both the app and the website import from it, so a change
there lands in two products — including the legal text, which is deliberately
stored once so the copy Apple reviewed cannot drift from the copy on the site.

## Commands

```
npm run typecheck        # all three workspaces — run this after every change
npm run lint             # ESLint via expo lint (apps/mobile only)
npm run emails           # regenerate supabase/templates/ from the shared layout
cd apps/mobile && npm run release                  # bump APP_RELEASE + publish OTA
cd apps/mobile && npm run release -- "what you fixed"
cd apps/web && npm run deploy                # astro build + wrangler deploy
```

## The one thing that catches everyone

**`git push` updates neither the website nor the app.** There are four
pipelines from the same source, and pushing drives none of them:

- `git push` → GitHub only. Nothing deploys.
- `cd apps/web && npm run deploy` → the Astro site
- `npm run release` → EAS publishes a JS bundle to phones
- **Pasting into the Supabase dashboard** → the auth emails. Nothing in this
  repo automates this one, and nothing ever can.

**There is one Worker.** `locastar.se` resolves to `locastar-web`, defined in
`apps/web/wrangler.jsonc`, which serves `apps/web/` including everything in
`apps/web/public/`.

The older `locastar` Worker — the prerendered Expo export from
`apps/mobile/dist` — was kept unrouted for a month as a rollback and
**deleted on 2026-09-03**, along with the root `wrangler.jsonc` that defined
it. The rollback it protected had stopped being real: going back would have
lost the Swedish pages, the sitemap, the account area and the moderation
tooling. `apps/mobile/scripts/build-web.mjs` still exists and still builds
that export, but nothing deploys it any more.

This file has twice said something about the website that was true when
written and quietly stopped being true. If a change to `apps/web` is not
showing up, check that it was deployed before concluding anything else.

This file used to say pushing rebuilt the website, and that cost an afternoon:
three files added during the day were live in the repo, absent from the site,
and nobody had reason to look. `/legal/delete-account` 404'd while Google Play
was waiting for it, and `apple-app-site-association` 404'd too — which would
have made iOS universal links fail silently long after the app shipped.

A fix that is committed and pushed can be absent from the website, the app
*and* the inbox. Say which of the four you actually did.

**Over-the-air updates only replace JavaScript and assets.** Anything that adds
a *native module* needs a new binary — and publishing JS that imports a native
module the installed app lacks **crashes it on launch**, which then blocks every
further OTA until everyone reinstalls. Check `apps/mobile/package.json` before
importing anything new.

Three version strings, deliberately separate:

- `APP_RELEASE` in `src/constants/release.ts` is what users see and moves once
  per OTA. `npm run release` handles it.
- `app.json`'s `version` is the store name (Android versionName, iOS
  CFBundleShortVersionString). Set it to the current `APP_RELEASE` before a store
  build so Play and the App Store show the same number users see. It only
  takes effect in the next binary, so it lags between builds; that is fine.
- `runtimeVersion` is **pinned to a literal** in `app.json`. It used to be
  `policy: appVersion`, which tied it to `version`: bumping the store name
  would have stranded every install. Pinned on 2026-11-24 to `"1.0.51"`, the
  value every live build already had. **Only change it when a build adds or
  changes native code**, and accept that installs on the old runtime stop
  receiving updates until they get the new binary.
- **It is `"1.0.53"` since 2026-12-24** (Android versionCode 12, iOS build 7,
  both store 1.3.48, live 2026-12-24), for the Expo SDK 58 upgrade (React
  Native 0.88, Xcode 27, which Apple requires for uploads from April 2027)
  and `expo-store-review`. Installs still on 1.0.52 (Android versionCode 11,
  iOS 1.3.27 build 4) or 1.0.51 **get no over-the-air update published from
  here on.** That is intended: this JS imports modules those binaries lack
  and would crash them on launch.
- **Test a new binary by installing it over the store app, never fresh.**
  Under pnpm, an upgrade install drew every Ionicons icon blank
  (expo/expo#54134) while a fresh install looked perfect; see
  `apps/mobile/assets/fonts/README.md`.

**`APP_RELEASE` counts, it does not judge.** The last number runs all the way
to 99 before the middle one moves: 1.3.98, 1.3.99, **1.4.0**. There is no
patch/minor/major choice any more, and the script refuses one — v1.2.0 became
v1.3.0 a day later purely because the change felt like a feature, which is not
what these digits are for.

## Feedback needs an account again

Google Play granted production access on **2026-11-26**. For the closed test
only, feedback could be sent signed out (migration `0155`), because testers who
never signed up had no way to say why. That is now undone in both places:
`anonymous_feedback` in `app_flags` is **off**, and the signed-out Profile
screen no longer shows Send feedback. The database is what enforces it — a
signed-out `submit_feedback` call answers "Sign in to send feedback", proven
with a rollback probe the same day.

Feedback is stored with nothing identifying on it, so the login *is* the spam
defence. Don't turn the flag back on without a replacement for that.

## Working on the database

Migrations are applied through the Supabase MCP tools and committed to
`supabase/migrations/`. The project is live with real user data — treat every
row as someone's.

**Applying and committing are two separate acts and nothing links them.** The
MCP tool records a migration in the database's own table; writing the `.sql`
into `supabase/migrations/` is a manual step afterwards, and skipping it raises
no error anywhere. Six migrations went unwritten that way between 2 August and
24 September and were only found on 2026-10-06 by comparing the two lists —
including two security fixes, so a rebuild from the repo would have silently
reopened both holes. They are now `0076a`, `0118a`, `0120a`, `0121a`, `0129a`
and `0149a`, reconstructed from `supabase_migrations.schema_migrations`, which
stores every statement it ran.

After applying anything, check the two agree:

```sql
select name from supabase_migrations.schema_migrations order by version;
```

```
ls supabase/migrations/ | sed 's/^[0-9]*[a-z]\?_//; s/\.sql$//' | sort
```

Two pairs differ in name only and are the same migration — don't "fix" them:
`business_claims_verification` is `0012_business_claims.sql`, and
`last_day_reminders_v2` is `0100_last_day_reminders.sql`.

A number may take a letter — `0094a`, `0118a` — when a migration has to slot
between two that already exist.

**Verify permission changes with a self-rolling-back probe, not by reading the
policy.** Set `request.jwt.claims`, `set local role authenticated`, do the
thing, then `raise exception` to roll it all back. This has repeatedly found
what reading could not:

- a `BEFORE UPDATE` trigger that silently reverts a permitted write and reports
  success — the API returns 200 and nothing changed
- a second *permissive* policy ORing with the one being tightened, making the
  restriction decorative
- an anonymous caller taking a branch meant for internal contexts, because
  `auth.uid()` is null for both

Also: adding a column can silently break a SQL function that has a parameter of
the same name — the column wins, with no error. See migration `0077`.

**A new table needs its own `GRANT` from 2026-10-30.** Supabase stops
auto-granting Data API access to tables created in `public` on that date.
Existing tables keep what they have, so nothing in the live project changes —
but a `create table` migration written from now on has to say who may reach it,
or PostgREST answers `permission denied` for a table whose RLS reads perfectly:

```sql
grant select on public.new_table to anon;
grant select, insert, update, delete on public.new_table to authenticated, service_role;
```

**Do not aim that template at `profiles`.** Table-level `select` was revoked
there deliberately in `0066` and replaced by a column list — that list is the
only thing keeping `notification_preferences` private, and a blanket
`grant select` silently un-hides it. Bookkeeping tables want the opposite:
`location_city_corrections` and the `location_*_backfill` pair grant nothing to
`anon` or `authenticated`, which is why `0133`, `0137` and `0139` each end in a
`revoke`.

Twenty of the twenty-two migrations that create tables predate this and carry
no grant, relying on the old automatic behaviour. Replaying
`supabase/migrations/` into a fresh project will therefore rebuild the whole
schema with no API access to any of it.

Credentials belong in the Supabase dashboard only. `supabase/config.toml` is
committed.

## Expo

Read the exact versioned docs at https://docs.expo.dev/versions/v58.0.0/ before
writing code against an Expo API. This SDK has moved a lot, and expo-router 58
vendors its own react-navigation fork — hooks you expect from
`@react-navigation/native` may not be exported.

On iOS 26+, expo-router 58 makes any header without a background of its own
transparent (Liquid Glass), so every pushed screen slid under the status bar.
`enableLegacyHeaderAppearance()` in `src/app/_layout.tsx` keeps the old opaque
header. It is deprecated; the replacement is `headerTransparent: false` plus a
background on the Stack, and the header must be re-checked on an iPhone when
it goes.

New dependencies and `app.json` edits need the dev server fully restarted, not
reloaded.

## House style

Comments explain *why*, especially where the obvious approach is wrong or a
trap was hit. Match the density of the surrounding file. Don't leave a comment
stranded from the code it describes when inserting nearby.
