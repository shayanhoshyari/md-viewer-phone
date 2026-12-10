// Notes: HTML comments ending a line of a markdown file, md-viewer's format, and the only edits
// the page makes to a file other than now.md. Ported from md-viewer's notes.py and its block
// targets in markdown.py. See DESIGN.md → Notes.

/** @typedef {import("markdown-it").Token} Token */

/**
 * A note as parsed from its line. `lead` is a note line's indent, or a row's text up to the note.
 * @typedef {{ lead: string, quote: string, text: string }} Note
 */

/**
 * Where one block's note goes, as 0-based lines. A row's note ends the row's line `index`; any
 * other block's new note line is inserted before line `index`, with `indent`. `note` is the
 * line of the block's (first) note, or -1. `key` is the block's source without notes, to find
 * the same block in a newer version of the file.
 * @typedef {{ index: number, indent: string, row: boolean, note: number, key: string }} Target
 */

const NOTE_RE =
  /^([ \t]*|.*\|[ \t]*)<!-- note(?: "((?:[^"\\]|\\.)*)")?:[ \t]*(.*?)[ \t]*-->[ \t]*$/;

export class NoteError extends Error {}

/**
 * @param {string} line
 * @returns {Note | null}
 */
export function parseNote(line) {
  const match = line.match(NOTE_RE);
  if (!match) return null;
  const quote = (match[2] ?? "").replace(/\\(.)/g, "$1");
  return { lead: match[1], quote, text: decodeBreaks(match[3].replaceAll("\\|", "|")) };
}

/** @param {Note} note */
export function onRow(note) {
  return note.lead.trim() !== "";
}

/**
 * `\n` is a line break; a longer run of backslashes before `n` loses one.
 * @param {string} text
 */
export function decodeBreaks(text) {
  return text.replace(/\\+n/g, (run) => (run.length === 2 ? "\n" : run.slice(1)));
}

/**
 * The text on one line, a line break written `\n`: spaces collapsed, blank runs cut to one,
 * trimmed.
 * @param {string} text
 */
export function encodeBreaks(text) {
  const lines = text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.split(/\s+/).filter(Boolean).join(" "));
  const joined = lines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/^\n+|\n+$/g, "");
  return joined.replace(/(\\+)n/g, "$1\\n").replaceAll("\n", "\\n");
}

/** @param {string} text */
function noClose(text) {
  let out = text;
  while (out.includes("-->")) out = out.replaceAll("-->", "-- >");
  return out;
}

/**
 * The note as it ends a line: `lead` is a note line's indent, or a row's line plus one space.
 * @param {string} text
 * @param {string} [quote]
 * @param {string} [lead]
 */
export function formatNote(text, quote = "", lead = "") {
  const body = noClose(encodeBreaks(text)).replaceAll("|", "\\|");
  const q = noClose(quote.split(/\s+/).filter(Boolean).join(" "))
    .replaceAll("\\", "\\\\")
    .replaceAll('"', '\\"')
    .replaceAll("|", "\\|");
  return `${lead}<!-- ${q ? `note "${q}"` : "note"}: ${body} -->`;
}

/**
 * The lines and the newline they use; a final newline leaves a last empty element.
 * @param {string} text
 * @returns {[string[], string]}
 */
function splitLines(text) {
  const newline = text.includes("\r\n") ? "\r\n" : "\n";
  return [text.split(newline), newline];
}

/**
 * A row's line once its note and the one space before it are gone.
 * @param {string} lead
 */
function rowWithoutNote(lead) {
  return lead.endsWith(" ") ? lead.slice(0, -1) : lead;
}

/** @param {string} text */
export function withoutNotes(text) {
  /** @type {string[]} */
  const kept = [];
  for (const line of splitLines(text)[0]) {
    const note = parseNote(line);
    if (!note) kept.push(line);
    else if (onRow(note)) kept.push(rowWithoutNote(note.lead));
  }
  return kept;
}

/**
 * @param {string[]} lines
 * @param {number} index
 */
function noteAt(lines, index) {
  const note = index >= 0 && index < lines.length ? parseNote(lines[index]) : null;
  if (!note) throw new NoteError(`line ${index + 1} is not a note`);
  return note;
}

/**
 * The new text, after making sure only notes differ from the old.
 * @param {string} old
 * @param {string} text
 */
export function checked(old, text) {
  const a = withoutNotes(old);
  const b = withoutNotes(text);
  if (a.length !== b.length || a.some((line, i) => line !== b[i])) {
    throw new NoteError("the edit would change more than notes");
  }
  return text;
}

/**
 * Write the block's note: replace the one it has, else add one.
 * @param {string} text
 * @param {Target} target
 * @param {string} noteText
 */
export function setNote(text, target, noteText) {
  if (!noteText.trim()) throw new NoteError("a note needs text");
  const [lines, newline] = splitLines(text);
  if (target.note >= 0) {
    const old = noteAt(lines, target.note);
    lines[target.note] = formatNote(noteText, "", old.lead);
  } else if (target.row) {
    lines[target.index] = formatNote(noteText, "", `${lines[target.index]} `);
  } else {
    lines.splice(target.index, 0, formatNote(noteText, "", target.indent));
  }
  return checked(text, lines.join(newline));
}

/**
 * @param {string} text
 * @param {Target} target
 */
