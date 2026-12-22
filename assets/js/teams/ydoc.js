// The shared team and block list as a Yjs document, so every site and every device merges changes
// the same way Score's sessions do. One Y.Map per kind of item, keyed by id, each value the item as
// plain data (the shapes in model.js). What's picked now is kept outside the document, per device.
//
// Yjs is passed in (globalThis.Y from shared/vendor/yjs-bundle.min.js), so this file has no imports
// besides model.js and runs in the browser and under `node --test`.

import { SCHEMA, normalize } from "./model.js";

const KINDS = ["seasons", "blocks", "teams"];

export function createDoc(Y) {
  const doc = new Y.Doc();
  doc.getMap("meta");
  return doc;
}

// The document's items as a plain state (selection empty; the caller adds the device's pick)
export function readDoc(doc) {
  const raw = { schema: SCHEMA, selection: null, deleted: {} };
  for (const kind of KINDS) {
    raw[kind] = [];
    doc.getMap(kind).forEach((value, id) => {
      if (value && typeof value === "object") raw[kind].push({ ...value, id });
    });
  }
  return normalize(raw);
}

// Makes the document hold exactly `next`'s items: sets the ones that changed, removes the ones
// that are gone. Unchanged items are not touched, so other devices' edits to them survive.
export function writeDoc(doc, next, origin = null) {
  const target = normalize(next);
  const current = readDoc(doc);
  doc.transact(() => {
    for (const kind of KINDS) {
      const map = doc.getMap(kind);
      const have = new Map(current[kind].map((item) => [item.id, JSON.stringify(item)]));
      const want = new Set();
      for (const item of target[kind]) {
        want.add(item.id);
        if (have.get(item.id) !== JSON.stringify(item)) map.set(item.id, item);
      }
      for (const id of have.keys()) if (!want.has(id)) map.delete(id);
    }
  }, origin);
}

// Adds items from a plain state without removing anything the document already has (used to bring
// in older copies, so nothing is ever dropped by an upgrade)
export function addFromState(doc, older, origin = null) {
  const add = normalize(older);
  const current = readDoc(doc);
  doc.transact(() => {
    for (const kind of KINDS) {
      const map = doc.getMap(kind);
      const have = new Map(current[kind].map((item) => [item.id, item]));
      for (const item of add[kind]) {
        const mine = have.get(item.id);
        if (!mine || item.updatedAt > mine.updatedAt) map.set(item.id, item);
      }
    }
  }, origin);
}

export function toBase64(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export function fromBase64(text) {
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
}
