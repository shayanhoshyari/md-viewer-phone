// @vitest-environment jsdom
// DOMPurify needs a DOM; jsdom gives the tests one.
import DOMPurify from "dompurify";
import * as jsyaml from "js-yaml";
import markdownit from "markdown-it";
import { beforeAll, describe, expect, it } from "vitest";
import { configure } from "../public/config.js";
import { toggleTask } from "../public/now.js";

/** @type {typeof import("../public/markdown.js")} */
let markdown;

beforeAll(async () => {
  configure({
    REPO: "o/r",
    GITHUB_CLIENT_ID: "id",
    NOW_FILE: "notes/home/now.md",
    TODO_FILE: "notes/home/todo.md",
  });
  // The page loads markdown-it, DOMPurify and js-yaml as global scripts; do the same here.
  globalThis.markdownit = markdownit;
  globalThis.DOMPurify = DOMPurify;
  globalThis.jsyaml = jsyaml;
  markdown = await import("../public/markdown.js");
});

const FILE = "notes/home/plans/p.md";

describe("stripComments", () => {
  it("drops comments outside fences, keeping their line breaks, default-sort lines and notes", () => {
    const source = [
      "a <!-- c --> b",
      "<!--",
      "multi",
      "-->",
      "<!-- default-sort: Due desc -->",
      "<!-- note: kept -->",
      "| x | <!-- c --> | <!-- note: row -->",
      "a <!-- note: not at a line's start --> b",
      "```",
      "<!-- kept in code -->",
      "```",
    ].join("\n");
    expect(markdown.stripComments(source)).toBe(
      [
        "a  b",
        "",
        "",
        "",
        "<!-- default-sort: Due desc -->",
        "<!-- note: kept -->",
        "| x |  | <!-- note: row -->",
        "a  b",
        "```",
        "<!-- kept in code -->",
        "```",
      ].join("\n"),
    );
  });
});

