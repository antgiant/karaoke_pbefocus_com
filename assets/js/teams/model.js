// Shared team and block settings for every PBEfocus.com site (schema pbe.teams.v1).
//
// One small document, kept on the device by the hub page (hub.html) and read by each site through
// client.js. It holds seasons, the blocks of each season (chapter and verse ranges), teams with
// numbered roster slots (no names of people), and which season, team and blocks are picked now.
// Every item carries its own updatedAt, so two copies merge by keeping the newer of each item.
// Plain ES module with no dependencies, so it runs in the browser and under `node --test`.

export const SCHEMA = "pbe.teams.v1";
export const TEAM_TYPES = ["competition", "practice"];
export const LIMITS = {
  name: 60,
  seasons: 20,
  blocksPerSeason: 20,
  rangesPerBlock: 60,
  teams: 40,
  members: 6,
  alternates: 2,
  shareLength: 60000,
};

const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const BOOK_RE = /^\d{1,2}-[a-z0-9-]{1,30}$/; // the Quiz manifest's book ids, such as "41-mark"

export function newId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID().replace(/-/g, "").slice(0, 16);
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

export function emptyState() {
  return { schema: SCHEMA, seasons: [], blocks: [], teams: [], selection: emptySelection(0), deleted: {} };
}

function emptySelection(updatedAt) {
  return { seasonId: null, teamId: null, blockIds: [], slot: null, updatedAt };
}

function cleanName(value, fallback) {
  const text = String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  return (text || fallback).slice(0, LIMITS.name);
}

