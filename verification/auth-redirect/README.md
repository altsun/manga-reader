# Auth response redirect verification

Run `node --test tests/auth-redirect.test.mjs` on Node 24 (also in `pnpm test`).

Property: every browser redirect emitted by Google callback or logout has a
path-only Location resolved against the original browser request
([RFC 9110 §10.2.2](https://www.rfc-editor.org/rfc/rfc9110.html#section-10.2.2)).
The response never copies a server-observed authority into Location.
OAuth's registered callback URI, token-exchange endpoint, session behavior,
logout origin check, and redirect HTTP statuses are unchanged.

Method: bounded execution of the actual route handlers with fixture cookies
and local synthetic OAuth responses; four server origins × ten return-path
values × six callback outcomes, plus eight logout cases. The negative control
restores the old absolute response construction and must fail the property.

Result: 240 callback cases, eight logout cases and one negative control passed.
This is not a live Google sign-in, hosted Vercel/browser check, or Snyk rescan.
It does not alter or certify how the hosting provider supplies req.url or how
Google validates registered callbacks.
