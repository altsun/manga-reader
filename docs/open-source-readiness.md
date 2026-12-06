# Open-source publication boundaries

**English** · [Tiếng Việt](open-source-readiness.vi.md)

- MIT covers the source code and the two original demo pages. The current logo is retained unchanged
  with the owner's permission. The embedded provenance stays with the branding asset, not the demo.
  This does not grant rights to the Drive library, real catalog, manga or translations, reading progress,
  OAuth accounts, user data, or hosted services.
- The demo pages are outside `public/`. Upload them manually to a test Drive folder you control.
  Do not import production data.
- Visibility has not changed. Before publication, review history, PRs, refs, Actions logs and artifacts,
  other asset versions where applicable, and organizational references in history. This cleanup does
  not delete history or change Drive access.
- Preview should use separate OAuth clients, Drive storage, and a database. Publishing the source does
  not require changing the accessibility of the hosted deployment.

## Asset verification

The two demo PNGs were checked in full: valid signature, only IHDR/IDAT/IEND chunks, valid CRCs,
8-bit RGB, no interlacing or metadata chunks, and the declared number of decompressed rows and pixels.
The two 384×512 pages differ and exist only under `examples/demo/`. The Git blob IDs for
`public/logo.png` and `src/app/icon.png` match the base branch exactly. Both a changed CRC and an
inserted text chunk with a valid CRC were rejected by the checker.

This bounded check covers the cleanup's image data and paths. It does not prove historical image
rights, Next.js build success, upload behavior on Drive, or that the entire repository is safe to publish.
