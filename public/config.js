// The page's settings: public/config.json, a static file. See DESIGN.md → Settings.

/**
 * @typedef {{
 *   owner: string,
 *   repo: string,
 *   clientId: string,
 *   nowFile: string,
 *   todoFile: string,
 *   folder: string,
 * }} Config
 */

/**
 * The settings in use, filled by `configure` before the page starts. `folder` is Life's: the
 * folder holding `todoFile` ("" at the repo root, or without a TODO_FILE).
 * @type {Config}
 */
export const config = {
  owner: "",
  repo: "",
  clientId: "",
  nowFile: "",
  todoFile: "",
  folder: "",
};

/** @param {unknown} value */
function text(value) {
  return typeof value === "string" ? value.trim() : "";
}

/** @param {unknown} value a repo path setting, trimmed of spaces and slashes */
function repoPath(value) {
  return text(value).replace(/^\/+|\/+$/g, "");
}

/** The folder holding a repo path, "" at the root. @param {string} path */
export function folderOf(path) {
  const slash = path.lastIndexOf("/");
  return slash < 0 ? "" : path.slice(0, slash);
}

/**
 * The settings in /config.json. Throws, naming what to set, when a required one is
 * missing or malformed.
 * @param {unknown} raw
 * @returns {Config}
 */
export function parseConfig(raw) {
  const vars = /** @type {Record<string, unknown>} */ (
    typeof raw === "object" && raw !== null ? raw : {}
  );
  const repo = text(vars.REPO);
  const clientId = text(vars.GITHUB_CLIENT_ID);
  const nowFile = repoPath(vars.NOW_FILE);
  const todoFile = repoPath(vars.TODO_FILE);
  const problems = [];
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) problems.push("REPO (owner/name)");
  if (!clientId) problems.push("GITHUB_CLIENT_ID (your GitHub App's client ID)");
  if (problems.length) {
    throw new Error(`Set ${problems.join(" and ")} in public/config.json, then deploy.`);
  }
  const [owner, name] = repo.split("/");
  return { owner, repo: name, clientId, nowFile, todoFile, folder: folderOf(todoFile) };
}

/**
 * Use these settings from now on.
 * @param {unknown} raw the parsed /config.json
 */
export function configure(raw) {
  Object.assign(config, parseConfig(raw));
  return config;
}

/** Fetch /config.json and use it. */
export async function loadConfig() {
  const reply = await fetch("/config.json", { cache: "no-store" });
  if (!reply.ok) throw new Error(`Couldn't read the settings: /config.json gave ${reply.status}.`);
  return configure(await reply.json());
}
