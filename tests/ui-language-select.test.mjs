import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./load-ts.mjs";
import * as uiLocale from "../src/lib/ui-locale.ts";

// Independent literal UI contract. Unlike LanguageSelect (chapter edition), this
// control changes the interface language, and option names remain in their own
// languages regardless of the chosen locale.
const labels = { vi: "Giao diện", en: "Interface" };
const options = [["option", "vi", "vi", "Tiếng Việt"], ["option", "en", "en", "English"]];
const chapter = [["lang", "en"], ["reading-progress", "synthetic-chapter-2-en"]];
const localeKey = "manga-reader.ui-locale.v1";

function h(type, props) {
  return { type, ...props };
}

// Exercise the actual synchronous provider snapshot, context read, rendered
// selector and choice handler. React hooks and localStorage are explicit test
// ports; rendering, scheduling and persistence in a real browser are not tested.
function fixture(initial) {
  const storage = new Map([[localeKey, initial], ...chapter]);
  const writes = [];
  const localStorage = {
    getItem: key => storage.get(key),
    setItem: (key, value) => { writes.push([key, value]); storage.set(key, value); },
  };
  const location = { search: "?lang=en", pathname: "/manga/fictional/chapter-2" };
  let currentLocale;
  let subscribe;
  let snapshot;
  const { UiLanguageProvider, UiLanguageSelect } = loadTs("src/components/UiLanguage.tsx", {
    "react/jsx-runtime": { jsx: h, jsxs: h },
    react: {
      createContext: () => ({ Provider: "provider" }),
      useContext: () => currentLocale,
      useEffect: () => {},
      useSyncExternalStore: (register, read) => {
        subscribe = register;
        snapshot = read;
        return read();
      },
    },
    "@/lib/ui-locale": uiLocale,
  }, { window: { localStorage, location } });
  function render() {
    currentLocale = UiLanguageProvider({ children: null }).value;
    return UiLanguageSelect();
  }
  const view = render();
  return { view, render, storage, writes, location, subscribe, snapshot };
}

function assertContract(view, locale) {
  assert.equal(view.type, "label");
  assert.equal(view.children.length, 2);
  assert.equal(view.children[0].type, "span");
  assert.equal(view.children[0].children, labels[locale]);
  const select = view.children[1];
  assert.equal(select.type, "select");
  assert.equal(select.value, locale);
  assert.deepEqual(
    Array.from(select.children, option => [option.type, option.value, option.lang, option.children]),
    options,
  );
}

for (const initial of ["vi", "en"]) {
  test(`UiLanguageSelect renders the ${initial} interface independently from the chapter edition`, () => {
    const { view, render, storage, writes, location, subscribe, snapshot } = fixture(initial);
    const next = initial === "vi" ? "en" : "vi";
    assertContract(view, initial);
    assert.equal(snapshot(), initial);
    assert.deepEqual(writes, []);

    const notifications = [];
    const unsubscribe = subscribe(() => notifications.push(snapshot()));
    try {
      view.children[1].onChange({ currentTarget: { value: next } });
      assert.deepEqual(notifications, [next]);
      assert.deepEqual(writes, [[localeKey, next]]);
      assert.deepEqual(Array.from(storage), [[localeKey, next], ...chapter]);
      assert.deepEqual(location, { search: "?lang=en", pathname: "/manga/fictional/chapter-2" });
      assertContract(render(), next);
    } finally {
      unsubscribe();
    }
  });
}

test("the interface selector contract rejects missing option language and an incorrect selected value", () => {
  const { view } = fixture("en");
  assertContract(view, "en");
  const [label, select] = view.children;
  const [vi, en] = select.children;
  const withoutLanguage = { ...vi };
  delete withoutLanguage.lang;
  assert.throws(
    () => assertContract({ ...view, children: [label, { ...select, children: [withoutLanguage, en] }] }, "en"),
    { code: "ERR_ASSERTION" },
  );
  assert.throws(
    () => assertContract({ ...view, children: [label, { ...select, value: "vi" }] }, "en"),
    { code: "ERR_ASSERTION" },
  );
});
