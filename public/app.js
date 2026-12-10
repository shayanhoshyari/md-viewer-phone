// The phone page: tabs, Now's sync and Commit, and the read-only Life and Repo views.
// See DESIGN.md → The page.

import { config, folderOf, loadConfig } from "./config.js";
import { plantumlUrl } from "./diagrams.js";
import {
  BRANCH,
  contentsPath,
  decodeBase64,
  encodeBase64,
  finishSignIn,
  gh,
  load,
  repoPath,
  SignedOut,
  save,
  signedIn,
  signIn,
  signOut,
} from "./github.js";
import { render, renderWithNotes } from "./markdown.js";
import { deleteNote, NoteError, parseNote, setNote } from "./notes.js";
import {
  empty,
  hasMarkers,
  links,
  merge,
  rebuild,
  SECTIONS,
  same,
  split,
  toggleTask,
} from "./now.js";
import { githubUrl, hashFor, hasNow, home, lifeFolder, listed, parse, tabs } from "./routes.js";

/** @typedef {import("./routes.js").Route} Route */
/** @typedef {import("./now.js").Sections} Sections */
/** @typedef {{ text: string, sha: string }} Base */
/** @typedef {{ sha: string, entries: [string, number][] }} Tree */
/** @typedef {import("./notes.js").Target} Target */
/**
 * A markdown file as shown: its text and blob sha ("" when it can take no notes).
 * @typedef {{ path: string, text: string, sha: string }} MdFile
 */

const IMAGE_TYPES = /** @type {Record<string, string>} */ ({
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
});

/** @param {string} path */
function baseName(path) {
  return path.slice(path.lastIndexOf("/") + 1);
}

/**
 * A commit message from the phone: `<folder>: <what> <file> from the phone`.
 * @param {string} path
 * @param {string} [what] such as `note on `
 */
function commitMessage(path, what = "") {
  const text = `${what}${baseName(path)} from the phone`;
  const folder = baseName(folderOf(path));
  return folder ? `${folder}: ${text}` : text;
}

/** @param {string} id */
function $(id) {
  const element = document.getElementById(id);
  if (!element) throw new Error(`#${id} missing`);
  return element;
}

/** The text box of each section, by key; their ids are `now-<key>`. */
const sectionBoxes = SECTIONS.map(
  ([key]) => /** @type {[keyof Sections, HTMLTextAreaElement]} */ ([key, $(`now-${key}`)]),
);
const commitButton = /** @type {HTMLButtonElement} */ ($("now-commit"));
const discardButton = /** @type {HTMLButtonElement} */ ($("now-discard"));
const content = $("view-content");

/**
 * @param {string} id
 * @param {string} text
 * @param {boolean} [error]
 */
function status(id, text, error = false) {
  const element = $(id);
  element.textContent = text;
  element.classList.toggle("error", error);
}

/** @param {unknown} error */
function message(error) {
  if (error instanceof SignedOut) return "Signed out: sign in again.";
  if (error instanceof TypeError) return "Offline? Couldn't reach GitHub.";
  return error instanceof Error ? error.message : String(error);
}

// ---- Sign-in ----

function showAuth() {
  const inside = signedIn();
  $("sign-in").hidden = inside;
  $("sign-out").hidden = !inside;
}

/** @param {unknown} error */
function handle(error, statusId = "now-status") {
  if (error instanceof SignedOut) showAuth();
  status(statusId, message(error), true);
}

$("sign-in-button").addEventListener("click", () => {
  signIn().catch((error) => {
    const element = $("sign-in-error");
    element.hidden = false;
    element.textContent = message(error);
  });
});

$("sign-out").addEventListener("click", () => {
  signOut();
  save("tree", null);
  shown = "";
  showAuth();
  route();
});

// ---- The GitHub link ----

const copyLink = $("copy-link");

/**
 * Point the top bar's GitHub button at what is shown; "" hides it. The link is ready before the
 * tap, as iOS refuses a clipboard write that comes after an await.
 * @param {string} url
 */
function setLink(url) {
  copyLink.dataset.copy = url;
  copyLink.hidden = url === "";
}

copyLink.addEventListener("click", () => {
  const url = copyLink.dataset.copy;
  if (!url) return;
  navigator.clipboard.writeText(url).then(
    () => {
      copyLink.classList.add("copied");
      setTimeout(() => copyLink.classList.remove("copied"), 1200);
    },
    () => {},
  );
});

// ---- Now ----

/** @returns {Sections} */
function boxes() {
  const sections = empty();
  for (const [key, box] of sectionBoxes) sections[key] = box.value;
  return sections;
}

