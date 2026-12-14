#!/usr/bin/env node
/**
 * Exhaustive finite-state model of the one-time transfer authorization.
 * This checks the protocol specification in transfer.spec.md; it is not a proof
 * of remote TLS/Neon/Drive behavior. No external solver is required.
 */
import assert from "node:assert/strict";

// Small finite constants preserve every transition/boundary while keeping full
// state-space exploration instantaneous. The production constants are larger.
const TTL = 1;
const IDLE = 2;
const MAX_LIFE = 3;
const TICKET_WINDOW = 1;
const TICKET_LIMIT = 1;
const QUOTA = { manifest: 1, image: 1 };
const MAX_TIME = 4;
const SCOPES = ["a", "b"];
const KINDS = ["manifest", "image"];

const initial = {
  clock: 0,
  nextTicket: 1,
  nextSession: 1,
  issuedAt: [],
  tickets: {},
  sessions: {},
};

const canonical = (state) => JSON.stringify(state);
const clone = (state) => structuredClone(state);
const scopeFor = (label) => label === "a"
  ? { manga: "m", language: "vi", chapter: "c1" }
  : { manga: "m", language: "en", chapter: "c2" };
const ticketIds = (state) => Object.keys(state.tickets).map(Number).sort((a, b) => a - b);
const sessionIds = (state) => Object.keys(state.sessions).map(Number).sort((a, b) => a - b);

function issue(state, scope) {
  const next = clone(state);
  const recent = next.issuedAt.filter((at) => at >= next.clock - TICKET_WINDOW && at <= next.clock);
  if (recent.length >= TICKET_LIMIT) return { next: state, effect: "rate_limited" };
  const id = next.nextTicket++;
  next.tickets[id] = {
    scope: scopeFor(scope),
    expiresAt: next.clock + TTL,
    redeemedAt: null,
  };
  next.issuedAt.push(next.clock);
  return { next, effect: "issued" };
}

function redeem(state, ticketId, originOk) {
  const ticket = state.tickets[ticketId];
  if (!originOk || !ticket || ticket.redeemedAt !== null || state.clock >= ticket.expiresAt) {
    return { next: state, effect: "redeemed_rejected" };
  }
  const next = clone(state);
  next.tickets[ticketId].redeemedAt = next.clock;
  const sid = next.nextSession++;
  next.sessions[sid] = {
    scope: next.tickets[ticketId].scope,
    createdAt: next.clock,
    lastUsedAt: next.clock,
    idleExpiresAt: next.clock + IDLE,
    hardExpiresAt: next.clock + MAX_LIFE,
    revoked: false,
    counters: { manifest: 0, image: 0 },
  };
  return { next, effect: "redeemed" };
}

function request(state, sessionId, kind, requestedScope, originOk, pageBelongs) {
  // Origin guard happens before token lookup. If it fails, no state changes.
  if (!originOk) return { next: state, effect: "origin_rejected", served: false };
  const session = state.sessions[sessionId];
  if (!session) return { next: state, effect: "token_rejected", served: false };
  const active = !session.revoked
    && state.clock < session.hardExpiresAt
    && state.clock < session.idleExpiresAt
    && session.counters[kind] < QUOTA[kind];
  if (!active) return { next: state, effect: "session_rejected", served: false };

  // Session authorization consumes one quota unit before data-shape checks.
  const next = clone(state);
  const updated = next.sessions[sessionId];
  updated.lastUsedAt = next.clock;
  updated.idleExpiresAt = next.clock + IDLE;
  updated.counters[kind]++;
  const scopeOk = updated.scope.manga === requestedScope.manga
    && updated.scope.language === requestedScope.language
    && (updated.scope.chapter === null || updated.scope.chapter === requestedScope.chapter);
  const shapeOk = kind === "manifest" || pageBelongs;
  return {
    next,
    effect: "consumed",
    served: scopeOk && shapeOk,
    scopeOk,
    pageBelongs,
  };
}

function revoke(state, sessionId) {
  const session = state.sessions[sessionId];
  if (!session || session.revoked) return { next: state, effect: "revoke_rejected" };
  const next = clone(state);
  next.sessions[sessionId].revoked = true;
  return { next, effect: "revoked" };
}

function tick(state) {
  if (state.clock >= MAX_TIME) return { next: state, effect: "clock_limit" };
  const next = clone(state);
  next.clock++;
  return { next, effect: "tick" };
}

function candidateActions(state) {
  const actions = [{ type: "tick" }];
  if (state.nextTicket <= 2) {
    for (const scope of SCOPES) actions.push({ type: "issue", scope });
  }
  for (const ticketId of ticketIds(state)) {
    for (const originOk of [false, true]) actions.push({ type: "redeem", ticketId, originOk });
  }
  for (const sessionId of sessionIds(state)) {
    for (const kind of KINDS) {
      for (const requested of SCOPES) {
        for (const originOk of [false, true]) {
          for (const pageBelongs of [false, true]) {
            actions.push({ type: "request", sessionId, kind, requested, originOk, pageBelongs });
          }
        }
      }
    }
    actions.push({ type: "revoke", sessionId });
  }
  actions.push({ type: "invalid_token", originOk: true });
  return actions;
}

function step(state, action) {
  switch (action.type) {
    case "issue": return issue(state, action.scope);
    case "redeem": return redeem(state, action.ticketId, action.originOk);
    case "request": {
      const requested = scopeFor(action.requested);
      return request(state, action.sessionId, action.kind, requested, action.originOk, action.pageBelongs);
    }
    case "revoke": return revoke(state, action.sessionId);
    case "tick": return tick(state);
    case "invalid_token": return { next: state, effect: "token_rejected" };
    default: throw new Error(`Unknown action ${action.type}`);
  }
}

