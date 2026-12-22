// The Blocks builder and the Team builder: the same two screens on every PBEfocus.com site.
// Each opens as a <dialog> and saves through the site's connectTeams() client.
//
//   import { openBlocksBuilder, openTeamBuilder } from "./teams/builders.js";
//   openBlocksBuilder({ teams, seasons: [seasonOption], bookName });
//   openTeamBuilder({ teams, seasons: [seasonOption], people: ["Ana", "Ben"] });
//
// A season option is described in drafts.js. Styles: builders.css (uses the site's brand.css colors).

import { blocksOf, describeRanges, teamsOf, remove } from "./model.js";
import {
  blocksDraft, resizeBlocks, moveRange, splitRange, verseCount, suggestSplit, seasonChapters,
  applyBlocksDraft, teamDraft, applyTeamDraft,
} from "./drafts.js";

// Every word the builders show. A site with translations passes `text(key, vars)` (Score passes its
// own t()); otherwise these English words are used. {{name}} marks a value filled in.
export const ENGLISH = {
  blocks_title: "Blocks",
  teams_title: "Teams",
  season: "Season",
  block_count: "Number of blocks",
  split_for_me: "Split for me",
  blocks_hint: "Split for me keeps each chapter whole and evens out the verses. Move a chapter with its menu, or split it at a verse to move part of it.",
  block_name_label: "Name of block {{number}}",
  block_default_name: "Block {{number}}",
  verse_total: "{{count}} verses",
  no_chapters: "No chapters yet.",
  move_label: "Move {{range}} to",
  split_verse_label: "Split at verse",
  split: "Split",
  split_at_verse: "Split at a verse",
  unplaced: "Not in any block: {{list}}. Split for me puts every chapter in a block.",
  cancel: "Cancel",
  save_blocks: "Save blocks",
  team: "Team",
  new_team: "New team",
  blocks_first: "Set up blocks first to give each member a primary and a secondary block.",
  team_name: "Team name",
  team_type: "Type",
  competition: "Competition",
  practice: "Practice",
  members: "Members",
  members_hint: "up to 6: name, primary block, secondary block, and a third if needed",
  alternates: "Alternates",
  alternates_hint: "up to 2",
  member: "Member {{number}}",
  alternate: "Alternate {{number}}",
  name_label: "{{who}} name",
  primary_label: "{{who}} primary block",
  secondary_label: "{{who}} secondary block",
  third_label: "{{who}} third block",
  none: "None",
  remove: "Remove",
  remove_label: "Remove {{who}}",
  add_member: "Add a member",
  add_alternate: "Add an alternate",
  delete_team: "Delete team",
  delete_confirm: "Delete the team {{name}}? It goes from every PBEfocus.com site on this device.",
  save_team: "Save team",
  no_seasons: "No season with chapters is available yet.",
};

function englishText(key, vars = {}) {
  return String(ENGLISH[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, name) => String(vars[name] ?? ""));
}

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue;
    if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
    else if (key === "className") el.className = value;
    else el.setAttribute(key, value === true ? "" : value);
  }
  for (const child of children.flat()) if (child != null && child !== false) el.append(child);
  return el;
}

function openDialog(title, build) {
  const dialog = h("dialog", { className: "pbe-builder", "aria-labelledby": "pbe-builder-title" });
  const body = h("div", { className: "pbe-builder-body" });
  const close = () => {
    dialog.close();
    dialog.remove();
  };
  dialog.append(h("h2", { id: "pbe-builder-title" }, title), body);
  dialog.addEventListener("cancel", close);
  document.body.append(dialog);
  build(body, close);
  dialog.showModal();
  return close;
}

function bookNameFrom(option) {
  const names = new Map((option.books || []).map((b) => [b.id, b.name]));
  return (id) => names.get(id) || id;
}

function rangeLabel(range, bookName) {
  return describeRanges([range], bookName);
}

// --- Blocks builder ---