/**
 * The tappable links under a box, since a textarea can't hold links itself.
 * @param {HTMLTextAreaElement} box
 */
function showLinks(box) {
  const row = $(`${box.id}-links`);
  row.replaceChildren(
    ...links(box.value, location.origin, config.folder).map(({ href, label, inside }) => {
      const link = document.createElement("a");
      link.href = href;
      link.textContent = label;
      if (!inside) {
        link.target = "_blank";
        link.rel = "noopener noreferrer";
      }
      return link;
    }),
  );
  row.hidden = row.childElementCount === 0;
}

/** The boxes as last read from or committed to GitHub; empty before the first read. */
function baseSections() {
  /** @type {Base | null} */
  const base = load("base");
  return base ? split(base.text) : empty();
}

/** Show or hide the "Not committed" mark and Discard, by whether the boxes differ from base. */
function showDirty() {
  const dirty = !same(boxes(), baseSections());
  $("now-dirty").hidden = !dirty;
  discardButton.hidden = !dirty;
  if (!dirty) disarmDiscard();
}

/**
 * Make a box as tall as its text, so the page scrolls rather than the box. In focus mode the
 * stylesheet sizes it instead.
 * @param {HTMLTextAreaElement} box
 */
function grow(box) {
  if (focused || box.offsetParent === null) return;
  const y = window.scrollY;
  box.style.height = "auto";
  box.style.height = `${box.scrollHeight + 2}px`;
  window.scrollTo(window.scrollX, y);
}

function growAll() {
  for (const [, box] of sectionBoxes) grow(box);
}

/**
 * Fill the boxes, a missing section as empty (a `mine` saved before it existed).
 * @param {Partial<Sections>} sections
 */
function fillBoxes(sections) {
  for (const [key, box] of sectionBoxes) {
    box.value = sections[key] ?? "";
    showLinks(box);
    grow(box);
    refreshPreview(box);
  }
}

/** @param {Sections} sections */
function setBoxes(sections) {
  fillBoxes(sections);
  save("mine", boxes());
  showDirty();
}

/**
 * After a box's text changed, by typing or a tap in Preview.
 * @param {HTMLTextAreaElement} box
 */
function edited(box) {
  save("mine", boxes());
  showLinks(box);
  grow(box);
  showDirty();
}

for (const [, box] of sectionBoxes) {
  box.addEventListener("input", () => edited(box));
  box.addEventListener("focus", () => enterFocus(box));
}

window.addEventListener("resize", growAll);

// ---- Focus mode and Preview ----

/**
 * The box in focus mode, filling the visible screen; null when none is.
 * @type {HTMLTextAreaElement | null}
 */
let focused = null;

/** @param {HTMLTextAreaElement} box */
function wrapOf(box) {
  return $(`${box.id}-box`);
}

/** Fit Now to the visible screen, above the keyboard. */
function fitToScreen() {
  if (!focused) return;
  const view = window.visualViewport;
  const now = $("now");
  now.style.top = `${view ? view.offsetTop : 0}px`;
  now.style.height = `${view ? view.height : window.innerHeight}px`;
}

window.visualViewport?.addEventListener("resize", fitToScreen);
window.visualViewport?.addEventListener("scroll", fitToScreen);

/** @param {HTMLTextAreaElement} box */
function enterFocus(box) {
  if (focused === box) return;
  if (focused) leaveFocus();
  focused = box;
  wrapOf(box).classList.add("focused");
  document.body.classList.add("focus");
  fitToScreen();
}

/** Leave focus mode: only Done does, or leaving the Now tab; a blur doesn't. */
function leaveFocus() {
  const box = focused;
  if (!box) return;
  showPreview(box, false);
  focused = null;
  wrapOf(box).classList.remove("focused");
  document.body.classList.remove("focus");
  const now = $("now");
  now.style.top = "";
  now.style.height = "";
  box.blur();
  growAll();
  if (!$("now").hidden) wrapOf(box).scrollIntoView({ block: "start" });
}

/** @param {HTMLTextAreaElement} box */
function previewOf(box) {
  return $(`${box.id}-preview`);
}

/**
 * Show a box's markdown rendered, or its text again. Only the task checkboxes can be changed
 * in the preview: a tap flips that task in the text.
 * @param {HTMLTextAreaElement} box
 * @param {boolean} on
 */
function showPreview(box, on) {
  const preview = previewOf(box);
  preview.hidden = !on;
  box.hidden = on;
  const button = wrapOf(box).querySelector(".box-preview");
  if (button) button.textContent = on ? "Edit" : "Preview";
  if (on) {
    box.blur();
    refreshPreview(box);
  } else preview.replaceChildren();
}

