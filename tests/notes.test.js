// @vitest-environment jsdom
// Notes: the format, placement and the only-notes check (public/notes.js), and the blocks and
// boxes the renderer makes (public/markdown.js). DOMPurify needs a DOM; jsdom gives one.
import DOMPurify from "dompurify";
import * as jsyaml from "js-yaml";
import markdownit from "markdown-it";
import { beforeAll, describe, expect, it } from "vitest";
import { configure } from "../public/config.js";
import {
  checked,
  decodeBreaks,
  deleteNote,
  encodeBreaks,
  formatNote,
  itemIndent,
  NoteError,
  parseNote,
  setNote,
} from "../public/notes.js";

/** @type {typeof import("../public/markdown.js")} */
let markdown;

beforeAll(async () => {
  configure({ REPO: "o/r", GITHUB_CLIENT_ID: "id", TODO_FILE: "notes/todo.md" });
  globalThis.markdownit = markdownit;
  globalThis.DOMPurify = DOMPurify;
  globalThis.jsyaml = jsyaml;
  markdown = await import("../public/markdown.js");
});

/** @param {string} source */
function targets(source) {
  return markdown.renderWithNotes(source, "notes/a.md", "repo").targets;
}

/**
 * Set the note on block `n` of `source`.
 * @param {string} source
 * @param {number} n
 * @param {string} text
 */
function noteOn(source, n, text) {
  return setNote(source, targets(source)[n], text);
}

describe("format", () => {
  it("parses a note line, a row note and a quote", () => {
    expect(parseNote("  <!-- note: hi there -->")).toEqual({
      lead: "  ",
      quote: "",
      text: "hi there",
    });
    expect(parseNote("| a | b | <!-- note: x \\| y -->")).toEqual({
      lead: "| a | b | ",
      quote: "",
      text: "x | y",
    });
    expect(parseNote('<!-- note "say \\"hi\\"": why -->')?.quote).toBe('say "hi"');
    expect(parseNote("text <!-- note: no -->")).toBeNull();
    expect(parseNote("<!-- default-sort: Due -->")).toBeNull();
  });

  it("writes line breaks as \\n and round-trips", () => {
    const text = "first  line\n\n\n\nsecond\\n literal | pipe --> end";
    const line = formatNote(text);
    expect(line).toBe("<!-- note: first line\\n\\nsecond\\\\n literal \\| pipe -- > end -->");
    expect(parseNote(line)?.text).toBe("first line\n\nsecond\\n literal | pipe -- > end");
    expect(decodeBreaks(encodeBreaks("a\nb\\n"))).toBe("a\nb\\n");
  });

  it("indents to a list item's content column", () => {
    expect(itemIndent("- a")).toBe("  ");
    expect(itemIndent("12. a")).toBe("    ");
    expect(itemIndent("-   a")).toBe("    ");
    expect(itemIndent("  * a")).toBe("    ");
  });
});

