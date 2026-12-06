# Manga Reader — Plan

**English** · [Tiếng Việt](PLAN.vi.md)

This is an architecture and roadmap sketch, not a list of current features. See the [README](README.md) for setup.

## Design choices

| Area | Choice |
|---|---|
| Hosting | Vercel (Next.js App Router, TypeScript, Tailwind) |
| Scale | Personal use |
| Google accounts | Separate OAuth clients for sign-in and a dedicated Drive library |
| Uploads | Owner only (one email on the allowlist) |
| Reading | Continuous vertical scrolling within a chapter |
| Metadata | Drive folder structure and `index.json` |

## Architecture sketch

The admin asks the application for a resumable upload session, uploads images directly to
Drive with PUT, and then commits catalog changes. The reader loads pages from Next.js
and fetches images through `/api/image/[id]`, a cached proxy for Drive.

## Drive layout

```
MangaReader/                 (root folder; its ID is set in DRIVE_ROOT_FOLDER_ID)
  index.json                 (manga, chapters, and page file IDs)
  <manga-slug>/
    cover.webp
    <chapter-001>/
      001.webp 002.webp ...
```

### Proposed index.json

```json
{
  "version": 1,
  "updatedAt": "2026-09-27T00:00:00Z",
  "mangas": [{
    "slug": "ten-truyen",
    "title": "Tên truyện",
    "description": "",
    "genres": [],
    "coverFileId": "…",
    "folderId": "…",
    "chapters": [{
      "slug": "chapter-001",
      "number": 1,
      "title": "",
      "folderId": "…",
      "createdAt": "…",
      "pages": [{ "id": "…", "w": 800, "h": 1200 }]
    }]
  }]
}
```

Store `w/h` to reserve space for lazy-loaded images and avoid layout shifts.

## Environment variables

Use [the environment template](.env.example) for the exact list. The original sketch covers
`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`, `DRIVE_ROOT_FOLDER_ID`,
`AUTH_SECRET` for signing cookies, and `ADMIN_EMAIL` for access to `/admin`.

## Roadmap sketch

### 0. Setup

- Enable Google Drive API in a Google Cloud project.
- Use separate OAuth clients and configure their intended audiences.
- Use the `drive.file` scope for Drive and `openid`, `userinfo.email`, and `userinfo.profile` for sign-in.
- Register the exact sign-in callback URI, such as `http://localhost:3000/api/auth/callback/google`.
- Connect GitHub to Vercel if deploying there.

### 1. Reader

- Next.js, Tailwind, and ESLint.
- Refresh the Drive access token and read and write `index.json`.
- Cache the image proxy; render the catalog, title, and chapter pages.
- Lazy-load images, preload the next chapter, and keep local reading progress.

### 2. Administration and uploads

- Google OAuth sign-in with HMAC-signed cookies and an `ADMIN_EMAIL` allowlist.
- Create and edit titles, descriptions, and covers.
- Sort image or ZIP uploads naturally, resize to 1600 px, convert to WebP, upload with progress and retries, and commit the index.
- Remove or replace chapters while keeping chapter order.

### 3. Future ideas

- Reader appearance and width controls.
- Genre filters and richer search.
- PWA.

## Risks and notes

- The app's `drive.file` scope does not automatically make files dropped manually into Drive visible; upload through admin.
- Use authorized storage and keep backups separate. Never commit catalog exports or real content.
- Multiple server processes can race on writes to `index.json`. Keep the single-admin usage model in mind and follow the [write limitations](README.md#write-limitations).