/**
 * Render a box's preview, if shown.
 * @param {HTMLTextAreaElement} box
 */
function refreshPreview(box) {
  const preview = previewOf(box);
  if (preview.hidden) return;
  // Safe: render sanitizes its output with DOMPurify (DESIGN.md → Security).
  preview.innerHTML = render(box.value, config.nowFile, "life");
  preview.querySelectorAll('input[type="checkbox"]').forEach((input, i) => {
    /** @type {HTMLInputElement} */ (input).disabled = false;
    input.addEventListener("change", () => {
      box.value = toggleTask(box.value, i);
      edited(box);
      refreshPreview(box);
    });
  });
  loadImages(preview);
}

for (const [, box] of sectionBoxes) {
  const wrap = wrapOf(box);
  wrap.querySelector(".box-preview")?.addEventListener("click", () => {
    if (previewOf(box).hidden) showPreview(box, true);
    else {
      showPreview(box, false);
      box.focus();
    }
  });
  wrap.querySelector(".box-done")?.addEventListener("click", leaveFocus);
}

// Discard takes two taps: the first arms it for a few seconds, the second resets the boxes.
/** @type {ReturnType<typeof setTimeout> | undefined} */
let discardTimer;

function disarmDiscard() {
  clearTimeout(discardTimer);
  discardTimer = undefined;
  discardButton.textContent = "Discard";
}

discardButton.addEventListener("click", () => {
  if (busy) return;
  if (discardTimer === undefined) {
    discardButton.textContent = "Tap again to discard";
    discardTimer = setTimeout(disarmDiscard, 4000);
    return;
  }
  disarmDiscard();
  setBoxes(baseSections());
  status("now-status", "Discarded the changes on this phone.");
});

let busy = false;

/**
 * Run one Now task at a time, with Commit disabled meanwhile.
 * @param {() => Promise<void>} task
 */
async function exclusive(task) {
  if (busy) return;
  busy = true;
  commitButton.disabled = true;
  try {
    await task();
  } catch (error) {
    handle(error);
  } finally {
    busy = false;
    commitButton.disabled = false;
  }
}

/** @returns {Promise<Base>} */
async function fetchNow() {
  const reply = await gh(contentsPath(config.nowFile));
  if (!reply.ok) throw new Error(`Couldn't read ${config.nowFile}: GitHub said ${reply.status}.`);
  const data = await reply.json();
  return { text: decodeBase64(data.content), sha: data.sha };
}

/** Bring the boxes up to date with GitHub's NOW_FILE, merging local edits. Returns a message. */
async function sync() {
  const remote = await fetchNow();
  /** @type {Base | null} */
  const base = load("base");
  if (base && base.sha === remote.sha) return "Up to date.";
  const merged = merge(base ? split(base.text) : empty(), boxes(), split(remote.text));
  save("base", remote);
  setBoxes(merged);
  return merged.conflicts
    ? "GitHub and the phone changed the same section: fix the marked text, then Commit."
    : "Updated from GitHub.";
}

function syncNow() {
  if (!signedIn() || !hasNow()) return Promise.resolve();
  return exclusive(async () => {
    status("now-status", "Checking GitHub…");
    status("now-status", await sync());
  });
}

commitButton.addEventListener("click", () => {
  if (!signedIn()) {
    status("now-status", "Sign in first; your text is kept on this phone.", true);
    return;
  }
  exclusive(async () => {
    const mine = boxes();
    if (SECTIONS.some(([key]) => hasMarkers(mine[key]))) {
      status("now-status", "Remove the <<<<<<< ======= >>>>>>> lines first.", true);
      return;
    }
    /** @type {Base | null} */
    const base = load("base");
    if (!base) {
      status("now-status", `${await sync()} Check it, then Commit again.`);
      return;
    }
    const { header, ...committed } = split(base.text);
    if (same(mine, committed)) {
      status("now-status", "Nothing to commit.");
      return;
    }
    const text = rebuild(header, mine);
    status("now-status", "Committing…");
    const reply = await gh(contentsPath(config.nowFile), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: commitMessage(config.nowFile),
        content: encodeBase64(text),
        sha: base.sha,
        branch: BRANCH,
      }),
    });
    if (reply.status === 409 || reply.status === 422) {
      status("now-status", `GitHub moved on. ${await sync()} Check it, then Commit again.`);
      return;
    }
    if (!reply.ok) throw new Error(`Commit failed: GitHub said ${reply.status}.`);
    const data = await reply.json();
    save("base", { text, sha: data.content.sha });
    showDirty();
    status("now-status", "Committed.");
  });
});

// ---- Life and Repo ----