describe("placement", () => {
  it("adds a note line after a paragraph, below its notes", () => {
    const source = "# T\n\nPara one\nstill one\n\nPara two\n";
    expect(noteOn(source, 1, "first")).toBe(
      "# T\n\nPara one\nstill one\n<!-- note: first -->\n\nPara two\n",
    );
    const twoNotes = "Para\n<!-- note: a -->\n<!-- note: b -->\n\nNext\n";
    const [target] = targets(twoNotes);
    expect(target.note).toBe(1);
    expect(target.index).toBe(3);
    // One note per block: saving replaces the first.
    expect(setNote(twoNotes, target, "new")).toBe(
      "Para\n<!-- note: new -->\n<!-- note: b -->\n\nNext\n",
    );
  });

  it("indents a list item's note into the item", () => {
    const source = "- one\n- two\n  more\n\n1. three\n";
    expect(noteOn(source, 1, "x")).toBe("- one\n- two\n  more\n  <!-- note: x -->\n\n1. three\n");
    expect(noteOn(source, 2, "y")).toBe("- one\n- two\n  more\n\n1. three\n   <!-- note: y -->\n");
    const noted = noteOn(source, 0, "z");
    expect(targets(noted)[0].note).toBe(1);
    expect(markdown.renderWithNotes(noted, "a.md", "repo").html).toContain(
      '<li data-block="0" data-noted',
    );
  });

  it("appends a row note, replaces and deletes it", () => {
    const source = "| A | B |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |\n";
    const all = targets(source);
    expect(all.map((t) => t.row)).toEqual([false, true, true]);
    const noted = setNote(source, all[2], "check");
    expect(noted).toBe("| A | B |\n|---|---|\n| 1 | 2 |\n| 3 | 4 | <!-- note: check -->\n");
    const row = targets(noted)[2];
    expect(row.note).toBe(3);
    expect(setNote(noted, row, "again")).toContain("| 3 | 4 | <!-- note: again -->");
    expect(deleteNote(noted, row)).toBe(source);
  });

  it("deletes a note line", () => {
    const source = "Para\n<!-- note: a -->\n\nNext\n";
    expect(deleteNote(source, targets(source)[0])).toBe("Para\n\nNext\n");
  });

  it("keeps CRLF line endings", () => {
    const source = "Para\r\n\r\nNext\r\n";
    expect(noteOn(source, 0, "x")).toBe("Para\r\n<!-- note: x -->\r\n\r\nNext\r\n");
  });

  it("gives a fence a target and a raw HTML block none", () => {
    const source = "```\ncode\n```\n\n<div>\nraw\n</div>\n\nPara\n";
    expect(targets(source).map((t) => t.key)).toEqual(["```\ncode\n```", "Para"]);
  });

  it("refuses an empty note, and a change to anything but notes", () => {
    expect(() => noteOn("Para\n", 0, "  ")).toThrow(NoteError);
    expect(() => checked("a\nb\n", "a\nc\n")).toThrow(NoteError);
    expect(checked("a\n", "a\n<!-- note: x -->\n")).toBe("a\n<!-- note: x -->\n");
  });

  it("keys a block by its source without notes", () => {
    const noted = "Para\n<!-- note: a -->\n\n| A |\n|---|\n| 1 | <!-- note: r -->\n";
    expect(targets(noted).map((t) => t.key)).toEqual(["Para", "| A |\n|---|\n| 1 |", "| 1 |"]);
  });
});

describe("rendering", () => {
  it("shows notes as boxes and numbers the blocks", () => {
    const source = [
      "# Title",
      "",
      "Para",
      "<!-- note: look <here> -->",
      "",
      "| A | B |",
      "|---|---|",
      "| 1 | 2 | <!-- note: row -->",
      "",
      "```js",
      "x",
      "```",
    ].join("\n");
    const html = markdown.renderWithNotes(source, "a.md", "repo").html;
    expect(html).toContain('<h1 data-block="0" id="user-content-title">');
    expect(html).toContain('<p data-block="1" data-noted="">Para</p>');
    expect(html).toContain(
      '<div class="note" data-note-block="1"><div class="note-text">look &lt;here&gt;</div></div>',
    );
    expect(html).toContain('<div class="md-block" data-block="2">');
    expect(html).toContain('<tr data-block="3" data-noted="">');
    expect(html).toContain(
      '<tr class="note-row"><td colspan="2"><div class="note" data-note-block="3">',
    );
    expect(html).toContain('<div class="md-block" data-block="4">');
    // Without notes on, boxes show but blocks carry no numbers.
    const plain = markdown.render(source, "a.md", "repo");
    expect(plain).toContain('class="note"');
    expect(plain).not.toContain("data-block");
  });

  it("shows a quote from md-viewer above the text", () => {
    const html = markdown.render('Para\n<!-- note "the words": why -->\n', "a.md", "repo");
    expect(html).toContain(
      '<div class="note-quote">the words</div><div class="note-text">why</div>',
    );
  });
});

describe("front matter", () => {
  const front = ["---", "skills:", "  - one", "<!-- note: not a note -->", "---"];

  it("takes no notes", () => {
    const { html, targets } = markdown.renderWithNotes(front.join("\n"), "notes/a.md", "repo");
    expect(targets).toEqual([]);
    expect(html).toContain('class="front-matter"');
    expect(html).not.toContain("data-block");
  });

  it("leaves a note below it on the file's own line, with either line ending", () => {
    for (const newline of ["\n", "\r\n"]) {
      const source = [...front, "", "# T", "", "- a", "- b", ""].join(newline);
      const expected = [...front, "", "# T", "", "- a", "  <!-- note: hi -->", "- b", ""];
      expect(targets(source)).toHaveLength(3);
      expect(noteOn(source, 1, "hi")).toBe(expected.join(newline));
    }
  });
});
