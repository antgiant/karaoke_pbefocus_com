// Site-side helper for the shared team and block list. Copy it into each site next to model.js and
// ydoc.js, load shared/vendor/yjs-bundle.min.js first (it sets window.Y), then:
//
//   import { connectTeams } from "./teams/client.js";
//   const teams = connectTeams();
//   teams.subscribe((state) => render(state));          // now, and after every change from any site
//   teams.update((state) => putTeam(state, team));      // changes it on every site
//   teams.select((state) => select(state, { teamId })); // changes what's picked on every site
//
// The site keeps its own copy of the document too, so it works offline, in private browsing or when
// the hub can't load. Yjs merges that copy into the hub the next time they meet, so nothing made
// while apart is lost.

import { SCHEMA, normalize, sameState, cleanSelection } from "./model.js";
import { createDoc, readDoc, writeDoc, addFromState, fromBase64, toBase64 } from "./ydoc.js";

const DEFAULT_HUB = "https://pbefocus.com/shared/teams/hub.html";
const CACHE_KEY = "pbe-teams-cache:ydoc:v1";
const SELECTION_CACHE_KEY = "pbe-teams-cache:selection:v1";
const OLD_CACHE_KEY = "pbe-teams-cache:v1"; // plain-data cache before Yjs; read, never deleted
const HUB_TIMEOUT_MS = 4000;
const FROM_HUB = "hub";