/** @type {Promise<Map<string, number>> | null} */
let treePromise = null;

/** The repo's file list, path → 1 for a folder or 0 for a file, cached by tree sha. */
function tree() {
  treePromise ??= (async () => {
    const branch = await gh(`${repoPath()}/branches/${BRANCH}`);
    if (!branch.ok) throw new Error(`Couldn't read the repo: GitHub said ${branch.status}.`);
    const sha = (await branch.json()).commit.commit.tree.sha;
    /** @type {Tree | null} */
    let cached = load("tree");
    if (!cached || cached.sha !== sha) {
      const reply = await gh(`${repoPath()}/git/trees/${sha}?recursive=1`);
      if (!reply.ok) throw new Error(`Couldn't list the repo: GitHub said ${reply.status}.`);
      /** @type {{ tree: { path: string, type: string }[] }} */
      const data = await reply.json();
      cached = {
        sha,
        entries: data.tree
          .filter((e) => e.type !== "commit")
          .map((e) => [e.path, e.type === "tree" ? 1 : 0]),
      };
      try {
        save("tree", cached);
      } catch {
        // Too big for storage: keep it for this open only.
      }
    }
    return new Map(cached.entries);
  })();
  treePromise.catch(() => {
    treePromise = null;
  });
  return treePromise;
}

/** @param {string} path */
async function raw(path) {
  const reply = await gh(contentsPath(path), { raw: true });
  if (!reply.ok) throw new Error(`Couldn't read ${path}: GitHub said ${reply.status}.`);
  return reply;
}

/** @param {string} path */
function extension(path) {
  const name = path.slice(path.lastIndexOf("/") + 1);
  return name.includes(".") ? name.slice(name.lastIndexOf(".") + 1).toLowerCase() : "";
}

/** @type {string[]} */
const blobUrls = [];

/** @param {Blob} blob */
function blobUrl(blob) {
  const url = URL.createObjectURL(blob);
  blobUrls.push(url);
  return url;
}

/**
 * @param {string} path
 * @param {string} type
 */
async function imageUrl(path, type) {
  const bytes = await (await raw(path)).arrayBuffer();
  return blobUrl(new Blob([bytes], { type }));
}

/**
 * Fetch and show the repo images in rendered markdown.
 * @param {HTMLElement} root
 */
function loadImages(root) {
  for (const img of root.querySelectorAll("img[data-repo-src]")) {
    const path = img.getAttribute("data-repo-src") ?? "";
    const type = IMAGE_TYPES[extension(path)];
    if (!type) continue;
    imageUrl(path, type).then(
      (url) => img.setAttribute("src", url),
      () => img.classList.add("broken"),
    );
  }
  loadDiagrams(root);
}

/**
 * A diagram that can't be shown: outline it and open its source.
 * @param {Element} img
 */
function diagramFailed(img) {
  img.classList.add("broken");
  const details = img.parentElement?.querySelector("details");
  if (details) details.open = true;
}

/**
 * Watch the diagram images in rendered markdown for failures, and fill in PlantUML's, whose
 * URL needs the text deflated. The node may be gone by then (Now's preview re-renders).
 * @param {HTMLElement} root
 */
function loadDiagrams(root) {
  for (const img of root.querySelectorAll(".diagram > img")) {
    img.addEventListener("error", () => diagramFailed(img));
    if (img.getAttribute("data-diagram") !== "plantuml") continue;
    const text = img.parentElement?.querySelector("code")?.textContent ?? "";
    plantumlUrl(text).then(
      (url) => {
        if (img.isConnected) img.setAttribute("src", url);
      },
      () => diagramFailed(img),
    );
  }
}

// Tap a table header to sort by that column: ascending, descending, then the file's order.
// Empty cells stay last, and a row's note stays under it. A header with data-default-sort is
// sorted that way on load.
/** @param {HTMLElement} root */
function sortableTables(root) {
  for (const table of root.querySelectorAll("table")) {
    const body = table.tBodies[0];
    if (!body) continue;
    const original = Array.from(body.rows).filter((row) => !row.classList.contains("note-row"));
    const headers = Array.from(table.querySelectorAll("thead th"));
    /**
     * @param {HTMLElement} th
     * @param {number} col
     * @param {string} dir
     */
    const sortBy = (th, col, dir) => {
      for (const h of headers) delete (/** @type {HTMLElement} */ (h).dataset.sort);
      const rows = original.slice();
      if (dir) {
        th.dataset.sort = dir;
        rows.sort((a, b) => {
          const x = a.cells[col]?.textContent?.trim() ?? "";
          const y = b.cells[col]?.textContent?.trim() ?? "";
          if (!x || !y) return (x ? 0 : 1) - (y ? 0 : 1);
          const c = x.localeCompare(y, undefined, { numeric: true, sensitivity: "base" });
          return dir === "asc" ? c : -c;
        });
      }
      closeNoteUi();
      for (const row of rows) {
        const next = row.nextElementSibling;
        body.appendChild(row);
        if (next?.classList.contains("note-row")) body.appendChild(next);
      }
    };
    headers.forEach((h, col) => {
      const th = /** @type {HTMLElement} */ (h);
      th.addEventListener("click", () => {
        const next = /** @type {Record<string, string>} */ ({ "": "asc", asc: "desc", desc: "" });
        sortBy(th, col, next[th.dataset.sort ?? ""]);
      });
      if (th.dataset.defaultSort) sortBy(th, col, th.dataset.defaultSort);
    });
  }
}

