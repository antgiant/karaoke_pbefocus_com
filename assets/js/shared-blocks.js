// Blocks and teams from the shared list that every PBEfocus.com site reads and writes (see
// assets/js/teams/, copied from pbefocus.com by scripts/sync-teams.mjs there). A playlist can follow
// a block, or a person's blocks: its songs are then the ones that cover the blocks' chapters and
// verses, and they follow the blocks when someone changes them on any site. Picking chapters by hand
// stops the playlist following blocks (that is the quick start, with no blocks at all).
//
// Pure rules (no DOM, no storage), so they run under `node --test`.
import { blocksOf, teamsOf } from "./teams/model.js";

// The shared season whose blocks Karaoke offers: the newest one that has blocks, preferring the
// newest season known to the shared code (seasons.js lists the newest first).
export function currentSeason(state, seasons = []) {
  if (!state?.seasons?.length) return null;
  for (const option of seasons) {
    const season = state.seasons.find((s) => s.yearId === option.yearId);
    if (season && blocksOf(state, season.id).length) return season;
  }
  return state.seasons.find((s) => blocksOf(state, s.id).length) || null;
}

// Everyone on a team in this season who has blocks, as "Team · name", their blocks primary first
export function seasonPeople(state, season) {
  if (!season) return [];
  const known = new Set(blocksOf(state, season.id).map((b) => b.id));
  const people = [];
  for (const team of teamsOf(state, season.id)) {
    for (const slot of team.slots) {
      const blockIds = slot.blockIds.filter((id) => known.has(id));
      if (!blockIds.length) continue;
      const who = slot.name || `${slot.alternate ? "Alternate" : "Member"} ${slot.number}`;
      people.push({ key: `${team.id}:${slot.alternate ? "a" : "m"}${slot.number}`, label: `${team.name} · ${who}`, blockIds });
    }
  }
  return people;
}

// Shared lists name books by Quiz's ids ("41-mark"); Karaoke's library names them ("Mark")
export function bookNames(seasons = []) {
  const names = new Map();
  for (const season of seasons) for (const book of season.books || []) names.set(book.id, book.name);
  return names;
}

function nameOf(names, id) {
  return names.get(id) || String(id).replace(/^\d+-/, "").replace(/(^|-)([a-z0-9])/g, (m, s, c) => (s ? " " : "") + c.toUpperCase());
}

const same = (a, b) => String(a).toLowerCase().replace(/\s+/g, " ").trim() === String(b).toLowerCase().replace(/\s+/g, " ").trim();

// The library's songs for these blocks: { keys, verses }, where keys are the songs to pick and
// verses narrows a song to the block's verses (by song key) when a block holds only part of it.
// sections are the library's sections, each { key, book, chapter, verseNumbers }.
export function selectionForBlocks(state, blockIds, sections, names = new Map()) {
  const ranges = blockIds.flatMap((id) => state?.blocks?.find((b) => b.id === id)?.ranges || []);
  const keys = [];
  const verses = {};
  for (const section of sections) {
    const own = section.verseNumbers || [];
    let whole = false;
    const wanted = new Set();
    for (const r of ranges) {
      if (r.chapter !== section.chapter || !same(nameOf(names, r.book), section.book)) continue;
      if (r.from == null) {
        whole = true;
        break;
      }
      for (const v of own) if (v >= r.from && v <= r.to) wanted.add(v);
    }
    if (whole) keys.push(section.key);
    else if (wanted.size) {
      keys.push(section.key);
      // Every verse the song has means no narrowing at all
      if (!own.every((v) => wanted.has(v))) verses[section.key] = [...wanted].sort((a, b) => a - b);
    }
  }
  return { keys, verses };
}

// When the shared blocks change, a playlist that follows blocks gets their new songs. Nothing changes
// while the list is still loading, when a block it follows is gone, or when the blocks would leave it
// with no songs. Returns the new { keys, verses } or null.
export function refreshSelection(blockIds, state, sections, names, { settled = true } = {}) {
  if (!settled || !blockIds?.length || !state) return null;
  if (!blockIds.every((id) => state.blocks.some((b) => b.id === id))) return null;
  const next = selectionForBlocks(state, blockIds, sections, names);
  return next.keys.length ? next : null;
}

export function sameSelection(a, b) {
  const keyOf = (s) => JSON.stringify([[...s.keys].sort(), Object.keys(s.verses).sort().map((k) => [k, s.verses[k]])]);
  return keyOf(a) === keyOf(b);
}

export function blockNamesFor(state, blockIds) {
  return (blockIds || []).map((id) => state?.blocks?.find((b) => b.id === id)?.name).filter(Boolean);
}
