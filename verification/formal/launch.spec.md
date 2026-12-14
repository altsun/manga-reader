# Formal verification: translator launch and popup fallback

`check-launch.mjs` is an executable, exhaustive finite-state model of the browser-side
handoff from the admin manga page to Manga Translator. It covers the behavior added
when a browser or extension blocks `window.open` even though the ticket API still works.

## Reproduce

```powershell
node --version
pnpm verify:formal
```

The command runs both the one-time transfer authorization model and this launch model.
This model prints JSON with explored states/transitions, reachable terminal outcomes,
the number of code-conformance scenarios, and `"verdict": "PASS"`. A violated invariant
throws with the failing transition.

## Explicit specification

For one invocation of `launchTransfer`:

1. The popup attempt is synchronous. If the browser opens a tab, its opener is cleared
   before any asynchronous ticket request is awaited.
2. A blocked popup (`null`), a thrown `window.open`, or a popup that closes while the
   request is pending must not abort the ticket request and must not show a "popup
   blocked" alert.
3. After a successful ticket response containing a non-empty URL, exactly one destination
   navigates to that URL:
   - the popup if it is still open;
   - otherwise the current tab.
4. After a failed ticket request, neither destination navigates, an open popup is
   closed, and the current tab dispatches one alert with the request error message (or
   the caller-provided fallback when no message exists).
5. A pending invocation remains busy; completion clears busy in the component wrapper.
6. A live popup never receives the URL after the current tab (or vice versa).

## Model

The model's state records:

- `phase`: `idle`, `pending`, or `done`;
- `popup`: `none`, `open`, `closed`, or `navigated`;
- `self`: `reader` or `translator`;
- `popupTarget`: `null` or the returned ticket URL;
- `alert`: `null`, the fallback error, or the service error;
- `openerCleared`, `busy`, and the number of ticket requests.

The transition relation enumerates every action available in each phase:

1. `click(popupOutcome)` for `opened`, `blocked`, and `throws`.
2. `close_popup()` while the request is pending and a popup is open.
3. `ticket_success()` and `ticket_failure(message)` while pending.

The model uses only the finite distinctions that affect behavior: whether a popup exists
and remains open, whether the response succeeds, and whether an error has a message.

## Checked invariants and reachability

The exhaustive search asserts:

1. A ticket request starts once per click and only while idle; clicks on completed
   launches have no transition.
2. Popup handles are isolated synchronously whenever a popup opens, before the request
   awaits a response.
3. A pending request is busy, keeps both destinations on the reader, and shows no alert.
4. Successful ticket issuance navigates exactly one destination, never both:
   - live popup → popup navigates, current tab stays;
   - blocked/throwing popup → current tab navigates once;
   - popup closed before response → current tab navigates once.
5. Failed ticket issuance never navigates, closes an open popup, leaves no open popup,
   keeps the current tab, and alerts with the known message.
6. No popup-blocked alert exists on the success paths.
7. Every legal terminal state is one of the required reachable outcomes, including
   `self-navigation:closed` after a popup is closed while the ticket request is pending.
8. The exported `transferNavigationTarget` agrees with the model for both Boolean inputs
   (its full input domain).
9. The real `launchTransfer` implementation, loaded from TypeScript, matches the model's
   outcomes for every combination of popup outcome (`opened`, `blocked`, `throws`),
   early popup closure where applicable, and ticket result (success, service error,
   non-`Error` rejection).

## Code correspondence

- `src/lib/client/transfer-launch.ts` is the browser orchestration. It opens `about:blank`
  synchronously, clears `opener`, catches `window.open` and popup-preparation failures,
  awaits `requestTicket`, closes a live popup on request failure, and uses
  `transferNavigationTarget(!popup.closed)` to pick popup versus current-tab navigation.
- `src/app/admin/manga/[slug]/TransferButton.tsx` supplies the authenticated
  `/api/admin/transfer-ticket` request and the busy-state wrapper around `launchTransfer`.
- `verification/formal/check-launch.mjs` models the orchestration and executes the real
  TypeScript module against deterministic browser fakes for the code-correspondence
  scenarios.

## Tool, assumptions, result, and unverified behavior

- Tool: plain Node.js executable exhaustive model checker
  `verification/formal/check-launch.mjs` (no solver dependency).
- Result: `"verdict": "PASS"` when run with the repository's pinned Node.js.
- Assumptions:
  - The browser's `window.open` follows the modeled trichotomy: returns a live handle,
    returns `null`, or throws.
  - Once the ticket response returns, checking `popup.closed` and calling
    `popup.location.replace` happen in one JavaScript turn; a valid returned URL is
    accepted by `window.location.assign`.
  - The current page provides standard `window.open`, `window.alert`, `window.location`,
    `WindowProxy.closed`, `location.replace`, and `close`.
  - The server ticket route is covered by the separate authorization model and tests;
    this model begins after a valid request URL exists and treats the request as an
    abstract promise.
- Not formally verified here: Chromium/Chrome extension internals, browser policy
  enforcement, actual network/fetch failure modes, React event wiring or rendering, DOM
  state transitions, TypeScript-to-JavaScript compilation, Vercel deployment behavior,
  and accessibility/visual layout. These remain outside the model and are only checked
  by tests, lint, type checking, build, or manual browser testing where applicable.
