import { test } from "node:test";
import assert from "node:assert/strict";
import { currentSeason, seasonPeople, bookNames, selectionForBlocks, refreshSelection, sameSelection } from "../assets/js/shared-blocks.js";
import { emptyState, putSeason, putBlock, putTeam, remove } from "../assets/js/teams/model.js";
import { SEASONS } from "../assets/js/teams/seasons.js";

function sample() {
  let s = emptyState();
  s = putSeason(s, { id: "s1", name: "2026-2027", yearId: "2026-current" }, 1);
  s = putBlock(s, { id: "b1", seasonId: "s1", name: "Block 1", order: 0, ranges: [{ book: "41-mark", chapter: 0 }, { book: "41-mark", chapter: 1 }] }, 1);
  s = putBlock(s, { id: "b2", seasonId: "s1", name: "Block 2", order: 1, ranges: [{ book: "41-mark", chapter: 2, from: 1, to: 12 }, { book: "60-1-peter", chapter: 1 }] }, 1);
  s = putTeam(s, { id: "t1", seasonId: "s1", name: "Eagles", slots: [{ number: 1, name: "Sam", blockIds: ["b2", "b1"] }, { number: 2, blockIds: [] }] }, 1);
  return s;
}

// Songs as the library's book tree gives them: whole chapters and verse-range songs
const sections = [
  { key: "Mark|1||", book: "Mark", chapter: 1, verseNumbers: [1, 2, 3] },
  { key: "Mark|2|1|14", book: "Mark", chapter: 2, verseNumbers: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14] },
  { key: "Mark|2|15|28", book: "Mark", chapter: 2, verseNumbers: [15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28] },
  { key: "1 Peter|1||", book: "1 Peter", chapter: 1, verseNumbers: [1, 2] },
  { key: "Mark|3||", book: "Mark", chapter: 3, verseNumbers: [1] },
];
const names = bookNames(SEASONS);

test("the season offered is the newest one with blocks, and people come from its teams", () => {
  const s = sample();
  assert.equal(currentSeason(s, SEASONS).id, "s1");
  assert.equal(currentSeason(null, SEASONS), null);
  assert.deepEqual(seasonPeople(s, currentSeason(s, SEASONS)).map((p) => [p.label, p.blockIds]), [["Eagles · Sam", ["b2", "b1"]]]);
});

test("a block picks the songs for its chapters and narrows a song to the block's verses", () => {
  const s = sample();
  assert.deepEqual(selectionForBlocks(s, ["b1"], sections, names), { keys: ["Mark|1||"], verses: {} });
  assert.deepEqual(selectionForBlocks(s, ["b2"], sections, names), {
    keys: ["Mark|2|1|14", "1 Peter|1||"],
    verses: { "Mark|2|1|14": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] },
  });
  assert.deepEqual(selectionForBlocks(s, ["b2", "b1"], sections, names).keys, ["Mark|1||", "Mark|2|1|14", "1 Peter|1||"]);
});

test("a playlist follows its blocks, but never loses songs while loading or when a block is gone", () => {
  let s = sample();
  assert.deepEqual(refreshSelection(["b1"], s, sections, names).keys, ["Mark|1||"]);
  assert.equal(refreshSelection(["b1"], s, sections, names, { settled: false }), null);
  assert.equal(refreshSelection(["b1"], remove(s, "b1", 2), sections, names), null);
  assert.equal(refreshSelection([], s, sections, names), null);
  s = putBlock(s, { ...s.blocks.find((b) => b.id === "b1"), ranges: [{ book: "41-mark", chapter: 9 }] }, 2);
  assert.equal(refreshSelection(["b1"], s, sections, names), null, "no songs for the new chapters: keep what it had");
  s = putBlock(s, { ...s.blocks.find((b) => b.id === "b1"), ranges: [{ book: "41-mark", chapter: 3 }] }, 3);
  assert.deepEqual(refreshSelection(["b1"], s, sections, names).keys, ["Mark|3||"]);
});

test("selections compare by songs and verses, not order", () => {
  assert.ok(sameSelection({ keys: ["a", "b"], verses: { a: [1] } }, { keys: ["b", "a"], verses: { a: [1] } }));
  assert.ok(!sameSelection({ keys: ["a"], verses: {} }, { keys: ["a"], verses: { a: [1] } }));
});
