// What the Blocks and Team builders edit, as plain data, and how it goes back into the shared list.
// Kept apart from the screens (builders.js) so it can be tested without a browser.

import { newId, putSeason, putBlock, putTeam, remove, blocksOf, LIMITS } from "./model.js";

// A season a site offers, built from its own data. For Quiz: a years.json entry plus the manifest.
//   { yearId, name, books: [{ id: "41-mark", name: "Mark", chapters: [{ number, verses }] }],
//     scope: { "41-mark": [1, 2, ...] } }   (scope missing = every chapter of every book)
export function seasonChapters(option) {
  const list = [];
  for (const book of option.books || []) {
    const allowed = option.scope ? new Set(option.scope[book.id] || []) : null;
    for (const ch of book.chapters || []) {
      if (ch.number === 0) continue; // the commentary is added to a block by hand
      if (allowed && !allowed.has(ch.number)) continue;
      list.push({ book: book.id, chapter: ch.number, verses: Number(ch.verses) || 0 });
    }
  }
  return list;
}

export function verseCount(range, books) {
  if (range.from != null) return range.to - range.from + 1;
  const book = (books || []).find((b) => b.id === range.book);
  return Number(book?.chapters.find((c) => c.number === range.chapter)?.verses) || 0;
}

// Splits the season's chapters, in order, into `count` blocks with verse totals as even as can be,
// never splitting a chapter (the stories stay together). Returns lists of ranges.
export function suggestSplit(chapters, count) {
  const n = chapters.length;
  const k = Math.max(1, Math.min(count, n || 1));
  if (!n) return Array.from({ length: count }, () => []);
  const prefix = [0];
  for (const c of chapters) prefix.push(prefix[prefix.length - 1] + Math.max(1, c.verses));
  const sum = (i, j) => prefix[j] - prefix[i];
  // best[p][i]: the smallest largest-block total for the first i chapters in p blocks
  const best = Array.from({ length: k + 1 }, () => Array(n + 1).fill(Infinity));
  const cut = Array.from({ length: k + 1 }, () => Array(n + 1).fill(0));
  best[0][0] = 0;
  for (let p = 1; p <= k; p += 1) {
    for (let i = p; i <= n; i += 1) {
      for (let j = p - 1; j < i; j += 1) {
        const cost = Math.max(best[p - 1][j], sum(j, i));
        if (cost < best[p][i]) {
          best[p][i] = cost;
          cut[p][i] = j;
        }
      }
    }
  }
  const groups = [];
  let end = n;
  for (let p = k; p >= 1; p -= 1) {
    const start = cut[p][end];
    groups.unshift(chapters.slice(start, end).map(({ book, chapter }) => ({ book, chapter })));
    end = start;
  }
  while (groups.length < count) groups.push([]);
  return groups;
}

// Splits one range in two at `verse` (the second part starts there), for moving part of a chapter
export function splitRange(range, verse, books) {
  const from = range.from ?? 1;
  const to = range.to ?? verseCount(range, books);
  if (!(verse > from && verse <= to)) return [range];
  return [
    { book: range.book, chapter: range.chapter, from, to: verse - 1 },
    { book: range.book, chapter: range.chapter, from: verse, to },
  ];
}

const defaultBlockName = (n) => `Block ${n}`;

export function blocksDraft(state, option, defaultCount = 6, blockName = defaultBlockName) {
  const season = state.seasons.find((s) => s.yearId && s.yearId === option.yearId);
  const blocks = season ? blocksOf(state, season.id) : [];
  if (blocks.length) {
    return {
      seasonId: season.id,
      seasonName: season.name,
      yearId: option.yearId,
      blocks: blocks.map((b) => ({ id: b.id, name: b.name, ranges: b.ranges.map((r) => ({ ...r })) })),
    };
  }
  const split = suggestSplit(seasonChapters(option), defaultCount);
  return {
    seasonId: season?.id || newId(),
    seasonName: season?.name || option.name,
    yearId: option.yearId,
    blocks: split.map((ranges, i) => ({ id: newId(), name: blockName(i + 1), ranges })),
  };
}

// Changes the number of blocks: new ones start empty; removed ones hand their chapters to the last kept block
export function resizeBlocks(draft, count, blockName = defaultBlockName) {
  const n = Math.max(1, Math.min(LIMITS.blocksPerSeason, Math.floor(count) || 1));
  const blocks = draft.blocks.map((b) => ({ ...b, ranges: [...b.ranges] }));
  while (blocks.length < n) blocks.push({ id: newId(), name: blockName(blocks.length + 1), ranges: [] });
  while (blocks.length > n) {
    const gone = blocks.pop();
    blocks[blocks.length - 1].ranges.push(...gone.ranges);
  }
  return { ...draft, blocks };
}

export function moveRange(draft, fromBlock, index, toBlock) {
  const blocks = draft.blocks.map((b) => ({ ...b, ranges: [...b.ranges] }));
  const [range] = blocks[fromBlock].ranges.splice(index, 1);
  if (range) blocks[toBlock].ranges.push(range);
  return { ...draft, blocks };
}

export function applyBlocksDraft(state, draft, now = Date.now()) {
  let next = state;
  if (!next.seasons.some((s) => s.id === draft.seasonId)) {
    next = putSeason(next, { id: draft.seasonId, name: draft.seasonName, yearId: draft.yearId }, now);
  }
  const keep = new Set(draft.blocks.map((b) => b.id));
  for (const old of blocksOf(next, draft.seasonId)) if (!keep.has(old.id)) next = remove(next, old.id, now);
  draft.blocks.forEach((b, order) => {
    next = putBlock(next, { id: b.id, seasonId: draft.seasonId, name: b.name, order, ranges: b.ranges }, now);
  });
  return next;
}

// --- Teams ---

export function teamDraft(state, teamId, seasonId) {
  const team = state.teams.find((t) => t.id === teamId);
  if (!team) {
    return {
      id: newId(),
      seasonId,
      name: "",
      type: "competition",
      members: Array.from({ length: 6 }, () => ({ name: "", blockIds: [] })),
      alternates: [{ name: "", blockIds: [] }],
      isNew: true,
    };
  }
  const row = (s) => ({ name: s.name || "", blockIds: [...s.blockIds] });
  return {
    id: team.id,
    seasonId: team.seasonId || seasonId,
    name: team.name,
    type: team.type,
    members: team.slots.filter((s) => !s.alternate).map(row),
    alternates: team.slots.filter((s) => s.alternate).map(row),
    isNew: false,
  };
}

export function applyTeamDraft(state, draft, now = Date.now()) {
  const members = draft.members.slice(0, LIMITS.members);
  const alternates = draft.alternates.slice(0, LIMITS.alternates);
  const slots = [
    ...members.map((m, i) => ({ number: i + 1, name: m.name || null, blockIds: m.blockIds.filter(Boolean) })),
    ...alternates.map((m, i) => ({ number: members.length + i + 1, alternate: true, name: m.name || null, blockIds: m.blockIds.filter(Boolean) })),
  ];
  const order = state.teams.find((t) => t.id === draft.id)?.order ?? state.teams.length;
  return putTeam(state, { id: draft.id, seasonId: draft.seasonId, name: draft.name || "Team", type: draft.type, order, slots }, now);
}