function cleanTime(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function cleanId(value) {
  return typeof value === "string" && ID_RE.test(value) ? value : null;
}

function cleanInt(value, min, max, fallback) {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

function cleanRange(range) {
  if (!range || typeof range !== "object" || !BOOK_RE.test(String(range.book))) return null;
  const chapter = cleanInt(range.chapter, 0, 200, -1);
  if (chapter < 0) return null;
  const out = { book: String(range.book), chapter };
  // No verses means the whole chapter
  if (range.from != null || range.to != null) {
    const from = cleanInt(range.from, 1, 200, 1);
    const to = cleanInt(range.to, from, 200, from);
    out.from = from;
    out.to = to;
  }
  return out;
}

function cleanSeason(season) {
  const id = cleanId(season?.id);
  if (!id) return null;
  return {
    id,
    name: cleanName(season.name, "Season"),
    // The Quiz years.json id for this season's books, when there is one
    yearId: typeof season.yearId === "string" ? season.yearId.slice(0, 40) : null,
    updatedAt: cleanTime(season.updatedAt),
  };
}

function cleanBlock(block) {
  const id = cleanId(block?.id);
  const seasonId = cleanId(block?.seasonId);
  if (!id || !seasonId) return null;
  const ranges = (Array.isArray(block.ranges) ? block.ranges : [])
    .map(cleanRange)
    .filter(Boolean)
    .slice(0, LIMITS.rangesPerBlock);
  return {
    id,
    seasonId,
    name: cleanName(block.name, "Block"),
    order: cleanInt(block.order, 0, 999, 0),
    ranges,
    updatedAt: cleanTime(block.updatedAt),
  };
}

function cleanSlot(slot, index) {
  return {
    number: cleanInt(slot?.number, 1, 99, index + 1),
    alternate: slot?.alternate === true,
    // The member's name, kept on the coach's own devices and folder. Kid links leave it out (withoutNames)
    name: slot?.name == null ? null : cleanName(slot.name, "") || null,
    blockIds: (Array.isArray(slot?.blockIds) ? slot.blockIds : []).map(cleanId).filter(Boolean).slice(0, 3),
  };
}

function cleanTeam(team) {
  const id = cleanId(team?.id);
  if (!id) return null;
  const slots = (Array.isArray(team.slots) ? team.slots : []).map(cleanSlot);
  const members = slots.filter((s) => !s.alternate).slice(0, LIMITS.members);
  const alternates = slots.filter((s) => s.alternate).slice(0, LIMITS.alternates);
  return {
    id,
    seasonId: cleanId(team.seasonId),
    name: cleanName(team.name, "Team"),
    type: TEAM_TYPES.includes(team.type) ? team.type : "competition",
    order: cleanInt(team.order, 0, 999, 0),
    slots: [...members, ...alternates],
    updatedAt: cleanTime(team.updatedAt),
  };
}

export function cleanSelection(selection) {
  if (!selection || typeof selection !== "object") return emptySelection(0);
  return {
    seasonId: cleanId(selection.seasonId),
    teamId: cleanId(selection.teamId),
    blockIds: [...new Set((Array.isArray(selection.blockIds) ? selection.blockIds : []).map(cleanId).filter(Boolean))].slice(
      0,
      LIMITS.blocksPerSeason
    ),
    slot: selection.slot == null ? null : cleanInt(selection.slot, 1, 99, null),
    updatedAt: cleanTime(selection.updatedAt),
  };
}

function list(value) {
  return Array.isArray(value) ? value : [];
}

// One copy per id (the newest), in id order so every copy of the state reads the same
function uniqueById(items) {
  const seen = new Map();
  for (const item of items) {
    const have = seen.get(item.id);
    if (!have || item.updatedAt > have.updatedAt) seen.set(item.id, item);
  }
  return [...seen.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

// Turns anything (a saved copy, a message from another site, a share link) into a valid state
export function normalize(raw) {
  if (!raw || typeof raw !== "object" || raw.schema !== SCHEMA) return emptyState();
  const deleted = {};
  if (raw.deleted && typeof raw.deleted === "object") {
    for (const [id, time] of Object.entries(raw.deleted)) {
      if (cleanId(id) && cleanTime(time)) deleted[id] = cleanTime(time);
    }
  }
  const seasons = uniqueById(list(raw.seasons).map(cleanSeason).filter(Boolean)).slice(0, LIMITS.seasons);
  const seasonIds = new Set(seasons.map((s) => s.id));
  const blocks = uniqueById(list(raw.blocks).map(cleanBlock).filter(Boolean)).filter((b) => seasonIds.has(b.seasonId));
  const perSeason = new Map();
  const keptBlocks = blocks.filter((b) => {
    const n = (perSeason.get(b.seasonId) || 0) + 1;
    perSeason.set(b.seasonId, n);
    return n <= LIMITS.blocksPerSeason;
  });
  const teams = uniqueById(list(raw.teams).map(cleanTeam).filter(Boolean)).slice(0, LIMITS.teams);
  return { schema: SCHEMA, seasons, blocks: keptBlocks, teams, selection: cleanSelection(raw.selection), deleted };
}

function mergeList(a, b, deleted) {
  const byId = new Map();
  for (const item of [...a, ...b]) {
    const have = byId.get(item.id);
    if (!have || item.updatedAt > have.updatedAt) byId.set(item.id, item);
  }
  return [...byId.values()].filter((item) => !(deleted[item.id] >= item.updatedAt));
}

// Keeps the newer copy of every season, block and team, honors deletions, and keeps the newer pick
export function merge(left, right) {
  const a = normalize(left);
  const b = normalize(right);
  const deleted = { ...a.deleted };
  for (const [id, time] of Object.entries(b.deleted)) deleted[id] = Math.max(deleted[id] || 0, time);
  return normalize({
    schema: SCHEMA,
    seasons: mergeList(a.seasons, b.seasons, deleted),
    blocks: mergeList(a.blocks, b.blocks, deleted),
    teams: mergeList(a.teams, b.teams, deleted),
    selection: b.selection.updatedAt > a.selection.updatedAt ? b.selection : a.selection,
    deleted,
  });
}

export function sameState(left, right) {
  return JSON.stringify(normalize(left)) === JSON.stringify(normalize(right));
}

// --- Changes (each returns a new state; `now` is injectable for tests) ---

export function putSeason(state, season, now = Date.now()) {
  const next = normalize(state);
  const item = cleanSeason({ ...season, id: season.id || newId(), updatedAt: now });
  next.seasons = [...next.seasons.filter((s) => s.id !== item.id), item];
  delete next.deleted[item.id];
  return normalize(next);
}

export function putBlock(state, block, now = Date.now()) {
  const next = normalize(state);
  const item = cleanBlock({ ...block, id: block.id || newId(), updatedAt: now });
  if (!item) throw new Error("A block needs a season");
  next.blocks = [...next.blocks.filter((b) => b.id !== item.id), item];
  delete next.deleted[item.id];
  return normalize(next);
}

export function putTeam(state, team, now = Date.now()) {
  const next = normalize(state);
  const item = cleanTeam({ ...team, id: team.id || newId(), updatedAt: now });
  next.teams = [...next.teams.filter((t) => t.id !== item.id), item];
  delete next.deleted[item.id];
  return normalize(next);
}

// Removing a season also removes its blocks; teams stay but lose the season link
export function remove(state, id, now = Date.now()) {
  const next = normalize(state);
  const ids = new Set([id]);
  if (next.seasons.some((s) => s.id === id)) next.blocks.filter((b) => b.seasonId === id).forEach((b) => ids.add(b.id));
  for (const gone of ids) next.deleted[gone] = now;
  next.seasons = next.seasons.filter((s) => !ids.has(s.id));
  next.blocks = next.blocks.filter((b) => !ids.has(b.id));
  next.teams = next.teams.filter((t) => !ids.has(t.id));
  const sel = next.selection;
  if (ids.has(sel.seasonId) || ids.has(sel.teamId) || sel.blockIds.some((b) => ids.has(b))) {
    next.selection = {
      ...sel,
      seasonId: ids.has(sel.seasonId) ? null : sel.seasonId,
      teamId: ids.has(sel.teamId) ? null : sel.teamId,
      blockIds: sel.blockIds.filter((b) => !ids.has(b)),
      updatedAt: now,
    };
  }
  return normalize(next);
}

export function select(state, selection, now = Date.now()) {
  const next = normalize(state);
  next.selection = cleanSelection({ ...next.selection, ...selection, updatedAt: now });
  return normalize(next);
}

// --- Reading helpers for the sites ---

export function byOrder(items) {
  return [...items].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
}

export function blocksOf(state, seasonId) {
  return byOrder(state.blocks.filter((b) => b.seasonId === seasonId));
}

export function teamsOf(state, seasonId) {
  return byOrder(state.teams.filter((t) => !seasonId || !t.seasonId || t.seasonId === seasonId));
}

export function selectedBlocks(state) {
  const ids = new Set(state.selection.blockIds);
  return blocksOf(state, state.selection.seasonId).filter((b) => ids.has(b.id));
}

// The blocks a roster slot studies (its primary first), for kid links and Flash Cards
export function slotBlocks(state, teamId, slotNumber) {
  const team = state.teams.find((t) => t.id === teamId);
  const slot = team?.slots.find((s) => s.number === slotNumber);
  if (!slot) return [];
  return slot.blockIds.map((id) => state.blocks.find((b) => b.id === id)).filter(Boolean);
}

// Blocks in Quiz's shape: selectedScope {bookId: [chapters]} plus selectedVerses {"bookId:chapter": [verses]}
export function toQuizScope(blocks) {
  const scope = {};
  const verses = {};
  const whole = new Set();
  for (const block of blocks) {
    for (const r of block.ranges) {
      const chapters = (scope[r.book] = scope[r.book] || []);
      if (!chapters.includes(r.chapter)) chapters.push(r.chapter);
      const key = `${r.book}:${r.chapter}`;
      if (r.from == null) {
        whole.add(key);
        delete verses[key];
      } else if (!whole.has(key)) {
        const list = new Set(verses[key] || []);
        for (let v = r.from; v <= r.to; v += 1) list.add(v);
        verses[key] = [...list].sort((x, y) => x - y);
      }
    }
  }
  for (const chapters of Object.values(scope)) chapters.sort((x, y) => x - y);
  return { selectedScope: scope, selectedVerses: verses };
}

// Short readable label such as "Mark 1-3; Mark 4:1-20"
export function describeRanges(ranges, bookName = (id) => id.replace(/^\d+-/, "").replace(/(^|-)([a-z])/g, (m, s, c) => (s ? " " : "") + c.toUpperCase())) {
  return ranges
    .map((r) => `${bookName(r.book)} ${r.chapter === 0 ? "commentary" : r.chapter}${r.from != null ? `:${r.from}-${r.to}` : ""}`)
    .join("; ");
}

// For anything a Pathfinder receives (a Coach kid link): the same setup with every member name removed
export function withoutNames(state) {
  const s = normalize(state);
  return { ...s, teams: s.teams.map((t) => ({ ...t, slots: t.slots.map((slot) => ({ ...slot, name: null })) })) };
}

// --- Share links: the whole setup packed after "#teams=" so it never reaches a server ---

function toBase64Url(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  bytes.forEach((b) => (binary += String.fromCharCode(b)));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(value) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4);
  const binary = atob(padded);
  return new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
}

// Leaves out the sender's current pick, so opening a link never changes what someone has picked
export function encodeShare(state) {
  const s = normalize(state);
  return "teams=" + toBase64Url(JSON.stringify({ ...s, selection: emptySelection(0), deleted: {} }));
}

export function decodeShare(hash) {
  const match = /^#?teams=([A-Za-z0-9_-]+)$/.exec(String(hash || ""));
  if (!match || match[1].length > LIMITS.shareLength) return null;
  try {
    const state = normalize(JSON.parse(fromBase64Url(match[1])));
    return state.seasons.length || state.teams.length ? state : null;
  } catch {
    return null;
  }
}