describe("render", () => {
  it("removes unsafe raw HTML", () => {
    const html = markdown.render(
      [
        "<script>alert(1)</script>",
        "",
        '<img src=x onerror="x"> <span style="color:red" onclick="x">s</span>',
        "",
        '<iframe src="https://example.com"></iframe><form><input type="text"></form>',
        "",
        '<a href="javascript:alert(1)">j</a>',
      ].join("\n"),
      FILE,
      "life",
    );
    for (const bad of [
      "<script",
      "alert",
      "onerror",
      "onclick",
      "style",
      "<iframe",
      "<form",
      "<span",
      "javascript:",
    ]) {
      expect(html).not.toContain(bad);
    }
    expect(html).toContain('<input type="checkbox" disabled="">');
  });

  it("keeps details, summary and markdown inside", () => {
    const source = "<details>\n<summary>Week <kbd>1</kbd></summary>\n\n- **a** b\n\n</details>\n";
    const html = markdown.render(source, FILE, "life");
    expect(html).toContain("<details>");
    expect(html).toContain("<summary>Week <kbd>1</kbd></summary>");
    expect(html).toContain("<li><strong>a</strong> b</li>");
    expect(html).not.toContain(" open");
  });

  it("keeps <br> in table cells", () => {
    const html = markdown.render("| A |\n|---|\n| x<br>y |\n", FILE, "life");
    expect(html).toContain("<td>x<br>y</td>");
  });

  it("turns task list items into read-only checkboxes", () => {
    const html = markdown.render("- [ ] open\n- [x] **done**\n- [y] not a task\n", FILE, "life");
    expect(html).toContain('<li class="task"><input type="checkbox" disabled=""> open</li>');
    expect(html).toContain(
      '<li class="task"><input type="checkbox" disabled="" checked=""> <strong>done</strong></li>',
    );
    expect(html).toContain("<li>[y] not a task</li>");
  });

  it("refuses javascript: links", () => {
    expect(markdown.render("[x](javascript:alert(1))", FILE, "life")).not.toContain("href");
  });

  it("marks the default-sort column and drops the comment", () => {
    const source =
      "<!-- default-sort: due DATE desc -->\n| Task | Due Date |\n|---|---|\n| a | 1 |\n";
    const html = markdown.render(source, FILE, "life");
    expect(html).toContain('<th data-default-sort="desc">Due Date</th>');
    expect(html).not.toContain("default-sort:");
    expect(html).toContain('<div class="table-wrap"><table>');
  });

  it("rewrites repo links to routes and opens others outside", () => {
    const html = markdown.render(
      "[t](../todo.md#notes) [r](/AGENTS.md) [h](#goal) [w](https://example.com)",
      FILE,
      "life",
    );
    expect(html).toContain('href="#life/todo.md?a=notes"');
    expect(html).toContain('href="#repo/AGENTS.md"');
    expect(html).toContain('href="#life/plans/p.md?a=goal"');
    expect(html).toContain('href="https://example.com" target="_blank" rel="noopener noreferrer"');
    // A heading named like a document property keeps its id, prefixed.
    expect(markdown.render("## Links\n", FILE, "life")).toContain('id="user-content-links"');
  });

  it("gives headings GitHub's ids", () => {
    const html = markdown.render("# Life and `Repo`\n\n## Life and Repo\n", FILE, "repo");
    expect(html).toContain('<h1 id="user-content-life-and-repo">');
    expect(html).toContain('<h2 id="user-content-life-and-repo-1">');
  });

  it("numbers H2–H6 and keeps the ids unnumbered", () => {
    const html = markdown.render(
      "# T\n\n## A\n\n### B\n\n#### C\n\n### D\n\n## E\n\n### F\n",
      FILE,
      "life",
    );
    expect(html).toContain('<h1 id="user-content-t">T</h1>');
    expect(html).toContain('<h2 id="user-content-a">1. A</h2>');
    expect(html).toContain('<h3 id="user-content-b">1.1. B</h3>');
    expect(html).toContain('<h4 id="user-content-c">1.1.1. C</h4>');
    expect(html).toContain('<h3 id="user-content-d">1.2. D</h3>');
    expect(html).toContain('<h2 id="user-content-e">2. E</h2>');
    expect(html).toContain('<h3 id="user-content-f">2.1. F</h3>');
  });

  it("puts a collapsed contents list of H2 and H3 after the H1", () => {
    const html = markdown.render("# T\n\nIntro\n\n## A\n\n### B\n\n#### C\n", FILE, "life");
    expect(html).toMatch(/<\/h1>\s*<div class="toc"><details><summary>Contents<\/summary>/);
    expect(html).toContain(
      '<li class="toc-d2"><a href="#life/plans/p.md?a=a">1. A</a></li>' +
        '<li class="toc-d3"><a href="#life/plans/p.md?a=b">1.1. B</a></li></ul>',
    );
    expect(html).not.toContain("1.1.1. C</a>");
    expect(html.indexOf('class="toc"')).toBeLessThan(html.indexOf("Intro"));
  });

  it("puts the contents at the top without an H1, and leaves it out under two entries", () => {
    expect(markdown.render("## A\n\n## B\n", FILE, "repo")).toMatch(/^<div class="toc">/);
    expect(markdown.render("# T\n\n## A\n\n#### C\n", FILE, "life")).not.toContain("toc");
  });

  it("escapes heading text in the contents", () => {
    const html = markdown.render("## a &lt;b&gt;\n\n## `<i>`\n", FILE, "life");
    expect(html).not.toContain("<i>");
    expect(html).not.toContain("<b>");
  });

  it("leaves repo images for the page to fetch", () => {
    const html = markdown.render("![a cat](cat.png)", FILE, "life");
    expect(html).toContain('data-repo-src="notes/home/plans/cat.png"');
    expect(html).toContain('src=""');
    expect(html).toContain('alt="a cat"');
  });

  it("keeps an image's width and height, and drops its style", () => {
    const html = markdown.render(
      '| a |\n| - |\n| <img src="https://example.com/a.jpg" width="240" height="120" style="min-width:240px"> |\n',
      FILE,
      "life",
    );
    expect(html).toContain('src="https://example.com/a.jpg"');
    expect(html).toContain('width="240"');
    expect(html).toContain('height="120"');
    expect(html).not.toContain("style");
  });

  it("turns a mermaid fence into its image and collapsed source", () => {
    const html = markdown.render("```mermaid\ngraph TD\n  A --> B\n```\n", FILE, "life");
    const div = document.createElement("div");
    div.innerHTML = html;
    const img = div.querySelector(".diagram > img");
    expect(img?.getAttribute("src")).toBe(
      `https://mermaid.ink/svg/${Buffer.from("graph TD\n  A --> B\n").toString("base64url")}`,
    );
    expect(img?.getAttribute("data-diagram")).toBe("mermaid");
    const details = div.querySelector(".diagram > details");
    expect(details?.hasAttribute("open")).toBe(false);
    expect(details?.querySelector("summary")?.textContent).toBe("Diagram source");
    expect(details?.querySelector("pre > code")?.textContent).toBe("graph TD\n  A --> B\n");
  });

  it("leaves a plantuml or puml fence's image for the page to fill, in lists, ~~~ and with more info words", () => {
    const source =
      "- item\n\n  ~~~plantuml extra words\n  A -> B : <b>\n  ~~~\n\n```PUML\nC -> D\n```\n";
    const div = document.createElement("div");
    div.innerHTML = markdown.render(source, FILE, "life");
    const imgs = div.querySelectorAll(".diagram > img");
    expect(imgs).toHaveLength(2);
    for (const img of imgs) {
      expect(img.getAttribute("data-diagram")).toBe("plantuml");
      expect(img.hasAttribute("src")).toBe(false);
    }
    expect(div.querySelector("li .diagram code")?.textContent).toBe("A -> B : <b>\n");
    expect(div.querySelector("b")).toBeNull();
  });

  it("leaves other fences as code", () => {
    const html = markdown.render("```js\nlet a;\n```\n", FILE, "life");
    expect(html).not.toContain("diagram");
    expect(html).toContain("<pre><code");
  });
});

