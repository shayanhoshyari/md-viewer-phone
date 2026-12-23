// The vendored scripts in public/vendor/ set these globals: markdown-it.min.js, purify.min.js
// and js-yaml.umd.min.js.
declare var markdownit: typeof import("markdown-it").default;
declare var DOMPurify: typeof import("dompurify").default;
declare var jsyaml: typeof import("js-yaml");