export function openBlocksBuilder({ teams, seasons, onSaved, text = englishText }) {
  let option = seasons[0];
  if (!option) return openDialog(text("blocks_title"), (body, close) => body.replaceChildren(h("p", {}, text("no_seasons")), h("div", { className: "pbe-builder-actions" }, h("button", { type: "button", onclick: close }, text("cancel")))));
  let draft = blocksDraft(teams.state, option, 6, (n) => text("block_default_name", { number: n }));
  let splitAt = null; // { block, index } of the range whose split box is open

  return openDialog(text("blocks_title"), (body, close) => {
    const render = () => {
      const bookName = bookNameFrom(option);
      const total = (b) => b.ranges.reduce((n, r) => n + verseCount(r, option.books), 0);
      const placed = new Set(draft.blocks.flatMap((b) => b.ranges.filter((r) => r.from == null).map((r) => `${r.book}:${r.chapter}`)));
      const unplaced = seasonChapters(option).filter((c) => !placed.has(`${c.book}:${c.chapter}`) && !draft.blocks.some((b) => b.ranges.some((r) => r.book === c.book && r.chapter === c.chapter)));

      body.replaceChildren(
        h("div", { className: "pbe-builder-row" },
          seasons.length > 1 &&
            h("label", {}, `${text("season")} `,
              h("select", { onchange: (e) => { option = seasons[Number(e.target.value)]; draft = blocksDraft(teams.state, option, 6, (n) => text("block_default_name", { number: n })); render(); } },
                seasons.map((s, i) => h("option", { value: String(i), selected: s === option }, s.name)))),
          h("label", {}, `${text("block_count")} `,
            h("input", { type: "number", min: "1", max: "20", value: String(draft.blocks.length), className: "pbe-builder-count",
              onchange: (e) => { draft = resizeBlocks(draft, Number(e.target.value), (n) => text("block_default_name", { number: n })); render(); } })),
          h("button", { type: "button", onclick: () => {
            const groups = suggestSplit(seasonChapters(option), draft.blocks.length);
            draft = { ...draft, blocks: draft.blocks.map((b, i) => ({ ...b, ranges: groups[i] })) };
            render();
          } }, text("split_for_me"))),
        h("p", { className: "pbe-builder-hint" }, text("blocks_hint")),
        h("ol", { className: "pbe-builder-blocks" },
          draft.blocks.map((block, bi) =>
            h("li", { className: "pbe-builder-block" },
              h("div", { className: "pbe-builder-row" },
                h("input", { type: "text", value: block.name, "aria-label": text("block_name_label", { number: bi + 1 }), maxlength: "60",
                  oninput: (e) => { block.name = e.target.value; } }),
                h("span", { className: "pbe-builder-total" }, text("verse_total", { count: total(block) }))),
              block.ranges.length === 0 && h("p", { className: "pbe-builder-hint" }, text("no_chapters")),
              h("ul", {},
                block.ranges.map((range, ri) =>
                  h("li", { className: "pbe-builder-range" },
                    h("span", {}, rangeLabel(range, bookName)),
                    h("label", {},
                      h("select", { "aria-label": text("move_label", { range: rangeLabel(range, bookName) }), onchange: (e) => { draft = moveRange(draft, bi, ri, Number(e.target.value)); render(); } },
                        draft.blocks.map((b, i) => h("option", { value: String(i), selected: i === bi }, b.name || text("block_default_name", { number: i + 1 }))))),
                    splitAt?.block === bi && splitAt?.index === ri
                      ? h("span", {},
                          h("input", { type: "number", min: "2", className: "pbe-builder-count", "aria-label": text("split_verse_label"), id: "pbe-split-verse" }),
                          h("button", { type: "button", onclick: () => {
                            const verse = Number(document.getElementById("pbe-split-verse").value);
                            const parts = splitRange(range, verse, option.books);
                            block.ranges.splice(ri, 1, ...parts);
                            splitAt = null;
                            render();
                          } }, text("split")))
                      : h("button", { type: "button", className: "pbe-builder-link", onclick: () => { splitAt = { block: bi, index: ri }; render(); } }, text("split_at_verse")))))))),
        unplaced.length > 0 &&
          h("p", { className: "pbe-builder-hint" }, text("unplaced", { list: describeRanges(unplaced, bookName) })),
        h("div", { className: "pbe-builder-actions" },
          h("button", { type: "button", onclick: close }, text("cancel")),
          h("button", { type: "button", className: "pbe-builder-primary", onclick: () => {
            teams.update((state) => applyBlocksDraft(state, draft));
            onSaved?.();
            close();
          } }, text("save_blocks"))));
    };
    render();
  });
}

// --- Team builder ---