/** @param {string} anchor */
function scrollTo(anchor) {
  // Ids carry the sanitizer's `user-content-` prefix, as on GitHub; links name them without it.
  const id = `user-content-${anchor}`;
  const target = anchor && content.querySelector(`[id="${CSS.escape(id)}"]`);
  if (target) target.scrollIntoView();
  else window.scrollTo(0, 0);
}

/**
 * @param {Route} route
 */
function crumbs(route) {
  const nav = $("view-crumbs");
  nav.replaceChildren();
  const root = route.tab === "life" ? lifeFolder() : "";
  const parts = route.path.slice(root.length).split("/").filter(Boolean);
  /**
   * @param {string} label
   * @param {string} path
   */
  const add = (label, path) => {
    if (nav.childElementCount) nav.append(" / ");
    const link = document.createElement("a");
    link.textContent = label;
    link.href = hashFor(route.tab, path);
    nav.append(link);
  };
  add((route.tab === "life" && baseName(root)) || config.repo, root);
  let path = root;
  for (const part of parts) {
    path = path ? `${path}/${part}` : part;
    add(part, path);
  }
}

/**
 * A markdown file as JSON, for its blob sha too. Past GitHub's 1 MB limit for JSON the content
 * is left out: the text is read raw then, and the file takes no notes.
 * @param {string} path
 * @returns {Promise<MdFile>}
 */
async function readMarkdown(path) {
  const reply = await gh(contentsPath(path));
  if (!reply.ok) throw new Error(`Couldn't read ${path}: GitHub said ${reply.status}.`);
  const data = await reply.json();
  if (data.encoding === "base64") return { path, text: decodeBase64(data.content), sha: data.sha };
  return { path, text: await (await raw(path)).text(), sha: "" };
}

/**
 * @param {MdFile} file
 * @param {Route} route
 */
function showMarkdown(file, route) {
  const article = document.createElement("div");
  article.className = "markdown";
  fillArticle(article, file, route);
  return article;
}

// ---- Notes (DESIGN.md → Notes) ----

/**
 * What each shown markdown article holds for notes.
 * @type {WeakMap<HTMLElement, { file: MdFile, route: Route, targets: Target[] }>}
 */
const articles = new WeakMap();

/**
 * Render a file into its article, with note boxes' ✎ and ×, and remember it for notes.
 * @param {HTMLElement} article
 * @param {MdFile} file
 * @param {Route} route
 */
function fillArticle(article, file, route) {
  const notes = file.sha !== "";
  const { html, targets } = renderWithNotes(file.text, file.path, route.tab, notes);
  // Safe: render sanitizes its output with DOMPurify (DESIGN.md → Security).
  article.innerHTML = html;
  articles.set(article, { file, route, targets });
  if (!notes) return;
  article.dataset.notes = "";
  for (const box of article.querySelectorAll(".note[data-note-block]")) {
    const tools = document.createElement("span");
    tools.className = "note-tools";
    const edit = button("✎", "link icon note-edit", "Edit note");
    const remove = button("×", "link icon note-delete", "Delete note");
    tools.append(edit, remove);
    box.prepend(tools);
  }
}

/**
 * @param {string} text
 * @param {string} className
 * @param {string} [label]
 */
function button(text, className, label) {
  const element = document.createElement("button");
  element.type = "button";
  element.className = className;
  element.textContent = text;
  if (label) element.setAttribute("aria-label", label);
  return element;
}

/** Remove + note and the editor, and show any box the editor hid. */
function closeNoteUi() {
  for (const ui of content.querySelectorAll(".note-ui"))
    (ui.closest(".note-ui-row") ?? ui).remove();
  for (const block of content.querySelectorAll(".note-tapped")) {
    block.classList.remove("note-tapped");
  }
  for (const box of content.querySelectorAll("div.note[hidden]")) {
    box.removeAttribute("hidden");
  }
  disarmDelete();
}

