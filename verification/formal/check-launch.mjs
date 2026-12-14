#!/usr/bin/env node
/**
 * Exhaustive finite-state model of the browser launch flow described in
 * launch.spec.md. It also checks the exported navigation decision and exercises
 * the real TypeScript orchestrator against every modeled browser outcome.
 */
import assert from "node:assert/strict";
import { loadTs } from "../../tests/load-ts.mjs";

const TICKET_URL = "https://translator.example/#readerTransfer=fixture";
const OPENING_TITLE = "Opening Manga Translator...";
const FALLBACK_ERROR = "Could not create the transfer link.";
const SERVICE_ERROR = "Transfer service unavailable.";

const initial = {
  phase: "idle",
  popup: "none",
  self: "reader",
  popupTarget: null,
  alert: null,
  openerCleared: false,
  busy: false,
  requests: 0,
};

const canonical = (state) => JSON.stringify(state);
const clone = (state) => structuredClone(state);
const navigationTarget = (popupOpen) => (popupOpen ? "popup" : "self");

function click(state, popupOutcome) {
  const next = clone(state);
  next.phase = "pending";
  next.busy = true;
  next.requests++;
  if (popupOutcome === "opened") {
    next.popup = "open";
    next.openerCleared = true;
  }
  return { next, effect: "started" };
}

function closePopup(state) {
  const next = clone(state);
  next.popup = "closed";
  return { next, effect: "popup_closed" };
}

function ticketSuccess(state) {
  const next = clone(state);
  const target = navigationTarget(next.popup === "open");
  if (target === "popup") {
    next.popup = "navigated";
    next.popupTarget = TICKET_URL;
  } else {
    next.self = "translator";
  }
  next.phase = "done";
  next.busy = false;
  return { next, effect: `navigated_${target}`, target };
}

function ticketFailure(state, message) {
  const next = clone(state);
  if (next.popup === "open") next.popup = "closed";
  next.alert = message;
  next.phase = "done";
  next.busy = false;
  return { next, effect: "failed", target: null };
}

function candidateActions(state) {
  if (state.phase === "idle") {
    return ["opened", "blocked", "throws"].map((popupOutcome) => ({ type: "click", popupOutcome }));
  }
  if (state.phase !== "pending") return [];
  const actions = [
    { type: "ticket_success" },
    { type: "ticket_failure", message: FALLBACK_ERROR },
    { type: "ticket_failure", message: SERVICE_ERROR },
  ];
  if (state.popup === "open") actions.unshift({ type: "close_popup" });
  return actions;
}

function step(state, action) {
  switch (action.type) {
    case "click":
      return click(state, action.popupOutcome);
    case "close_popup":
      return closePopup(state);
    case "ticket_success":
      return ticketSuccess(state);
    case "ticket_failure":
      return ticketFailure(state, action.message);
    default:
      throw new Error(`Unknown action ${action.type}`);
  }
}

function checkState(state) {
  assert.ok(["idle", "pending", "done"].includes(state.phase), "phase is in the model");
  assert.ok(state.requests === 0 || state.requests === 1, "ticket requests are bounded");
  assert.equal(state.openerCleared, state.popup !== "none", "every opened popup has its opener cleared");

  if (state.phase === "idle") {
    assert.deepEqual(state, initial, "idle is the exact initial state");
  }
  if (state.phase === "pending") {
    assert.equal(state.busy, true, "pending launch stays busy");
    assert.equal(state.requests, 1, "pending launch requested one ticket");
    assert.equal(state.alert, null, "pending launch shows no alert");
    assert.equal(state.self, "reader", "pending launch keeps the current tab");
    assert.equal(state.popupTarget, null, "pending launch has not navigated");
    assert.ok(["none", "open", "closed"].includes(state.popup), "pending popup state is legal");
  }
  if (state.phase === "done") {
    assert.equal(state.busy, false, "completed launch clears busy");
    assert.equal(state.requests, 1, "completed launch requested one ticket");
    if (state.alert !== null) {
      assert.ok([FALLBACK_ERROR, SERVICE_ERROR].includes(state.alert), "only known failure messages alert");
      assert.ok(["none", "closed"].includes(state.popup), "failed launch leaves no open popup");
      assert.equal(state.popupTarget, null, "failed launch never navigates the popup");
      assert.equal(state.self, "reader", "failed launch never navigates the current tab");
    } else {
      const popupNavigated = state.popup === "navigated" && state.popupTarget === TICKET_URL && state.self === "reader";
      const selfNavigated = state.self === "translator" && state.popupTarget === null
        && ["none", "closed"].includes(state.popup);
      assert.equal(popupNavigated !== selfNavigated, true, "success navigates exactly one destination");
    }
  }
}

