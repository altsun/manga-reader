import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./load-ts.mjs";

const { launchTransfer, transferNavigationTarget } = loadTs(
  "src/lib/client/transfer-launch.ts",
  {},
  { Error },
);
const URL = "https://translator.example/#readerTransfer=fixture";
const COPY = {
  openingTitle: "Opening Manga Translator...",
  fallbackError: "Could not create the transfer link.",
};

function harness(openOutcome = "opened") {
  const events = [];
  const popup = {
    closed: false,
    opener: "reader",
    document: { title: "" },
    location: {
      replace(url) {
        events.push(["popup", url]);
      },
    },
    close() {
      events.push(["close"]);
      this.closed = true;
    },
  };
  const win = {
    open(url, target) {
      events.push(["open", url, target]);
      if (openOutcome === "throws") throw new Error("open failed");
      return openOutcome === "blocked" ? null : popup;
    },
    alert(message) {
      events.push(["alert", message]);
    },
    location: {
      assign(url) {
        events.push(["self", url]);
      },
    },
  };
  return { win, popup, events };
}

test("transfer destination chooses the live popup and otherwise the current tab", () => {
  assert.equal(transferNavigationTarget(true), "popup");
  assert.equal(transferNavigationTarget(false), "self");
});

test("launchTransfer navigates the current tab when popups are blocked or throw", async () => {
  for (const outcome of ["blocked", "throws"]) {
    const h = harness(outcome);
    await launchTransfer(h.win, async () => URL, COPY);
    assert.deepEqual(h.events, [
      ["open", "about:blank", "_blank"],
      ["self", URL],
    ]);
  }
});

test("launchTransfer uses the current tab if the popup closes while the ticket loads", async () => {
  const h = harness();
  await launchTransfer(h.win, async () => {
    h.popup.closed = true;
    return URL;
  }, COPY);
  assert.equal(h.popup.opener, null);
  assert.deepEqual(h.events, [
    ["open", "about:blank", "_blank"],
    ["self", URL],
  ]);
});

test("launchTransfer navigates a live popup without changing the current tab", async () => {
  const h = harness();
  await launchTransfer(h.win, async () => URL, COPY);
  assert.equal(h.popup.opener, null);
  assert.equal(h.popup.document.title, COPY.openingTitle);
  assert.deepEqual(h.events, [
    ["open", "about:blank", "_blank"],
    ["popup", URL],
  ]);
});

test("launchTransfer closes a live popup and alerts when ticket creation fails", async () => {
  const h = harness();
  await launchTransfer(h.win, async () => {
    throw new Error("Ticket service unavailable");
  }, COPY);
  assert.equal(h.popup.closed, true);
  assert.deepEqual(h.events, [
    ["open", "about:blank", "_blank"],
    ["close"],
    ["alert", "Ticket service unavailable"],
  ]);
});

test("launchTransfer uses the fallback alert for a non-Error rejection", async () => {
  const h = harness("blocked");
  await launchTransfer(h.win, async () => {
    throw "not an Error";
  }, COPY);
  assert.deepEqual(h.events, [
    ["open", "about:blank", "_blank"],
    ["alert", COPY.fallbackError],
  ]);
});
