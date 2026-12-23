// Markdown for the Life and Repo tabs: markdown-it (the vendored global `markdownit`) with raw
// HTML on, and its output sanitized by DOMPurify (the vendored global `DOMPurify`). Front matter
// is read by js-yaml (the vendored global `jsyaml`). See DESIGN.md → Life and Repo.

import { mermaidUrl } from "./diagrams.js";
import { groupEnd, noteLine, noteTargets, onRow, parseNote } from "./notes.js";
import { hashFor, resolve, slug } from "./routes.js";

/** @typedef {import("./routes.js").Tab} Tab */
/** @typedef {import("./notes.js").Target} Target */
/**
 * `notes` turns on `data-block` and fills `targets`, one per block that can take a note.
 * @typedef {{ path: string, tab: Tab, seen: Map<string, number>, notes: boolean, targets: Target[] }} Env
 */

const DEFAULT_SORT_RE = /^<!-- default-sort: (.+?)(?: (asc|desc))? -->$/;
const FENCE_RE = /^ {0,3}(`{3,}|~{3,})/;

/**
 * Keep a comment if it is a `default-sort` line, which the renderer turns into a sort on the
 * table that follows, or the note that ends its line.
 * @param {string} comment
 * @param {number} offset where it starts in `text`
 * @param {string} text
 */
function keepComment(comment, offset, text) {
  if (DEFAULT_SORT_RE.test(comment.trim())) return true;
  if (comment.includes("\n")) return false;
  const start = text.lastIndexOf("\n", offset - 1) + 1;
  const end = text.indexOf("\n", offset);
  const line = text.slice(start, end < 0 ? undefined : end);
  return parseNote(line) !== null && line.slice(offset - start + comment.length).trim() === "";
}

/**
 * Remove HTML comments outside fenced code, keeping `default-sort` lines and notes. A removed
 * comment leaves its line breaks, so line numbers stay those of the file, which notes need.
 * @param {string} source
 */
export function stripComments(source) {
  const out = [];
  /** @type {string[]} */
  let chunk = [];
  let fence = "";
  const flush = () => {
    if (chunk.length === 0) return;
    const joined = chunk.join("\n");
    const text = joined.replace(/<!--[\s\S]*?-->/g, (c, offset) =>
      keepComment(c, offset, joined) ? c : c.replace(/[^\n]/g, ""),
    );
    out.push(...text.split("\n"));
    chunk = [];
  };
  for (const line of source.replace(/\r\n?/g, "\n").split("\n")) {
    const match = line.match(FENCE_RE);
    if (fence) {
      out.push(line);
      if (match && match[1][0] === fence[0] && match[1].length >= fence.length) fence = "";
    } else if (match) {
      flush();
      fence = match[1];
      out.push(line);
    } else chunk.push(line);
  }
  flush();
  return out.join("\n");
}

/**
 * Split off YAML front matter, md-viewer's rule: from a first line `---` to the next `---` line.
 * Its lines are blanked in `body`, not removed, so line numbers stay those of the file, which
 * notes need. `yaml` is null without front matter.
 * @param {string} source
 * @returns {{ yaml: string | null, body: string }}
 */
export function splitFrontMatter(source) {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const end =
    lines[0].trim() === "---" ? lines.findIndex((l, i) => i > 0 && l.trim() === "---") : -1;
  if (end < 0) return { yaml: null, body: source };
  const body = [...lines.slice(0, end + 1).fill(""), ...lines.slice(end + 1)].join("\n");
  return { yaml: lines.slice(1, end).join("\n"), body };
}

/**
 * The front matter panel, or "" for empty front matter: one row per field, every value as text,
 * and YAML that isn't a set of fields as it is written.
 * @param {string} yaml
 */
function frontMatterHtml(yaml) {
  if (!yaml.trim()) return "";
  const esc = md.utils.escapeHtml;
  const { load, dump, FAILSAFE_SCHEMA: schema } = globalThis.jsyaml; // reads every value as text
  /** @param {unknown} value */
  const valueHtml = (value) => {
    if (typeof value === "string") return esc(value);
    if (Array.isArray(value) && value.length > 0 && value.every((v) => typeof v === "string")) {
      return `<ul>${value.map((v) => `<li>${esc(v)}</li>`).join("")}</ul>`;
    }
    return `<pre>${esc(dump(value, { schema }))}</pre>`;
  };
  let body = `<pre>${esc(yaml)}</pre>`;
  try {
    const fields = load(yaml, { schema });
    if (fields && typeof fields === "object" && !Array.isArray(fields)) {
      const rows = Object.entries(fields).map(
        ([key, value]) => `<dt>${esc(key)}</dt><dd>${valueHtml(value)}</dd>`,
      );
      body = `<dl>${rows.join("")}</dl>`;
    }
  } catch {
    // Not valid YAML: shown as written.
  }
  return `<aside class="front-matter" aria-label="Front matter">${body}</aside>\n`;
}

const md = globalThis.markdownit({ html: true, linkify: true });

// default-sort: an HTML block that is just the comment marks a header cell of the next table.
md.core.ruler.push("default_sort", (state) => {
  const tokens = state.tokens;
  for (let i = tokens.length - 1; i >= 0; i--) {
    if (tokens[i].type !== "html_block") continue;
    const match = tokens[i].content.trim().match(DEFAULT_SORT_RE);
    if (!match) continue;
    const column = match[1].trim().toLowerCase();
    if (tokens[i + 1]?.type === "table_open") {
      for (let j = i + 2; j < tokens.length && tokens[j].type !== "thead_close"; j++) {
        if (tokens[j].type === "th_open" && tokens[j + 1].content.trim().toLowerCase() === column) {
          tokens[j].attrSet("data-default-sort", match[2] || "asc");
          break;
        }
      }
    }
    tokens.splice(i, 1);
  }
});

// Task lists, as on GitHub: `[ ]` or `[x]` opening a list item becomes a read-only checkbox.
md.core.ruler.push("task_lists", (state) => {
  const tokens = state.tokens;
  for (let i = 2; i < tokens.length; i++) {
    const inline = tokens[i];
    if (inline.type !== "inline" || tokens[i - 2].type !== "list_item_open") continue;
    const first = inline.children?.[0];
    const match = first?.type === "text" && first.content.match(/^\[([ xX])\] /);
    if (!first || !match) continue;
    first.content = first.content.slice(match[0].length);
    const box = new state.Token("html_inline", "", 0);
    box.content = `<input type="checkbox" disabled${match[1] === " " ? "" : " checked"}> `;
    inline.children?.unshift(box);
    tokens[i - 2].attrJoin("class", "task");
  }
});

// Heading ids, as GitHub makes them, so links to #headings work.
md.core.ruler.push("heading_ids", (state) => {
  const env = /** @type {Env} */ (state.env);
  state.tokens.forEach((token, i) => {
    if (token.type !== "heading_open") return;
    const text = (state.tokens[i + 1].children ?? [])
      .filter((c) => c.type === "text" || c.type === "code_inline")
      .map((c) => c.content)
      .join("");
    token.attrSet("id", slug(text, env.seen));
  });
});

// Section numbers and contents, as md-viewer: H2–H6 numbered (`1.`, `1.1.`), after the ids, so
// the ids stay unnumbered; with two or more H2/H3, a collapsed contents list after the H1.
md.core.ruler.push("section_numbers", (state) => {
  const { path, tab } = /** @type {Env} */ (state.env);
  const tokens = state.tokens;
  const counters = [0, 0, 0, 0, 0, 0, 0];
  /** @type {string[]} */
  const items = [];
  let afterH1 = -1;
  tokens.forEach((token, i) => {
    if (token.type === "heading_close" && token.tag === "h1" && afterH1 < 0) afterH1 = i + 1;
    if (token.type !== "heading_open" || token.tag === "h1") return;
    const depth = Number(token.tag[1]);
    counters[depth]++;
    for (let deeper = depth + 1; deeper < 7; deeper++) counters[deeper] = 0;
    const number = `${counters.slice(2, depth + 1).join(".")}. `;
    const inline = tokens[i + 1];
    const text = new state.Token("text", "", 0);
    text.content = number;
    inline.children?.unshift(text);
    if (depth > 3) return;
    const label = (inline.children ?? [])
      .filter((c) => c.type === "text" || c.type === "code_inline")
      .map((c) => c.content)
      .join("");
    const href = hashFor(tab, path, token.attrGet("id") ?? "");
    const esc = md.utils.escapeHtml;
    items.push(`<li class="toc-d${depth}"><a href="${esc(href)}">${esc(label)}</a></li>`);
  });
  if (items.length < 2) return;
  const toc = new state.Token("html_block", "", 0);
  toc.content = `<div class="toc"><details><summary>Contents</summary><ul>${items.join("")}</ul></details></div>\n`;
  tokens.splice(Math.max(afterH1, 0), 0, toc);
});

/**
 * A note box; the block numbering adds `data-note-block`.
 * @param {import("./notes.js").Note} note
 */
function noteHtml(note) {
  const esc = md.utils.escapeHtml;
  const quote = note.quote ? `<div class="note-quote">${esc(note.quote)}</div>` : "";
  return `<div class="note">${quote}<div class="note-text">${esc(note.text)}</div></div>\n`;
}

// Notes (DESIGN.md → Notes): a note line becomes a box in place, a row's note a box in a
// full-width row under it. Note tokens get `meta.note`; their map is the note's line (for a
// row note, the row's).
md.core.ruler.push("note_boxes", (state) => {
  const lines = state.src.split("\n");
  const tokens = state.tokens;
  let columns = 0;
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    if (token.type === "html_block" && token.map) {
      const content = token.content.replace(/\n+$/, "");
      const note = content.includes("\n") ? null : parseNote(content);
      if (note && !onRow(note)) {
        token.content = noteHtml(note);
        token.meta = { note: true };
      }
    } else if (token.type === "thead_open") {
      const close = groupEnd(tokens, index);
      columns = tokens.slice(index, close).filter((t) => t.type === "th_open").length;
    } else if (token.type === "tr_open" && token.map && tokens[index - 1].type !== "thead_open") {
      const note = parseNote(lines[token.map[0]] ?? "");
      if (note && onRow(note)) {
        const box = new state.Token("html_block", "", 0);
        box.map = [token.map[0], token.map[1]];
        box.level = token.level;
        box.meta = { note: true };
        box.content = `<tr class="note-row"><td colspan="${columns}">${noteHtml(note)}</td></tr>\n`;
        tokens.splice(groupEnd(tokens, index) + 1, 0, box);
      }
    }
  }
});

// The block types whose renderer writes the opening token's attributes; any other block gets
// a wrapper to carry them.
const ATTR_OPENERS = new Set([
  ...["paragraph_open", "heading_open", "bullet_list_open", "ordered_list_open"],
  ...["list_item_open", "blockquote_open", "tr_open", "hr"],
]);

// Number the blocks that can take a note with `data-block` (`data-noted` if they have one) and
// their note boxes with `data-note-block`; keep the targets in env for the page.
md.core.ruler.push("note_targets", (state) => {
  const env = /** @type {Env} */ (state.env);
  if (!env.notes) return;
  const tokens = state.tokens;
  const targets = noteTargets(tokens, state.src);
  env.targets = targets.map(([, , target]) => target);
  /** @type {Map<number, import("markdown-it").Token>} */
  const boxes = new Map();
  for (const token of tokens) if (noteLine(token) >= 0) boxes.set(noteLine(token), token);
  for (let number = targets.length - 1; number >= 0; number--) {
    const [first, last, target] = targets[number];
    const box = target.note >= 0 ? boxes.get(target.note) : undefined;
    if (box) {
      box.content = box.content.replace(
        '<div class="note"',
        `<div class="note" data-note-block="${number}"`,
      );
    }
    const opening = tokens[first];
    if (ATTR_OPENERS.has(opening.type)) {
      opening.attrSet("data-block", String(number));
      if (box) opening.attrSet("data-noted", "");
      continue;
    }
    const before = new state.Token("html_block", "", 0);
    before.content = `<div class="md-block" data-block="${number}"${box ? " data-noted" : ""}>\n`;
    const after = new state.Token("html_block", "", 0);
    after.content = "</div>\n";
    tokens.splice(last + 1, 0, after);
    tokens.splice(first, 0, before);
  }
});

md.renderer.rules.link_open = (tokens, i, options, env, self) => {
  const token = tokens[i];
  const { path, tab } = /** @type {Env} */ (env);
  const target = resolve(path, token.attrGet("href") ?? "");
  if (target) {
    token.attrSet("href", hashFor(tab, target.path, target.anchor));
  } else {
    token.attrSet("target", "_blank");
    token.attrSet("rel", "noopener noreferrer");
  }
  return self.renderToken(tokens, i, options);
};

// Repo images are fetched by the page (the repo is private) and shown as blob: URLs.
md.renderer.rules.image = (tokens, i, options, env, self) => {
  const token = tokens[i];
  const { path } = /** @type {Env} */ (env);
  const target = resolve(path, token.attrGet("src") ?? "");
  if (target) {
    token.attrSet("data-repo-src", target.path);
    token.attrSet("src", "");
  }
  token.attrSet("alt", self.renderInlineAsText(token.children ?? [], options, env));
  return self.renderToken(tokens, i, options);
};

// Diagram fences: an image from a public service, then the source, collapsed. Mermaid's URL
// is written here; PlantUML's needs deflating, so the page fills it in (DESIGN.md → Life and
// Repo).
/** @type {Record<string, string>} */
const DIAGRAMS = { mermaid: "mermaid", plantuml: "plantuml", puml: "plantuml" };
const defaultFence = md.renderer.rules.fence;
md.renderer.rules.fence = (tokens, i, options, env, self) => {
  const token = tokens[i];
  const word = token.info.trim().split(/\s+/)[0].toLowerCase();
  const kind = Object.hasOwn(DIAGRAMS, word) ? DIAGRAMS[word] : "";
  if (!kind) {
    return defaultFence ? defaultFence(tokens, i, options, env, self) : "";
  }
  const esc = md.utils.escapeHtml;
  const src = kind === "mermaid" ? ` src="${esc(mermaidUrl(token.content))}"` : "";
  const alt = kind === "mermaid" ? "Mermaid diagram" : "PlantUML diagram";
  return (
    `<div class="diagram"><img alt="${alt}" data-diagram="${kind}"${src}>` +
    `<details><summary>Diagram source</summary><pre><code>${esc(token.content)}</code></pre>` +
    "</details></div>\n"
  );
};

md.renderer.rules.table_open = () => '<div class="table-wrap"><table>\n';
md.renderer.rules.table_close = () => "</table></div>\n";

// What may come through: markdown-it's own tags, plus the few HTML tags repo files use.
const PURIFY = {
  ALLOWED_TAGS: [
    ...["p", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "hr", "pre", "code", "div"],
    ...["ul", "ol", "li", "a", "em", "strong", "s", "img", "input"],
    ...["table", "thead", "tbody", "tr", "th", "td"],
    ...["details", "summary", "br", "kbd", "sub", "sup"],
    ...["aside", "dl", "dt", "dd"], // the front matter panel
  ],
  ALLOWED_ATTR: [
    ...["href", "title", "alt", "src", "id", "class", "target", "rel", "start", "open"],
    ...["type", "checked", "disabled", "width", "height", "colspan"],
  ],
  // Ids get GitHub's `user-content-` prefix, so a heading can't shadow a page global.
  SANITIZE_NAMED_PROPS: true,
};

const purify = globalThis.DOMPurify;
purify.addHook("afterSanitizeAttributes", (node) => {
  // The only input is the read-only task checkbox.
  if (node.nodeName === "INPUT") {
    node.setAttribute("type", "checkbox");
    node.setAttribute("disabled", "");
  }
  if (node.nodeName === "A" && node.hasAttribute("target")) {
    node.setAttribute("target", "_blank");
    node.setAttribute("rel", "noopener noreferrer");
  }
});

/**
 * Render markdown to sanitized HTML, without notes or a front matter panel: for a Now box, which
 * is only part of a file and may open with a `---` rule.
 * @param {string} source
 * @param {string} path the file's repo path
 * @param {Tab} tab the tab it is shown in
 */
export function render(source, path, tab) {
  return renderBody(source, path, tab, false).html;
}

/**
 * Render a repo markdown file to sanitized HTML: its front matter as a panel, then the document
 * with its blocks numbered for notes, and the targets of those blocks by number.
 * @param {string} source
 * @param {string} path
 * @param {Tab} tab
 * @param {boolean} [notes]
 */
export function renderWithNotes(source, path, tab, notes = true) {
  const { yaml, body } = splitFrontMatter(source);
  return renderBody(body, path, tab, notes, yaml === null ? "" : frontMatterHtml(yaml));
}

/**
 * @param {string} source
 * @param {string} path
 * @param {Tab} tab
 * @param {boolean} notes
 * @param {string} [above] HTML put above the document, sanitized with it
 */
function renderBody(source, path, tab, notes, above = "") {
  /** @type {Env} */
  const env = { path, tab, seen: new Map(), notes, targets: [] };
  const html = purify.sanitize(above + md.render(stripComments(source), env), PURIFY);
  return { html, targets: env.targets };
}