function checkTransition(before, action, outcome) {
  const after = outcome.next;
  checkState(after);
  assert.ok(after.requests >= before.requests, "request count is monotonic");
  assert.ok(after.requests - before.requests <= 1, "one action requests at most one ticket");

  if (action.type === "click") {
    assert.equal(before.phase, "idle", "click requires an idle launch");
    assert.equal(after.phase, "pending", "click starts one pending launch");
    assert.equal(after.busy, true, "click marks the button busy");
    assert.equal(after.requests, before.requests + 1, "click requests one ticket");
    assert.equal(after.alert, null, "click shows no alert");
    if (action.popupOutcome === "opened") {
      assert.equal(after.popup, "open", "allowed popup opens immediately");
      assert.equal(after.openerCleared, true, "popup opener is isolated before awaiting the ticket");
    } else {
      assert.equal(after.popup, "none", "blocked or throwing popup still continues without a handle");
    }
  }
  if (action.type === "close_popup") {
    assert.equal(before.popup, "open", "only an open popup can be closed");
    assert.equal(after.popup, "closed", "external close is recorded");
    assert.deepEqual(
      [after.phase, after.self, after.popupTarget, after.alert, after.busy, after.requests],
      [before.phase, before.self, before.popupTarget, before.alert, before.busy, before.requests],
      "external close changes only the popup handle",
    );
  }
  if (action.type === "ticket_success") {
    assert.equal(before.phase, "pending", "success requires a pending ticket request");
    assert.equal(after.alert, null, "success never alerts");
    if (before.popup === "open") {
      assert.equal(outcome.target, "popup", "live popup receives the ticket URL");
      assert.equal(after.popup, "navigated", "popup navigation is recorded");
      assert.equal(after.popupTarget, TICKET_URL, "popup receives the returned URL");
      assert.equal(after.self, "reader", "current tab stays on the reader");
    } else {
      assert.equal(outcome.target, "self", "missing or closed popup falls back to the current tab");
      assert.equal(after.self, "translator", "current tab receives the ticket URL");
      assert.equal(after.popupTarget, null, "no popup navigation after fallback");
    }
  }
  if (action.type === "ticket_failure") {
    assert.equal(before.phase, "pending", "failure requires a pending ticket request");
    assert.equal(outcome.target, null, "failure never navigates");
    assert.equal(after.alert, action.message, "failure propagates its message");
    assert.equal(after.self, "reader", "failure keeps the current tab");
    assert.equal(after.popupTarget, null, "failure leaves no popup target");
    assert.ok(["none", "closed"].includes(after.popup), "failure leaves no open popup");
    if (before.popup === "open") assert.equal(after.popup, "closed", "failure closes an open popup");
  }
}

function exploreModel() {
  const queue = [initial];
  const seen = new Set([canonical(initial)]);
  const terminalSignatures = new Set();
  let transitions = 0;
  for (let head = 0; head < queue.length; head++) {
    const state = queue[head];
    checkState(state);
    for (const action of candidateActions(state)) {
      const outcome = step(state, action);
      transitions++;
      checkTransition(state, action, outcome);
      if (outcome.next.phase === "done") {
        const destination = outcome.next.alert !== null
          ? `alert:${outcome.next.alert === SERVICE_ERROR ? "service" : "fallback"}`
          : outcome.next.popupTarget !== null ? "popup-navigation" : "self-navigation";
        terminalSignatures.add(`${destination}:${outcome.next.popup}`);
      }
      const key = canonical(outcome.next);
      if (!seen.has(key)) {
        seen.add(key);
        queue.push(outcome.next);
      }
    }
  }
  return { states: seen.size, transitions, terminalSignatures };
}