/**
 * Put an element under a block: after its note box if it has one, in a full-width row under a
 * table row, at the end of a list item.
 * @param {HTMLElement} article
 * @param {Element} block
 * @param {HTMLElement} element
 */
function placeUnder(article, block, element) {
  const box = article.querySelector(`.note[data-note-block="${block.getAttribute("data-block")}"]`);
  if (block instanceof HTMLTableRowElement) {
    const row = document.createElement("tr");
    row.className = "note-ui-row";
    const cell = document.createElement("td");
    cell.colSpan =
      block.closest("table")?.querySelectorAll("thead th").length || block.cells.length;
    cell.append(element);
    row.append(cell);
    (box?.closest("tr") ?? block).after(row);
  } else if (box) box.after(element);
  else if (block instanceof HTMLLIElement) block.append(element);
  else block.after(element);
}

/**
 * Show + note under a block.
 * @param {HTMLElement} article
 * @param {Element} block
 */
function showPlus(article, block) {
  closeNoteUi();
  block.classList.add("note-tapped");
  const strip = document.createElement("div");
  strip.className = "note-ui note-plus";
  const add = button("+ note", "note-add");
  add.addEventListener("click", () => openEditor(article, block, ""));
  strip.append(add);
  placeUnder(article, block, strip);
}

/**
 * Open the editor under a block, with `text` in it; a block with a note has its box hidden.
 * @param {HTMLElement} article
 * @param {Element} block
 * @param {string} text
 * @param {string} [error]
 */
function openEditor(article, block, text, error = "") {
  closeNoteUi();
  const number = Number(block.getAttribute("data-block"));
  block.classList.add("note-tapped");
  const box = /** @type {HTMLElement | null} */ (
    article.querySelector(`.note[data-note-block="${number}"]`)
  );
  if (box) box.hidden = true;
  const editor = document.createElement("div");
  editor.className = "note-ui note-editor";
  const input = document.createElement("textarea");
  input.rows = 3;
  input.value = text;
  input.setAttribute("autocapitalize", "sentences");
  const bar = document.createElement("div");
  bar.className = "note-editor-bar";
  const errorLine = document.createElement("span");
  errorLine.className = "note-error";
  errorLine.textContent = error;
  const cancel = button("Cancel", "link");
  const save = button("Save", "primary");
  bar.append(errorLine, cancel, save);
  editor.append(input, bar);
  placeUnder(article, block, editor);
  cancel.addEventListener("click", closeNoteUi);
  save.addEventListener("click", () => {
    save.disabled = true;
    errorLine.textContent = "Saving…";
    errorLine.classList.add("busy");
    commitNote(article, number, input.value).then(
      (failure) => {
        save.disabled = false;
        errorLine.classList.remove("busy");
        errorLine.textContent = failure;
      },
      (failure) => {
        save.disabled = false;
        errorLine.classList.remove("busy");
        if (failure instanceof SignedOut) showAuth();
        errorLine.textContent = message(failure);
      },
    );
  });
  input.focus();
}

/**
 * Commit block `number`'s note, set to `text`, or deleted when `text` is null. Returns "" when
 * done (the article is shown afresh), or what went wrong to show by the editor.
 * @param {HTMLElement} article
 * @param {number} number
 * @param {string | null} text
 */
async function commitNote(article, number, text) {
  const state = articles.get(article);
  if (!state) return "This file can't take notes.";
  const { file, route, targets } = state;
  const target = targets[number];
  let updated;
  try {
    updated = text === null ? deleteNote(file.text, target) : setNote(file.text, target, text);
  } catch (error) {
    if (error instanceof NoteError) return `Can't: ${error.message}.`;
    throw error;
  }
  const reply = await gh(contentsPath(file.path), {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      message: commitMessage(file.path, text === null ? "note removed from " : "note on "),
      content: encodeBase64(updated),
      sha: file.sha,
      branch: BRANCH,
    }),
  });
  if (reply.status === 409 || reply.status === 422) {
    await reloadAfterConflict(article, target, text);
    return "";
  }
  if (!reply.ok) throw new Error(`Couldn't save: GitHub said ${reply.status}.`);
  const data = await reply.json();
  // Show what was committed: a fresh read may still be GitHub's old copy for a moment.
  fillArticle(article, { path: file.path, text: updated, sha: data.content.sha }, route);
  afterFill(article);
  status("view-status", text === null ? "Note deleted." : "Note committed.");
  return "";
}