export function deleteNote(text, target) {
  if (target.note < 0) throw new NoteError("this block has no note");
  const [lines, newline] = splitLines(text);
  const old = noteAt(lines, target.note);
  if (onRow(old)) lines[target.note] = rowWithoutNote(old.lead);
  else lines.splice(target.note, 1);
  return checked(text, lines.join(newline));
}

// ---- Blocks: which tokens can take a note, and where it goes ----

/**
 * Index of the token that closes the group opened at `start` (itself for a single token).
 * @param {Token[]} tokens
 * @param {number} start
 */
export function groupEnd(tokens, start) {
  const opening = tokens[start];
  if (opening.nesting !== 1) return start;
  for (let i = start + 1; i < tokens.length; i++) {
    if (tokens[i].nesting === -1 && tokens[i].level === opening.level) return i;
  }
  return tokens.length - 1;
}

const LIST_MARKER_RE = /^( {0,3})([-+*]|\d{1,9}[.)])( *)(.?)/;

/**
 * Spaces up to a list item's content column, so a note line stays inside the item.
 * @param {string} line
 */
export function itemIndent(line) {
  const match = line.match(LIST_MARKER_RE);
  if (!match) return "  ";
  const [, lead, marker, spaces, rest] = match;
  const gap = rest && spaces.length >= 1 && spaces.length <= 4 ? spaces.length : 1;
  return " ".repeat(lead.length + marker.length + gap);
}

/**
 * The 0-based line of a note token (marked by the renderer with `meta.note`), or -1.
 * @param {Token | undefined} token
 */
export function noteLine(token) {
  return token?.meta?.note && token.map ? token.map[0] : -1;
}

/**
 * [opening token, closing token, where its note goes] for each block that can take a note: the
 * top-level blocks, the items of top-level lists, and each table body row. A raw HTML block
 * takes none, since a line right after it joins it. A new note line goes below the notes
 * already after a block.
 * @param {Token[]} tokens
 * @param {string} source
 * @returns {[number, number, Target][]}
 */
export function noteTargets(tokens, source) {
  const lines = source.split("\n");
  /**
   * @param {number} start
   * @param {number} end
   */
  const lastLine = (start, end) => {
    let last = end;
    while (last > start + 1 && !lines[last - 1].trim()) last--;
    return last;
  };
  /**
   * The block's source without its notes, to find it again.
   * @param {number} start
   * @param {number} end
   */
  const keyOf = (start, end) => withoutNotes(lines.slice(start, end).join("\n")).join("\n");

  /** @type {[number, number, Target][]} */
  const targets = [];
  let previous = -1; // index in targets of the block that note lines below would belong to
  let index = 0;
  while (index < tokens.length) {
    const opening = tokens[index];
    const end = groupEnd(tokens, index);
    if (!opening.map) {
      previous = -1;
    } else if (opening.type === "html_block") {
      const line = noteLine(opening);
      if (previous >= 0 && line >= 0) {
        const [first, last, target] = targets[previous];
        targets[previous] = [
          first,
          last,
          { ...target, index: opening.map[1], note: target.note >= 0 ? target.note : line },
        ];
      } else previous = -1;
    } else if (opening.type === "bullet_list_open" || opening.type === "ordered_list_open") {
      let item = index + 1;
      while (item < end) {
        const itemEnd = groupEnd(tokens, item);
        const [start, stop] = tokens[item].map ?? [0, 0];
        const level = tokens[item].level + 1;
        let note = -1;
        for (const t of tokens.slice(item, itemEnd)) {
          if (t.level === level && noteLine(t) >= 0) {
            note = noteLine(t);
            break;
          }
        }
        const last = lastLine(start, stop);
        targets.push([
          item,
          itemEnd,
          {
            index: last,
            indent: itemIndent(lines[start]),
            row: false,
            note,
            key: keyOf(start, last),
          },
        ]);
        item = itemEnd + 1;
      }
      previous = -1;
    } else {
      const [start, stop] = opening.map;
      const last = lastLine(start, stop);
      targets.push([
        index,
        end,
        { index: last, indent: "", row: false, note: -1, key: keyOf(start, last) },
      ]);
      previous = targets.length - 1;
      if (opening.type === "table_open") targets.push(...rowTargets(tokens, index, end, lines));
    }
    index = end + 1;
  }
  return targets;
}

/**
 * One target per body row of the table between tokens `start` and `end`.
 * @param {Token[]} tokens
 * @param {number} start
 * @param {number} end
 * @param {string[]} lines
 * @returns {[number, number, Target][]}
 */
function rowTargets(tokens, start, end, lines) {
  /** @type {[number, number, Target][]} */
  const rows = [];
  let inBody = false;
  for (let index = start; index < end; index++) {
    const token = tokens[index];
    inBody = inBody || token.type === "tbody_open";
    if (!inBody || token.type !== "tr_open" || !token.map) continue;
    const close = groupEnd(tokens, index);
    const line = token.map[0];
    const hasNote = noteLine(tokens[close + 1]) === line;
    const note = parseNote(lines[line]);
    const key = note && onRow(note) ? rowWithoutNote(note.lead) : lines[line];
    rows.push([
      index,
      close,
      { index: line, indent: "", row: true, note: hasNote ? line : -1, key },
    ]);
  }
  return rows;
}