function scopeMatches(scope, action) {
  const requested = scopeFor(action.requested);
  return scope.manga === requested.manga
    && scope.language === requested.language
    && (scope.chapter === null || scope.chapter === requested.chapter);
}

function checkTransition(before, action, outcome) {
  const after = outcome.next;
  assert.equal(after.nextSession >= before.nextSession, true, "session counter monotonic");
  assert.equal(after.nextTicket >= before.nextTicket, true, "ticket counter monotonic");
  for (const [id, ticket] of Object.entries(before.tickets)) {
    const next = after.tickets[id];
    assert.ok(next, `ticket ${id} cannot disappear`);
    assert.equal(next.scope.manga, ticket.scope.manga, "ticket scope immutable");
    assert.equal(next.scope.language, ticket.scope.language, "ticket language immutable");
    assert.equal(next.scope.chapter, ticket.scope.chapter, "ticket chapter immutable");
    assert.equal((ticket.redeemedAt !== null) <= (next.redeemedAt !== null), true, "ticket redeemed is monotonic");
  }
  for (const [id, session] of Object.entries(after.sessions)) {
    assert.ok(session.counters.manifest <= QUOTA.manifest, "manifest quota never exceeded");
    assert.ok(session.counters.image <= QUOTA.image, "image quota never exceeded");
    assert.ok(session.lastUsedAt >= session.createdAt, "lastUsed cannot precede creation");
    assert.ok(session.hardExpiresAt === session.createdAt + MAX_LIFE, "hard lifetime is fixed at creation");
    const source = Object.values(after.tickets).find((ticket) => ticket.redeemedAt === session.createdAt
      && ticket.scope.manga === session.scope.manga
      && ticket.scope.language === session.scope.language
      && ticket.scope.chapter === session.scope.chapter);
    assert.ok(source, "every session descends from a redeemed ticket with identical scope");
  }

  if (action.type === "redeem") {
    const changed = outcome.effect === "redeemed";
    if (changed) {
      assert.equal(action.originOk, true, "only trusted origin can redeem");
      assert.equal(before.clock < before.tickets[action.ticketId].expiresAt, true, "only live ticket can redeem");
      assert.equal(before.tickets[action.ticketId].redeemedAt, null, "ticket was unredeemed");
      assert.equal(Object.keys(after.sessions).length, Object.keys(before.sessions).length + 1);
    } else {
      assert.deepEqual(after.tickets, before.tickets, "rejected redeem cannot burn/mutate ticket");
      assert.deepEqual(after.sessions, before.sessions, "rejected redeem cannot create session");
    }
  }
  if (action.type === "request") {
    if (!action.originOk || outcome.effect !== "consumed") {
      assert.equal(outcome.served || false, false, "rejected request never serves data");
      if (!action.originOk) assert.equal(canonical(after), canonical(before), "bad origin is side-effect free");
    }
    if (outcome.effect === "consumed") {
      const oldSession = before.sessions[action.sessionId];
      assert.equal(action.originOk, true, "consumption requires allowed origin");
      assert.equal(oldSession.revoked, false, "revoked session cannot consume");
      assert.equal(before.clock < oldSession.hardExpiresAt, true, "expired hard session cannot consume");
      assert.equal(before.clock < oldSession.idleExpiresAt, true, "idle-expired session cannot consume");
      assert.ok(oldSession.counters[action.kind] < QUOTA[action.kind], "quota must be available before consume");
      const newSession = after.sessions[action.sessionId];
      assert.equal(newSession.counters[action.kind], oldSession.counters[action.kind] + 1, "exactly one quota unit consumed");
      if (outcome.served) {
        assert.equal(scopeMatches(oldSession.scope, action), true, "served data stays inside immutable scope");
        assert.equal(action.kind !== "image" || action.pageBelongs, true, "image must belong to authorized chapter");
      }
    }
  }
  if (action.type === "issue" && outcome.effect === "issued") {
    const recent = before.issuedAt.filter((at) => at >= before.clock - TICKET_WINDOW && at <= before.clock);
    assert.ok(recent.length < TICKET_LIMIT, "ticket issuance respects sliding-window limit");
    assert.equal(outcome.next.tickets[outcome.next.nextTicket - 1].expiresAt, before.clock + TTL, "new ticket gets fixed TTL");
  }
}

function explore() {
  const queue = [initial];
  const seen = new Set([canonical(initial)]);
  const trace = new Map([[canonical(initial), []]]);
  let transitions = 0;
  let servedRequests = 0;
  for (let head = 0; head < queue.length; head++) {
    const state = queue[head];
    const stateKey = canonical(state);
    for (const action of candidateActions(state)) {
      const outcome = step(state, action);
      transitions++;
      try {
        checkTransition(state, action, outcome);
      } catch (error) {
        throw new Error(`Invariant failed after ${JSON.stringify(action)}\nTrace: ${JSON.stringify([...trace.get(stateKey), action])}`, { cause: error });
      }
      if (outcome.served) servedRequests++;
      const nextKey = canonical(outcome.next);
      if (!seen.has(nextKey)) {
        seen.add(nextKey);
        queue.push(outcome.next);
        trace.set(nextKey, [...trace.get(stateKey), action]);
      }
    }
  }
  return { states: seen.size, transitions, servedRequests };
}

const result = explore();
console.log(JSON.stringify({
  model: "reader-transfer",
  method: "exhaustive finite-state transition exploration",
  constants: { TTL, IDLE, MAX_LIFE, TICKET_WINDOW, TICKET_LIMIT, QUOTA, MAX_TIME },
  result,
  verdict: "PASS",
}, null, 2));
