# Manga Reader

[![GitHub Sponsors](https://img.shields.io/badge/Sponsor-GitHub%20Sponsors-ea4aaa?logo=githubsponsors&logoColor=white)](https://github.com/sponsors/altsun)

[Support this project on GitHub Sponsors](https://github.com/sponsors/altsun)

**English** · [Tiếng Việt](README.vi.md)

A self-hosted manga reader using Next.js and Google Drive. This repository contains source code and original demo images, not a manga library, user records, or credentials. See the [architecture plan](PLAN.md) and [license and content scope](#license-and-content).

New contributors: start with the [offline contributor quickstart](CONTRIBUTING.md) — it runs without Drive, Neon, OAuth, or an account.

## Run locally

1. Run `pnpm install --frozen-lockfile`, then `pnpm dev`, and open http://localhost:3000.
   Without Drive configured, the home page displays a setup message. Demo stories are not loaded automatically.
2. To try uploading and reading pages, set up a test Drive library that you are authorized to manage.
   Copy `.env.example` to `.env.local`, fill in your own OAuth details, and set
   `DRIVE_ROOT_FOLDER_ID` to the root folder ID the application can access.
   Generate `AUTH_SECRET` using the command in `.env.example`, then restart the app.
3. Open **/admin** and sign in with the email set in `ADMIN_EMAIL`. Create a fictional title and
   upload the two PNGs in the [demo guide](examples/demo/README.md) into one chapter.
   You do not need an existing library or a crawler to try the reader.

## Interface language

Use **Interface** in the header to switch between Vietnamese and English. The browser remembers your choice locally. This does not change chapter language, story titles, reading progress, or URLs.

## How it works

- The `index.json` in the Drive library lists manga, chapters, and image IDs.
- Uploading: the browser converts images to WebP (maximum width 1600 px, with overly tall images split),
  requests a session from `/api/admin/upload-session`, and sends the images directly to Drive using PUT.
- Reading: images go through `/api/image/[id]` and are cached by Vercel's CDN.
- Deleting a manga or chapter moves its folder to the Drive trash; it can be restored within 30 days.

## Alternate titles and search

When creating or editing a title in the admin interface, enter one alternate title per line in **Tên khác**.
Home-page search checks both primary and alternate titles, ignoring accents and case.
Existing titles do not require a data migration.

## Import from MangaDex

Only import content you have permission to store and distribute. API access does not grant a license to the content.

On the title's admin page, paste a `https://mangadex.org/title/<uuid>/...` link into
**Crawl từ web khác** (import from another site), select English (default) or Vietnamese, then list
and choose chapters. The source link remembers the selected language.
The importer uses the public MangaDex API, filters by `en` or `vi`, follows pagination, and does
not require MangaDex sign-in. Chapters hosted elsewhere, missing images, or without a chapter
number are not listed. If several translations share a chapter number, the interface shows only
the first, preferring the more recent release. Rate limiting is reported for a later retry.
Vietnamese is not available for every title.

## Multiple languages for one title

- Select Vietnamese or English before uploading a chapter or folder.
- Each chapter number and language pair is stored separately. Re-uploading replaces only that edition.
- The title page lets readers choose a language. Readers can switch editions of a chapter; previous/next navigation and progress are tracked separately by language.
- Import source links are saved separately for each language.
- Existing chapters keep their images and URLs and are marked **Chưa xác định** (unspecified).
  Assign a language per chapter or to all unspecified chapters in admin. If a chapter number
  already exists in the target language, the app refuses the change rather than overwriting it.

Checks: `pnpm test`, `pnpm exec tsc --noEmit`, and `pnpm lint`.

## Write limitations

Use one browser for administration: its tabs share a write lock, and each server process queues index edits.
Do not make simultaneous changes from different devices or run migration scripts during admin writes.
Drive's `index.json` does not offer a cross-process transaction, so a later write can overwrite an earlier one.
Old files or folders are moved to the trash only after the index is saved. On cleanup failure, the server
logs the error and the file remains on Drive but is no longer listed in the catalog.

## Transfer to Manga Translator

- Run `migrations/002_transfer.sql` on Neon and set `DATABASE_URL` plus `MANGA_TRANSLATOR_URL`
  (the static translator URL, preserving any subdirectory path).
- Administrators see per-language project buttons and a **Translate this chapter** button in manga
  management only; public reader views do not expose them.
- Each launch code is random, stored only as a hash, single-use, and expires after two minutes.
  Redemption creates a session scoped to the selected manga/language (and chapter, when launched
  from a chapter row), expiring after 15 idle minutes and at most 60 minutes after creation.
- Transfer APIs return CORS only to the exact configured translator origin, authenticate with an
  in-memory bearer token, never accept cross-site admin cookies, and expose neither a public catalog
  listing nor a generic URL proxy. Defaults are 10 codes/minute, 500 manifest requests/session, and
  5000 images/session.
- The flow is one-way: images are copied into a translator project and the reader does not learn
  translation progress. Without Neon or the translator URL, the transfer buttons are disabled and
  existing reading/upload behavior is unchanged.

Formal verification of the one-time authorization protocol and browser launch fallback:

```bash
pnpm verify:formal
```

The finite-state models check single use, immutable scope, origin/CORS gating, expiry, quotas,
revocation, and stopping behavior. Specification, code mapping, assumptions, and unverified
boundaries are in `verification/formal/transfer.spec.md`. The browser launch model checks
popup isolation and the same-tab fallback when popups are blocked or closed; its specification
is in `verification/formal/launch.spec.md`.

## Deploy to Vercel

Readers who sign in to the same Google account on each device can sync their latest chapter through
Neon Postgres. Progress is separate for each account, title, and language. **Đọc tiếp** (continue reading)
refreshes when the title opens or its tab is revisited. Without Neon or sign-in, progress stays on the device.
Administrative access is assigned through `ADMIN_EMAIL`.

In a Google Cloud project you manage, create a **Web application** OAuth client. Add the site's exact
`/api/auth/callback/google` URL, plus `http://localhost:3000/api/auth/callback/google` for local use.
To let readers outside the test user list sign in, configure Google Auth Platform for an **External**
audience and publish it to **In production**.

Set `GOOGLE_LOGIN_CLIENT_ID` and `GOOGLE_LOGIN_CLIENT_SECRET` to that client, and set `ADMIN_EMAIL`
to the deployment's administrator. Use separate Drive OAuth settings and a root folder for this deployment;
do not reuse another project's token or library. Previously synced progress stays with the old account
if you switch accounts.

1. Push your repository to GitHub and import it into Vercel.
2. Create a [Neon Postgres](https://neon.com/docs/connect/connect-from-any-app) database. Run the
   [reading progress SQL](migrations/001_reading_progress.sql) in Neon's SQL Editor for each app branch.
3. Add the settings from `.env.example` under Project Settings → Environment Variables.
   Set `DATABASE_URL` to the connection string for each environment. Use a separate Neon branch for
   Preview. For local use, put these variables in `.env.local`.
4. Add `https://<domain>.vercel.app/api/auth/callback/google` to **Authorized redirect URIs**
   and `https://<domain>.vercel.app` to **Authorized JavaScript origins** for the OAuth client.

See also [publication readiness](docs/open-source-readiness.md) and the [catalog experiment](experiments/catalog/README.md).

## Contributors

[![Repository contributors](https://contrib.rocks/image?repo=altsun/manga-reader)](https://github.com/altsun/manga-reader/graphs/contributors)

Thanks to the external contributors who have made improvements to this project:

- [@SaltGardenia](https://github.com/SaltGardenia) — ChapterNav navigation and language contract tests ([#73](https://github.com/altsun/manga-reader/pull/73)).
- [@EvenFuzzball70](https://github.com/EvenFuzzball70) — localized LanguageSelect options and callback tests ([#75](https://github.com/altsun/manga-reader/pull/75)).

## License and content

The [source code is MIT-licensed](LICENSE), as are the two original illustrations in `examples/demo/`.
The current logo is included with the repository owner's permission. This does not grant permission
to use the name, logo, or branding for other purposes. The license does not grant rights to manga,
translations, covers, other third-party assets, or content uploaded to a deployment.