export function openTeamBuilder({ teams, seasons, people = [], teamId = null, onSaved, text = englishText }) {
  const option = seasons[0];
  const seasonOf = () => teams.state.seasons.find((s) => s.yearId === option?.yearId);
  let current = teamId;
  let draft = teamDraft(teams.state, current, seasonOf()?.id || null);

  return openDialog(text("teams_title"), (body, close) => {
    const render = () => {
      const season = seasonOf();
      const blocks = season ? blocksOf(teams.state, season.id) : [];
      const list = teamsOf(teams.state, season?.id);
      const blockSelect = (row, slot, label) =>
        h("select", { "aria-label": label, onchange: (e) => { row.blockIds[slot] = e.target.value; row.blockIds = row.blockIds.filter((id, i) => id || i < slot); } },
          h("option", { value: "" }, text("none")),
          blocks.map((b) => h("option", { value: b.id, selected: row.blockIds[slot] === b.id }, b.name)));
      const memberRow = (row, index, kind) => {
        const who = text(kind, { number: index + 1 });
        return h("li", { className: "pbe-builder-member" },
          h("input", { type: "text", value: row.name, maxlength: "60", list: people.length ? "pbe-people" : null,
            "aria-label": text("name_label", { who }), placeholder: who, oninput: (e) => { row.name = e.target.value; } }),
          blockSelect(row, 0, text("primary_label", { who })),
          blockSelect(row, 1, text("secondary_label", { who })),
          blockSelect(row, 2, text("third_label", { who })),
          h("button", { type: "button", className: "pbe-builder-link", "aria-label": text("remove_label", { who }), onclick: () => {
            (kind === "member" ? draft.members : draft.alternates).splice(index, 1);
            render();
          } }, text("remove")));
      };

      body.replaceChildren(
        list.length > 0 &&
          h("div", { className: "pbe-builder-row" },
            h("label", {}, `${text("team")} `,
              h("select", { onchange: (e) => { current = e.target.value || null; draft = teamDraft(teams.state, current, season?.id || null); render(); } },
                h("option", { value: "", selected: !current }, text("new_team")),
                list.map((t) => h("option", { value: t.id, selected: t.id === current }, t.name))))),
        !blocks.length && h("p", { className: "pbe-builder-hint" }, text("blocks_first")),
        h("div", { className: "pbe-builder-row" },
          h("label", {}, `${text("team_name")} `, h("input", { type: "text", value: draft.name, maxlength: "60", oninput: (e) => { draft.name = e.target.value; } })),
          h("label", {}, `${text("team_type")} `,
            h("select", { onchange: (e) => { draft.type = e.target.value; } },
              h("option", { value: "competition", selected: draft.type === "competition" }, text("competition")),
              h("option", { value: "practice", selected: draft.type === "practice" }, text("practice"))))),
        people.length > 0 && h("datalist", { id: "pbe-people" }, people.map((name) => h("option", { value: name }))),
        h("h3", {}, `${text("members")} `, h("span", { className: "pbe-builder-hint" }, text("members_hint"))),
        h("ol", { className: "pbe-builder-members" }, draft.members.map((row, i) => memberRow(row, i, "member"))),
        draft.members.length < 6 && h("button", { type: "button", onclick: () => { draft.members.push({ name: "", blockIds: [] }); render(); } }, text("add_member")),
        h("h3", {}, `${text("alternates")} `, h("span", { className: "pbe-builder-hint" }, text("alternates_hint"))),
        h("ol", { className: "pbe-builder-members" }, draft.alternates.map((row, i) => memberRow(row, i, "alternate"))),
        draft.alternates.length < 2 && h("button", { type: "button", onclick: () => { draft.alternates.push({ name: "", blockIds: [] }); render(); } }, text("add_alternate")),
        h("div", { className: "pbe-builder-actions" },
          !draft.isNew && h("button", { type: "button", className: "pbe-builder-danger", onclick: () => {
            if (!window.confirm(text("delete_confirm", { name: draft.name }))) return;
            teams.update((state) => remove(state, draft.id));
            onSaved?.();
            close();
          } }, text("delete_team")),
          h("button", { type: "button", onclick: close }, text("cancel")),
          h("button", { type: "button", className: "pbe-builder-primary", onclick: () => {
            teams.update((state) => applyTeamDraft(state, { ...draft, seasonId: draft.seasonId || seasonOf()?.id || null }));
            onSaved?.();
            close();
          } }, text("save_team"))));
    };
    render();
  });
}