export function connectTeams({
  hubUrl = DEFAULT_HUB,
  storage = globalThis.localStorage,
  document: doc = globalThis.document,
  readOnly = false,
  Y = globalThis.Y,
} = {}) {
  if (!Y?.Doc) throw new Error("Load shared/vendor/yjs-bundle.min.js before the shared team list");
  const listeners = new Set();
  const docListeners = new Set();
  const ydoc = createDoc(Y);
  let selection = cleanSelection(null);
  let port = null;
  let status = "connecting"; // "connecting" | "shared" | "this-site-only"
  let frame = null;
  let timer = null;
  let channel = null;
  let lastState = null;

  function read(key) {
    try {
      return storage?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }

  function write(key, value) {
    try {
      storage?.setItem(key, value);
    } catch {
      // No storage: the list still works for this visit
    }
  }

  // This site's own saved copy, plus any copy saved before the switch to Yjs
  const cached = read(CACHE_KEY);
  if (cached) {
    try {
      Y.applyUpdate(ydoc, fromBase64(cached), FROM_HUB);
    } catch {
      // A damaged copy stays where it is; the hub's copy fills in on connect
    }
  }
  try {
    selection = cleanSelection(JSON.parse(read(SELECTION_CACHE_KEY)));
  } catch {
    // no saved pick
  }
  const oldCache = read(OLD_CACHE_KEY);
  if (oldCache) {
    try {
      const parsed = JSON.parse(oldCache);
      addFromState(ydoc, parsed, FROM_HUB);
      const oldSelection = normalize(parsed).selection;
      if (oldSelection.updatedAt > selection.updatedAt) selection = oldSelection;
    } catch {
      // left in place
    }
  }

  function currentState() {
    return { ...readDoc(ydoc), selection };
  }

  function emit(force = false) {
    const state = currentState();
    if (!force && lastState && sameState(state, lastState)) return;
    lastState = state;
    for (const fn of listeners) {
      try {
        fn(state, status);
      } catch (error) {
        console.error(error);
      }
    }
  }

  ydoc.on("update", (update, origin) => {
    write(CACHE_KEY, toBase64(Y.encodeStateAsUpdate(ydoc)));
    if (origin !== FROM_HUB && port) port.postMessage({ type: "pbe-teams:update", update: toBase64(update) });
    for (const fn of docListeners) {
      try {
        fn(update, origin);
      } catch (error) {
        console.error(error);
      }
    }
    emit();
  });
  write(CACHE_KEY, toBase64(Y.encodeStateAsUpdate(ydoc)));

  function takeSelection(next) {
    const clean = cleanSelection(next);
    if (clean.updatedAt <= selection.updatedAt) return false;
    selection = clean;
    write(SELECTION_CACHE_KEY, JSON.stringify(selection));
    return true;
  }

  const ready = new Promise((resolve) => {
    if (!doc?.createElement || !hubUrl) {
      status = "this-site-only";
      resolve(status);
      return;
    }
    frame = doc.createElement("iframe");
    frame.src = hubUrl;
    frame.title = "PBEfocus.com shared settings";
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    frame.style.cssText = "position:absolute;width:0;height:0;border:0;visibility:hidden";
    timer = setTimeout(() => {
      if (status === "connecting") {
        status = "this-site-only";
        emit(true);
        resolve(status);
      }
    }, HUB_TIMEOUT_MS);
    frame.addEventListener("load", () => {
      channel = new MessageChannel();
      channel.port1.onmessage = (event) => {
        const data = event.data || {};
        if (data.type === "pbe-teams:hello" && !port) {
          port = channel.port1;
          status = "shared";
          clearTimeout(timer);
          try {
            Y.applyUpdate(ydoc, fromBase64(data.update), FROM_HUB);
          } catch {
            // keep this site's copy
          }
          // Anything made here while apart goes to the hub (Yjs skips what it already has)
          port.postMessage({ type: "pbe-teams:update", update: toBase64(Y.encodeStateAsUpdate(ydoc)) });
          if (!takeSelection(data.selection)) port.postMessage({ type: "pbe-teams:selection", selection });
          emit(true);
          resolve(status);
        } else if (data.type === "pbe-teams:update" && typeof data.update === "string") {
          try {
            Y.applyUpdate(ydoc, fromBase64(data.update), FROM_HUB);
          } catch {
            // ignore a damaged update
          }
        } else if (data.type === "pbe-teams:selection") {
          if (takeSelection(data.selection)) emit();
        }
      };
      frame.contentWindow.postMessage({ type: "pbe-teams:connect", schema: SCHEMA }, new URL(hubUrl).origin, [channel.port2]);
    });
    (doc.body || doc.documentElement).appendChild(frame);
  });

  function pushSelection(next) {
    if (takeSelection(next)) {
      port?.postMessage({ type: "pbe-teams:selection", selection });
      emit();
    }
  }

  return {
    ready,
    get state() {
      return currentState();
    },
    get status() {
      return status;
    },
    subscribe(fn) {
      listeners.add(fn);
      fn(currentState(), status);
      return () => listeners.delete(fn);
    },
    // fn gets the current state and returns the changed one (putTeam, putBlock, remove... from model.js)
    update(fn) {
      if (readOnly) throw new Error("These settings are read-only on this page");
      const next = normalize(fn(currentState()));
      writeDoc(ydoc, next);
      pushSelection(next.selection);
      return currentState();
    },
    // For a site's cloud sync (Score): the whole list as one Yjs update, every change as it happens,
    // and changes from the cloud, which reach the hub and so every site. Yjs merges, so nothing is lost.
    encodeState() {
      return Y.encodeStateAsUpdate(ydoc);
    },
    onDocUpdate(fn) {
      docListeners.add(fn);
      return () => docListeners.delete(fn);
    },
    applyUpdate(update, origin = "cloud") {
      if (readOnly) throw new Error("These settings are read-only on this page");
      Y.applyUpdate(ydoc, update, origin);
    },
    // Changing only what's picked, allowed even on read-only pages
    select(fn) {
      pushSelection(normalize(fn(currentState())).selection);
      return currentState();
    },
    // Stops listening and removes the hidden frame (for tests and single-page apps)
    close() {
      clearTimeout(timer);
      channel?.port1.close();
      port = null;
      frame?.remove?.();
      listeners.clear();
      docListeners.clear();
    },
  };
}