/**
 * The file moved on GitHub: show it afresh and reopen the editor, with the typed text, on the
 * block whose source is the same; if none is, keep the text in the status line.
 * @param {HTMLElement} article
 * @param {Target} target
 * @param {string | null} text
 */
async function reloadAfterConflict(article, target, text) {
  const state = articles.get(article);
  if (!state) return;
  const file = await readMarkdown(state.file.path);
  fillArticle(article, file, state.route);
  afterFill(article);
  const targets = articles.get(article)?.targets ?? [];
  const number = targets.findIndex((t) => t.key === target.key && t.row === target.row);
  const block = number >= 0 ? article.querySelector(`[data-block="${number}"]`) : null;
  const moved = "The file changed on GitHub: reloaded.";
  if (text === null) {
    status("view-status", `${moved} Check it, then delete again.`, true);
  } else if (block) {
    openEditor(article, block, text, `${moved} Save again.`);
  } else {
    status("view-status", `${moved} The block is gone; your note: ${text}`, true);
  }
}

/**
 * After an article's HTML is set: images, diagrams and sorting.
 * @param {HTMLElement} article
 */
function afterFill(article) {
  loadImages(article);
  sortableTables(article);
}

// Delete takes two taps: the first arms it for a few seconds.
/** @type {{ button: HTMLElement, timer: ReturnType<typeof setTimeout> } | null} */
let armedDelete = null;

function disarmDelete() {
  if (!armedDelete) return;
  clearTimeout(armedDelete.timer);
  armedDelete.button.textContent = "×";
  armedDelete.button.classList.remove("armed");
  armedDelete = null;
}

// Whether text was selected when the tap began: such a tap only clears the selection.
let selectionAtDown = false;
content.addEventListener(
  "pointerdown",
  () => {
    selectionAtDown = !(document.getSelection()?.isCollapsed ?? true);
  },
  { passive: true },
);

content.addEventListener("click", (event) => {
  const target = /** @type {Element} */ (event.target);
  const article = /** @type {HTMLElement | null} */ (target.closest(".markdown[data-notes]"));
  if (target.closest(".note-ui")) return;
  if (!article) {
    closeNoteUi();
    return;
  }
  const box = target.closest(".note[data-note-block]");
  if (box) {
    const number = box.getAttribute("data-note-block");
    const block = article.querySelector(`[data-block="${number}"]`);
    const state = articles.get(article);
    if (!block || !state) return;
    if (target.closest(".note-edit")) {
      const line = state.file.text.split(/\r?\n/)[state.targets[Number(number)].note] ?? "";
      openEditor(article, block, parseNote(line)?.text ?? "");
    } else if (target.closest(".note-delete")) {
      const remove = /** @type {HTMLElement} */ (target.closest(".note-delete"));
      if (armedDelete?.button !== remove) {
        closeNoteUi();
        remove.textContent = "Tap again to delete";
        remove.classList.add("armed");
        armedDelete = { button: remove, timer: setTimeout(disarmDelete, 4000) };
        return;
      }
      disarmDelete();
      status("view-status", "Deleting…");
      commitNote(article, Number(number), null).then(
        (failure) => failure && status("view-status", failure, true),
        (error) => handle(error, "view-status"),
      );
    }
    return;
  }
  if (selectionAtDown || target.closest("a, input, th, summary, button, textarea")) return;
  const block = target.closest("[data-block]");
  if (!block || !article.contains(block) || block.hasAttribute("data-noted")) {
    closeNoteUi();
    return;
  }
  if (!block.classList.contains("note-tapped")) showPlus(article, block);
});

/**
 * @param {Route} route
 * @param {Map<string, number>} entries
 */
async function folderView(route, entries) {
  const prefix = route.path ? `${route.path}/` : "";
  const children = [...entries]
    .filter(([p]) => p.startsWith(prefix) && !p.slice(prefix.length).includes("/"))
    .filter(([p]) => listed(route.tab, p.slice(prefix.length)))
    .sort(([a, ad], [b, bd]) => bd - ad || a.localeCompare(b, undefined, { numeric: true }));
  const list = document.createElement("ul");
  list.className = "listing";
  for (const [path, isFolder] of children) {
    const item = document.createElement("li");
    const link = document.createElement("a");
    link.href = hashFor(route.tab, path);
    link.textContent = path.slice(prefix.length) + (isFolder ? "/" : "");
    if (isFolder) link.className = "folder";
    item.append(link);
    list.append(item);
  }
  const readme = entries.get(`${prefix}README.md`) === 0 ? `${prefix}README.md` : "";
  const parts = [];
  if (readme) parts.push(showMarkdown(await readMarkdown(readme), route));
  parts.push(list);
  return parts;
}