describe("front matter", () => {
  /**
   * The rendered file, and its panel.
   * @param {string[]} lines
   */
  const show = (...lines) => {
    const div = document.createElement("div");
    div.innerHTML = markdown.renderWithNotes(lines.join("\n"), FILE, "repo").html;
    return { div, panel: div.querySelector("aside.front-matter") };
  };

  it("shows text, lists and nested values above the document, without comments", () => {
    const { div, panel } = show(
      "---",
      "# Rules",
      "name: a b",
      "date: 2026-01-02",
      "flag: yes",
      "empty:",
      "skills:",
      "  # why",
      "  - one",
      "  - two # inline",
      "extra:",
      "  inner:",
      "    - 010",
      "---",
      "",
      "# Title",
    );
    expect(div.firstElementChild).toBe(panel);
    expect(panel?.getAttribute("aria-label")).toBe("Front matter");
    const dts = [...(panel?.querySelectorAll("dt") ?? [])].map((e) => e.textContent);
    expect(dts).toEqual(["name", "date", "flag", "empty", "skills", "extra"]);
    const dds = [...(panel?.querySelectorAll("dd") ?? [])];
    expect(dds.slice(0, 4).map((e) => e.textContent)).toEqual(["a b", "2026-01-02", "yes", ""]);
    expect([...dds[4].querySelectorAll("ul > li")].map((e) => e.textContent)).toEqual([
      "one",
      "two",
    ]);
    expect(dds[5].querySelector("pre")?.textContent).toMatch(/^inner:\n +- '?010'?\n$/);
    expect(panel?.textContent).not.toMatch(/Rules|why|inline/);
    expect([...div.querySelectorAll("h1")].map((e) => e.textContent)).toEqual(["Title"]);
  });

  it("shows invalid YAML, or YAML that isn't a set of fields, as written", () => {
    for (const yaml of ["a: [1", "- one\n- two", "just text"]) {
      const { panel } = show("---", yaml, "---", "text");
      expect(panel?.querySelector("dl")).toBeNull();
      expect(panel?.querySelector("pre")?.textContent).toBe(yaml);
    }
  });

  it("shows no panel for empty front matter", () => {
    const { div, panel } = show("---", "", "---", "text");
    expect(panel).toBeNull();
    expect(div.querySelector("hr")).toBeNull();
    expect(div.textContent?.trim()).toBe("text");
  });

  it("renders a file as it is when the front matter isn't closed or isn't first", () => {
    for (const lines of [
      ["---", "a: b"],
      ["text", "", "---", "a: b", "", "---"],
    ]) {
      const { div, panel } = show(...lines);
      expect(panel).toBeNull();
      expect(div.querySelector("hr")).not.toBeNull();
      expect(div.textContent).toContain("a: b");
    }
  });

  it("escapes HTML in names, values, lists and literal text", () => {
    const img = "<img src=x onerror=alert(1)>";
    for (const yaml of [`${img}: 1`, `a: ${img}`, `a:\n  - ${img}`, `a:\n  b: ${img}`, `${img}`]) {
      const { div, panel } = show("---", yaml, "---");
      expect(div.querySelector("img")).toBeNull();
      expect(panel?.textContent).toContain(img);
    }
  });

  it("is left alone in a Now box's preview", () => {
    const html = markdown.render("---\na: b\n\n---\n", "notes/home/now.md", "life");
    expect(html).toContain("<hr>");
    expect(html).not.toContain("<aside");
  });
});

describe("preview task toggle", () => {
  it("matches the rendered checkboxes to toggleTask's count, in order", () => {
    let text = [
      "- [ ] one",
      "**bold** - [ ] not a task",
      "```",
      "- [ ] code",
      "```",
      "1. [x] two **bold**",
      "   - [ ] three",
      "- [ ]",
    ].join("\n");
    const checks = () => {
      const div = document.createElement("div");
      div.innerHTML = markdown.render(text, "notes/home/now.md", "life");
      return [...div.querySelectorAll("input")].map((i) => i.hasAttribute("checked"));
    };
    expect(checks()).toEqual([false, true, false]);
    for (const n of [0, 1, 2]) {
      text = toggleTask(text, n);
    }
    expect(checks()).toEqual([true, false, true]);
  });
});
