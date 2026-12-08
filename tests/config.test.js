import { describe, expect, it } from "vitest";
import { parseConfig } from "../public/config.js";

describe("parseConfig", () => {
  it("reads the repo, the client ID, both files and the TODO_FILE's folder", () => {
    expect(
      parseConfig({
        REPO: " o/r.x ",
        GITHUB_CLIENT_ID: "id",
        NOW_FILE: "/notes/now.md/",
        TODO_FILE: " notes/home/todo.md ",
      }),
    ).toEqual({
      owner: "o",
      repo: "r.x",
      clientId: "id",
      nowFile: "notes/now.md",
      todoFile: "notes/home/todo.md",
      folder: "notes/home",
    });
  });

  it("takes each file as optional, and a root TODO_FILE as folder ''", () => {
    const base = { REPO: "o/r", GITHUB_CLIENT_ID: "id" };
    expect(parseConfig(base)).toMatchObject({ nowFile: "", todoFile: "", folder: "" });
    expect(parseConfig({ ...base, NOW_FILE: "a/now.md" })).toMatchObject({
      nowFile: "a/now.md",
      todoFile: "",
      folder: "",
    });
    expect(parseConfig({ ...base, TODO_FILE: "todo.md" })).toMatchObject({
      nowFile: "",
      todoFile: "todo.md",
      folder: "",
    });
  });

  it("names the missing or malformed required settings", () => {
    expect(() => parseConfig({ REPO: "", GITHUB_CLIENT_ID: "" })).toThrow(
      "Set REPO (owner/name) and GITHUB_CLIENT_ID (your GitHub App's client ID) in public/config.json, then deploy.",
    );
    expect(() => parseConfig({ REPO: "just-a-name", GITHUB_CLIENT_ID: "id" })).toThrow(
      /^Set REPO \(owner\/name\) in/,
    );
    expect(() => parseConfig({ REPO: "o/r" })).toThrow(/^Set GITHUB_CLIENT_ID/);
    expect(() => parseConfig(null)).toThrow(/^Set REPO/);
  });
});