/**
 * @param {Route} route
 */
async function fileView(route) {
  const type = IMAGE_TYPES[extension(route.path)];
  if (type) {
    const img = document.createElement("img");
    img.src = await imageUrl(route.path, type);
    img.alt = route.path;
    return [img];
  }
  if (extension(route.path) === "md") return [showMarkdown(await readMarkdown(route.path), route)];
  const reply = await raw(route.path);
  const bytes = new Uint8Array(await reply.arrayBuffer());
  if (bytes.subarray(0, 8000).includes(0)) {
    const note = document.createElement("p");
    note.className = "status";
    note.textContent = "A binary file; not shown here.";
    return [note];
  }
  const text = new TextDecoder().decode(bytes);
  const pre = document.createElement("pre");
  pre.className = "plain";
  pre.textContent = text;
  return [pre];
}

let shown = "";
let shownFolder = false;
let generation = 0;

/** @param {Route} route */
async function showView(route) {
  crumbs(route);
  if (!signedIn()) {
    content.replaceChildren();
    status("view-status", "");
    setLink("");
    return;
  }
  const key = `${route.tab}:${route.path}`;
  if (key === shown) {
    setLink(githubUrl(route.path, shownFolder, BRANCH));
    scrollTo(route.anchor);
    return;
  }
  const mine = ++generation;
  setLink("");
  status("view-status", "Loading…");
  try {
    const entries = await tree();
    const kind = route.path === "" ? 1 : entries.get(route.path);
    if (kind === undefined && route.tab === "life" && route.path === config.todoFile) {
      // Life opens on the TODO_FILE; when it's missing, on its folder's listing instead.
      location.replace("#life");
      return;
    }
    if (kind === undefined) throw new Error(`${route.path} isn't in the repo.`);
    const parts = kind ? await folderView(route, entries) : await fileView(route);
    if (mine !== generation) return;
    for (const url of blobUrls.splice(0)) URL.revokeObjectURL(url);
    content.replaceChildren(...parts);
    shown = key;
    shownFolder = kind === 1;
    setLink(githubUrl(route.path, shownFolder, BRANCH));
    status("view-status", "");
    loadImages(content);
    sortableTables(content);
    scrollTo(route.anchor);
  } catch (error) {
    if (mine === generation) handle(error, "view-status");
  }
}

// ---- Routing ----

/** The last route seen in each tab, so a tab opens where it was left. */
const lastHash = /** @type {Record<string, string>} */ ({});

function route() {
  const current = parse(location.hash);
  lastHash[current.tab] = location.hash.startsWith(`#${current.tab}`)
    ? location.hash
    : home(current.tab);
  const shownTabs = tabs();
  for (const tab of /** @type {const} */ (["now", "life", "repo"])) {
    const link = /** @type {HTMLAnchorElement} */ ($(`tab-${tab}`));
    link.hidden = !shownTabs.includes(tab);
    link.classList.toggle("active", tab === current.tab);
    link.href = tab === current.tab ? home(tab) : (lastHash[tab] ?? home(tab));
  }
  if (current.tab !== "now") leaveFocus();
  $("now").hidden = current.tab !== "now";
  $("view").hidden = current.tab === "now";
  if (current.tab === "now") {
    setLink(signedIn() ? githubUrl(config.nowFile, false, BRANCH) : "");
    growAll();
  } else showView(current);
}

window.addEventListener("hashchange", route);

// The top bar's ‹ › ↻, as the home-screen app has no browser buttons. Reloading is safe: the
// boxes are already saved as `mine`.
$("nav-back").addEventListener("click", () => history.back());
$("nav-forward").addEventListener("click", () => history.forward());
$("nav-reload").addEventListener("click", () => location.reload());

// iOS Safari applies :active (the pressed look) only once the page has a touchstart listener.
document.addEventListener("touchstart", () => {}, { passive: true });

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible" || !signedIn()) return;
  treePromise = null;
  syncNow();
});

// ---- Start ----

async function start() {
  try {
    await loadConfig();
  } catch (error) {
    $("sign-in").hidden = false;
    $("sign-in-button").hidden = true;
    const element = $("sign-in-error");
    element.hidden = false;
    element.textContent = message(error);
    return;
  }
  /** @type {Partial<Sections> | null} */
  const mine = load("mine");
  if (mine) fillBoxes(mine);
  showDirty();
  try {
    await finishSignIn();
  } catch (error) {
    const element = $("sign-in-error");
    element.hidden = false;
    element.textContent = message(error);
  }
  showAuth();
  route();
  await syncNow();
}

start();
