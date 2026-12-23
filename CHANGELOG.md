# Changelog

## 0.15.0 - 2026-12-23

- YAML front matter shows as a panel above the document, as in md-viewer, instead of being
  rendered as markdown: each field with its text, a bulleted list, or formatted YAML. YAML that
  can't be read shows as it is written. The panel takes no notes.
- A new library, js-yaml, reads it, served from the Worker like the others. In a copy of your
  own, run `make dev` to install it.

## 0.14.1 - 2026-12-10

- Notes' buttons sit on the left: ✎ and ×, + note, and Save and Cancel. In a table wider than
  the screen, the note boxes, + note and the editor stay in view however far it is scrolled.

## 0.14.0 - 2026-12-10

- Notes, as in md-viewer: in Life and Repo, tap a paragraph, list item or table row and tap
  **+ note** to leave a comment on it. Save commits it to the file as a
  `<!-- note: … -->` line, or at the end of the row's line, for an agent to act on later.
- Notes already in a file show as yellow boxes under their block, with ✎ to edit and × to
  delete (two taps). Sorting a table keeps each row's note under it.
- If the file changed on GitHub meanwhile, the page reloads it and keeps the typed note for a
  second Save. A note commit can only change notes; anything else is refused.
- Links, checkboxes, sorting, scrolling and selecting text work as before.

## 0.13.0 - 2026-12-09

- The top bar has a GitHub button, after ↻, that copies the GitHub link of what is shown: a
  file, a folder, the repo, or on Now the `NOW_FILE`. Paste it into a chat app that reads the
  repo through GitHub. It is hidden while signed out.
- On a narrow phone the top bar's tabs and buttons sit a little closer, to make room for it.

## 0.12.0 - 2026-12-07

- Settings: a new `TODO_FILE` turns on the Life tab, which is that file's folder and opens on
  it, as `NOW_FILE` turns on the Now tab. Either can be set without the other, so a page can
  have just a todo list, or just the notes. A copy of your own that relied on `NOW_FILE` for
  Life adds `TODO_FILE`, such as the `todo.md` beside its `now.md`.
- A hidden tab's link, or an unknown one, opens the first tab shown: Now, else Life, else Repo.

## 0.11.0 - 2026-11-25

- Settings: the repo, the GitHub App's client ID and the `now.md` path move from the Worker's
  `[vars]` to `public/config.json`, a static file. Loading the page no longer runs the Worker, so
  it no longer counts toward the free plan's daily Worker requests. A copy of your own moves its
  three values there.
- Only `/api/token` runs the Worker's code; any other path that isn't a file gets a static 404
  page, so stray requests don't count either.
- The Worker runs on Hono, with the token request's body checked by Valibot. A refused request
  gets a bare error, never what it sent; its status code may differ from before.

## 0.10.0 - 2026-11-23

- Life and Repo: images from other sites load, at the `width` and `height` the file gives; in a
  table they keep that width, and the table scrolls sideways.
- Life, Repo and Now's preview: `mermaid`, `plantuml` and `puml` fences show as diagrams, drawn
  by mermaid.ink and the PlantUML server, with the source collapsed under **Diagram source**.
  Both services see the diagram's text. A diagram that won't load opens its source.

## 0.9.0 - 2026-11-23

- Now: each box grows to fit its text, in the system font rather than monospace. Focusing a
  box fills the screen above the keyboard with it, keeping Commit below; **Done** goes back.
  There, **Preview** renders the box's markdown, and tapping a task's checkbox ticks it in the
  text.
- Now: the links under a box are one per line, and say where they go: the page's own links
  show the repo path they open (with ` § heading` for one), others their host, path and hash.
- The top bar has **‹ › ↻**: back, forward and reload, for the home-screen app, which has no
  browser buttons; the reload also picks up a new deploy.
- Buttons and links show a pressed look on the phone.

## 0.8.0 - 2026-11-21

- Settings: the repo, the GitHub App's client ID and the `now.md` path come from the Worker's
  `[vars]` (`REPO`, `GITHUB_CLIENT_ID`, `NOW_FILE`), served as `/config.json`; nothing about
  them is in the page's code. Missing a required one, the page says what to set.
- Without a `NOW_FILE`, only the Repo tab shows. With one, Life is the folder holding it, opens
  on its `todo.md` or, without one, on the folder, and its first breadcrumb is the folder's name.
- Commit's message is `<folder>: <file> from the phone`.
- Published as `md-viewer-phone`, with a README and an MIT license.

## 0.7.0 - 2026-11-21

- Life and Repo: H2–H6 headings are numbered (`1.`, `1.1.`) as in md-viewer, and a file with
  two or more H2/H3 headings gets a collapsed **Contents** list after its title.

## 0.6.0 - 2026-11-21

- Now: the divider lines around `now.md`'s section headings no longer show in the boxes, and
  Commit always writes them back above and below each heading.

## 0.5.0 - 2026-11-21

- Now: three boxes, **Todo inbox**, **Other inbox** and Mind, matching `now.md`'s renamed
  `## Todo inbox` and new `## Other inbox`. Other inbox takes notes for other areas, each under
  its own `### Heading`.

## 0.4.0 - 2026-11-15

- Now: a **Not committed** mark and a **Discard** button show while the boxes differ from
  GitHub; Discard takes two taps.
- Now: Inbox comes first, then Mind, each with a one-line hint; `now.md` is written in that order.

## 0.3.0 - 2026-11-15

- Now: the web links in Mind and Inbox show as tappable links under each box; a link to the
  page itself opens in place.

## 0.2.0 - 2026-11-15

- Life opens on `todo.md`; its folder listing hides `_` and `.` names, `AGENTS.md` and
  `CLAUDE.md`.
- A folder shows only its `README.md` above the listing, never `AGENTS.md`.
- Markdown renders sanitized raw HTML (DOMPurify), so `<details>` toggles and `<br>` work, and
  `[ ]` / `[x]` list items show as read-only checkboxes.

## 0.1.1 - 2026-11-15

- Sign-in sends the page's own address as `redirect_uri`, so it also works at
  `http://localhost:8787` under `make serve`, the new local dev target.

## 0.1.0 - 2026-11-15

- The Worker's `/api/token`: the GitHub sign-in and renewal exchange.
- The page: Now (Mind and Inbox boxes, sync on open, Commit with merge on conflict), and
  read-only Life and Repo views with markdown, sortable tables and repo images.
- Home-screen icon and web app manifest.

## 0.0.0 - 2026-11-14

- Scaffold: design, dev notes and tooling. Nothing deployed yet.