function createHarness(popupOutcome) {
  const events = [];
  let resolveTicket;
  let rejectTicket;
  let ticketRequested = false;
  const ticket = new Promise((resolve, reject) => {
    resolveTicket = resolve;
    rejectTicket = reject;
  });

  const popup = {
    closed: false,
    opener: "reader",
    document: { title: "" },
    location: {
      replace(url) {
        events.push({ type: "popup_navigation", url });
      },
    },
    close() {
      events.push({ type: "close" });
      this.closed = true;
    },
  };

  const win = {
    open(url, target) {
      events.push({ type: "open", url, target });
      if (popupOutcome === "throws") throw new Error("window.open threw");
      return popupOutcome === "blocked" ? null : popup;
    },
    alert(message) {
      events.push({ type: "alert", message });
    },
    location: {
      assign(url) {
        events.push({ type: "self_navigation", url });
      },
    },
  };

  return {
    win,
    popup,
    events,
    ticket: {
      promise: ticket,
      get requested() {
        return ticketRequested;
      },
      start() {
        ticketRequested = true;
        return ticket;
      },
      resolve: (url) => resolveTicket(url),
      reject: (error) => rejectTicket(error),
    },
  };
}

async function checkCodeConformance() {
  const { launchTransfer, transferNavigationTarget } = loadTs(
    "src/lib/client/transfer-launch.ts",
    {},
    { Error },
  );
  for (const popupOpen of [false, true]) {
    assert.equal(
      transferNavigationTarget(popupOpen),
      navigationTarget(popupOpen),
      `navigation decision matches the model for popupOpen=${popupOpen}`,
    );
  }

  let scenarios = 0;
  for (const popupOutcome of ["opened", "blocked", "throws"]) {
    for (const closeEarly of [false, true]) {
      if (closeEarly && popupOutcome !== "opened") continue;
      for (const result of ["success", "service_error", "unknown_error"]) {
        scenarios++;
        const harness = createHarness(popupOutcome);
        const task = launchTransfer(
          harness.win,
          () => harness.ticket.start(),
          { openingTitle: OPENING_TITLE, fallbackError: FALLBACK_ERROR },
        );

        assert.equal(harness.ticket.requested, true, "the ticket request starts exactly once");
        assert.deepEqual(harness.events[0], { type: "open", url: "about:blank", target: "_blank" });
        if (popupOutcome === "opened") {
          assert.equal(harness.popup.opener, null, "popup opener is removed synchronously");
          assert.equal(harness.popup.document.title, OPENING_TITLE, "popup gets a loading title");
        }
        if (closeEarly) {
          harness.popup.close();
          const closeEvents = harness.events.filter((event) => event.type === "close");
          assert.equal(closeEvents.length, 1, "the test closed the popup once before completion");
        }

        if (result === "success") {
          harness.ticket.resolve(TICKET_URL);
        } else if (result === "service_error") {
          harness.ticket.reject(new Error(SERVICE_ERROR));
        } else {
          harness.ticket.reject("not an Error");
        }
        await task;

        const afterOpen = harness.events.filter((event) => event.type !== "open" && event.type !== "close");
        if (result === "success" && popupOutcome === "opened" && !closeEarly) {
          assert.deepEqual(afterOpen, [{ type: "popup_navigation", url: TICKET_URL }]);
        } else if (result === "success") {
          assert.deepEqual(afterOpen, [{ type: "self_navigation", url: TICKET_URL }]);
        } else {
          const expectedAlert = result === "service_error" ? SERVICE_ERROR : FALLBACK_ERROR;
          assert.deepEqual(afterOpen, [{ type: "alert", message: expectedAlert }]);
        }

        if (result !== "success" && popupOutcome === "opened") {
          assert.equal(harness.popup.closed, true, "failure closes an open popup");
        }
        if (popupOutcome !== "opened" || result === "success") {
          assert.equal(
            harness.events.some((event) => event.type === "close" && !closeEarly),
            false,
            "success never closes a live popup and absent popups are not closed",
          );
        }
      }
    }
  }
  return scenarios;
}

const model = exploreModel();
const expectedTerminals = new Set([
  `popup-navigation:navigated`,
  `self-navigation:none`,
  `self-navigation:closed`,
  `alert:fallback:none`,
  `alert:fallback:closed`,
  `alert:service:none`,
  `alert:service:closed`,
]);
assert.deepEqual(model.terminalSignatures, expectedTerminals, "all required terminal outcomes are reachable");
const conformanceScenarios = await checkCodeConformance();

console.log(JSON.stringify({
  model: "translator-launch",
  method: "exhaustive finite-state transition exploration plus full-domain code conformance",
  result: {
    states: model.states,
    transitions: model.transitions,
    terminalOutcomes: [...model.terminalSignatures].sort(),
    conformanceScenarios,
  },
  verdict: "PASS",
}, null, 2));
