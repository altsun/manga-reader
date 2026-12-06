# Interface language verification

**English** · [Tiếng Việt](ui-language-verification.vi.md)

The interface setting is separate from chapter language, chapter slugs and reading
progress. Server HTML and the first hydrated render use Vietnamese. The browser
then reads the interface-only localStorage key, falling back to Vietnamese for
absent/invalid values or blocked storage. A blocked write still allows switching
within the active tab. Choices persist on reload where browser storage is available.
Existing URLs and reader metadata caching do not change.

Run `node --test tests/ui-locale.test.mjs` with Node 24. This exhaustively checks
648 combinations (all eight subsets of three chapter editions, nine requested
chapter-language classes and nine stored-locale classes). The test exercises the
actual locale helpers and chapter selector, asserts stable slugs and unchanged
chapter title content, and checks storage key isolation and denied storage.
The source gate also checks the provider's server snapshot and absence of cookie
or query reads. Flipping the parsing rule for a saved English preference breaks
the matrix as a negative control.

This is a bounded verification of selection and persistence, not a browser test or
proof about all React renders. Static pre-hydration metadata, manga content, and
messages returned by the API or external services are not translated. Admin upload
and import status messages already in progress may retain the language they started
in; headings, controls and the reader switch immediately. No live Drive or Neon
connection is required.
