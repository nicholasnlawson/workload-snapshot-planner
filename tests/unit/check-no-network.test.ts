// The network guard must still catch problems now that the control is built
// from shared code: each case copies the project to a temp folder, adds one
// problem, and checks the guard reports it.
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
// @ts-expect-error plain JavaScript module without types
import { checkNoNetwork } from "../../scripts/check-no-network.mjs";
import { NEW_ROOT } from "../support/paths.js";

const run = (root?: string) =>
  checkNoNetwork(root) as { problems: string[]; files: string[] };

let tmp = "";
function copy(): string {
  tmp = mkdtempSync(join(tmpdir(), "wp-netcheck-"));
  for (const d of ["src", "lib"])
    cpSync(join(NEW_ROOT, d), join(tmp, d), { recursive: true });
  cpSync(
    join(NEW_ROOT, "pcf/WorkloadSnapshotPCF/WorkloadSnapshotPlanner"),
    join(tmp, "pcf/WorkloadSnapshotPCF/WorkloadSnapshotPlanner"),
    { recursive: true, filter: (s) => !s.includes("generated") },
  );
  for (const f of [
    "package.json",
    "pcf/WorkloadSnapshotPCF/package.json",
    "pcf/WorkloadSnapshotPCF/webpack.config.js",
    "pcf/WorkloadSnapshotPCF/featureconfig.json",
  ])
    cpSync(join(NEW_ROOT, f), join(tmp, f));
  // Code outside the folders the control may use (this project has no
  // browser version, so stand one in)
  mkdirSync(join(tmp, "src/hosts/browser"), { recursive: true });
  writeFileSync(
    join(tmp, "src/hosts/browser/saveFolder.ts"),
    "export const saveFile = 1;\n",
  );
  return tmp;
}
const append = (root: string, file: string, text: string) =>
  writeFileSync(
    join(root, file),
    readFileSync(join(root, file), "utf8") + text,
  );
// Changes one piece of a file's text (which must be there)
const edit = (
  root: string,
  file: string,
  from: string | RegExp,
  to: string,
) => {
  const before = readFileSync(join(root, file), "utf8");
  const after = before.replace(from, to);
  expect(after).not.toBe(before);
  writeFileSync(join(root, file), after);
};
const CONTROL = "pcf/WorkloadSnapshotPCF/WorkloadSnapshotPlanner";
const INDEX = `${CONTROL}/index.ts`;
const MANIFEST = `${CONTROL}/ControlManifest.Input.xml`;
afterEach(() => {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
  tmp = "";
});

describe("check-no-network", () => {
  it("passes the real project and covers the shared code", () => {
    const { problems, files } = run();
    expect(problems).toEqual([]);
    expect(files).toContain("src/core/reports.ts");
    expect(files).toContain("src/ui/app.ts");
    expect(files.some((f) => f.startsWith("src/hosts/browser"))).toBe(false);
  });
  it("catches fetch() in the shared core", () => {
    const root = copy();
    append(root, "src/core/util.ts", '\nexport const x = () => fetch("x");\n');
    expect(run(root).problems.join()).toMatch(
      /src\/core\/util\.ts:\d+: fetch\(\)/,
    );
  });
  it("catches a web address in the UI", () => {
    const root = copy();
    append(
      root,
      "src/ui/host.ts",
      '\nexport const u = "https://example.org";\n',
    );
    expect(run(root).problems.join()).toMatch(/web address/);
  });
  it("catches a package import", () => {
    const root = copy();
    append(root, "src/ui/host.ts", '\nimport "left-pad";\n');
    expect(run(root).problems.join()).toMatch(/imports "left-pad"/);
  });
  it("catches browser-only code reached from the control", () => {
    const root = copy();
    append(
      root,
      "src/ui/host.ts",
      '\nexport { saveFile } from "../hosts/browser/saveFolder";\n',
    );
    expect(run(root).problems.join()).toMatch(
      /src\/hosts\/browser\/saveFolder\.ts: not in a folder the control may use/,
    );
  });
  it("catches a changed PDF.js", () => {
    const root = copy();
    append(root, "lib/pdf.min.js", "\n");
    expect(run(root).problems.join()).toMatch(
      /lib\/pdf\.min\.js: contents changed/,
    );
  });
  it("passes a copy of the project (as the cases below start from)", () => {
    expect(run(copy()).problems).toEqual([]);
  });

  // Code added to a file the control is built from: [what, file, code, problem]
  const BROWSER_ONLY =
    /src\/hosts\/browser\/saveFolder\.ts: not in a folder the control may use/;
  const CODE: [string, string, string, RegExp][] = [
    [
      "an import with no space before the quote",
      "src/ui/host.ts",
      'import{saveFile}from"../hosts/browser/saveFolder";',
      BROWSER_ONLY,
    ],
    [
      "a re-export with no space before the quote",
      "src/ui/host.ts",
      'export*from"../hosts/browser/saveFolder";',
      BROWSER_ONLY,
    ],
    [
      "fetch split over two lines",
      "src/core/util.ts",
      "export const f = () => fetch\n(1);",
      /util\.ts:\d+: fetch\(\)/,
    ],
    [
      "fetch with a comment before the bracket",
      "src/core/util.ts",
      "export const f = () => window.fetch/**/(1);",
      /util\.ts:\d+: fetch\(\)/,
    ],
    [
      "fetch written with an escape",
      "src/core/util.ts",
      "export const f = () => \\u0066etch(1);",
      /util\.ts:\d+: fetch\(\)/,
    ],
    [
      "fetch kept under another name",
      "src/core/util.ts",
      "export const send = fetch;",
      /util\.ts:\d+: fetch\(\)/,
    ],
    [
      "a global reached by a computed name",
      "src/core/util.ts",
      'export const g = (window as never)["fe" + "tch"];',
      /util\.ts:\d+: computed access on a global/,
    ],
    [
      "window kept under another name",
      "src/core/util.ts",
      "export const w = window;",
      /util\.ts:\d+: global used other than for a named property/,
    ],
    [
      "globalThis",
      "src/core/util.ts",
      "export const g = globalThis;",
      /util\.ts:\d+: globalThis/,
    ],
    [
      "Function() building code",
      "src/core/util.ts",
      'export const g = Function("return this")();',
      /util\.ts:\d+: Function\(\)/,
    ],
    [
      "code built through .constructor",
      "src/core/util.ts",
      'export const g = (() => 0).constructor("return this")();',
      /util\.ts:\d+: constructor/,
    ],
    [
      "setTimeout given code as text",
      "src/core/util.ts",
      'export const t = () => setTimeout("go()", 0);',
      /util\.ts:\d+: setTimeout\/setInterval without a function/,
    ],
    [
      "an image element made in code",
      "src/core/util.ts",
      'export const i = () => document.createElement("img");',
      /util\.ts:\d+: creating an element other than a plain one/,
    ],
    [
      "an element with a computed tag",
      "src/core/util.ts",
      "export const e = (t: string) => document.createElement(t);",
      /util\.ts:\d+: creating an element other than a plain one/,
    ],
    [
      "a URL property set by name",
      "src/core/util.ts",
      'export const p = (e: HTMLElement, u: string) => ((e as never)["src"] = u);',
      /util\.ts:\d+: URL property by name/,
    ],
    [
      "an attribute with a computed name",
      "src/core/util.ts",
      'export const a = (e: HTMLElement, k: string) => e.setAttribute(k, "x");',
      /util\.ts:\d+: setAttribute with a computed name/,
    ],
    [
      "open()",
      "src/core/util.ts",
      "export const o = (u: string) => open(u);",
      /util\.ts:\d+: open\(\)/,
    ],
    [
      "WebTransport",
      "src/core/util.ts",
      "export const w = (u: string) => new WebTransport(u);",
      /util\.ts:\d+: other communication channel/,
    ],
    [
      "prefixed WebRTC",
      "src/core/util.ts",
      "export const r = (w: never) => w.webkitRTCPeerConnection;",
      /util\.ts:\d+: WebRTC/,
    ],
    [
      "navigator kept under another name",
      "src/core/util.ts",
      "export const n = navigator;",
      /util\.ts:\d+: navigator/,
    ],
    [
      "report text kept in local storage",
      "src/ui/app.ts",
      'export const keep = (t: string) => localStorage.setItem("wp.last", t);',
      /app\.ts:\d+: browser storage/,
    ],
    [
      "session storage",
      "src/ui/app.ts",
      'export const keep = (t: string) => sessionStorage.setItem("wp.last", t);',
      /app\.ts:\d+: browser storage/,
    ],
    [
      "a style that can load an image",
      "src/ui/app.ts",
      "export const bg = (e: HTMLElement, v: string) => (e.style.backgroundImage = v);",
      /app\.ts:\d+: style property that can load a resource/,
    ],
    [
      "the PCF framework's Xrm",
      "src/hosts/pcf/planner.ts",
      "export const x = () => Xrm;",
      /planner\.ts:\d+: Xrm/,
    ],
  ];
  it.each(CODE)("catches %s", (_what, file, code, problem) => {
    const root = copy();
    append(root, file, `\n${code}\n`);
    expect(run(root).problems.join("\n")).toMatch(problem);
  });

  it("catches the control using more of the PCF context than its parameters", () => {
    const root = copy();
    edit(
      root,
      INDEX,
      "const p = context.parameters;",
      'const p = context.parameters;\n        void context.webAPI.createRecord("annotation", {});',
    );
    expect(run(root).problems.join("\n")).toMatch(
      /index\.ts:\d+: context \(other than context\.parameters\)/,
    );
  });
  it("catches the PCF context kept under another name", () => {
    const root = copy();
    edit(
      root,
      INDEX,
      "const p = context.parameters;",
      "const c = context;\n        const p = c.parameters;",
    );
    expect(run(root).problems.join("\n")).toMatch(
      /index\.ts:\d+: context \(other than context\.parameters\)/,
    );
  });

  it("catches a PCF feature added to the manifest", () => {
    const root = copy();
    edit(
      root,
      MANIFEST,
      "</resources>",
      '</resources>\n    <feature-usage><uses-feature name="WebAPI" required="true" /></feature-usage>',
    );
    const problems = run(root).problems.join("\n");
    expect(problems).toMatch(/unexpected element <feature-usage>/);
    expect(problems).toMatch(/unexpected element <uses-feature>/);
  });
  it("catches a second output added to the manifest", () => {
    const root = copy();
    edit(
      root,
      MANIFEST,
      "<resources>",
      '<property name="reportText" display-name-key="Report text" of-type="Multiple" usage="output" required="false" />\n    <resources>',
    );
    expect(run(root).problems.join("\n")).toMatch(
      /unexpected property <property name="reportText"/,
    );
  });
  it("catches an input turned into an output in the manifest", () => {
    const root = copy();
    edit(
      root,
      MANIFEST,
      /(<property name="reportsData"[^>]*usage=)"input"/,
      '$1"bound"',
    );
    expect(run(root).problems.join("\n")).toMatch(
      /unexpected property <property name="reportsData"/,
    );
  });
  it("isn't satisfied by a manifest declaration inside a comment", () => {
    const root = copy();
    edit(
      root,
      MANIFEST,
      /<external-service-usage enabled="false">\s*<\/external-service-usage>/,
      '<!-- <external-service-usage enabled="false"> -->\n    <external-service-usage enabled="true"></external-service-usage>',
    );
    expect(run(root).problems.join("\n")).toMatch(
      /must contain one <external-service-usage enabled="false">/,
    );
  });
  it("catches entities in the manifest", () => {
    const root = copy();
    edit(
      root,
      MANIFEST,
      "<manifest>",
      '<!DOCTYPE manifest [<!ENTITY x "y">]>\n<manifest>',
    );
    expect(run(root).problems.join("\n")).toMatch(
      /must not contain <!DOCTYPE>/,
    );
  });

  it("catches a changed webpack configuration", () => {
    const root = copy();
    edit(
      root,
      "pcf/WorkloadSnapshotPCF/webpack.config.js",
      "resolve: {",
      'resolve: {\n    alias: { "../../core": "/elsewhere/core" },',
    );
    expect(run(root).problems.join("\n")).toMatch(
      /pcf\/WorkloadSnapshotPCF\/webpack\.config\.js: contents changed/,
    );
  });
  it("catches a Babel configuration file", () => {
    const root = copy();
    writeFileSync(
      join(root, "pcf/WorkloadSnapshotPCF/babel.config.js"),
      "module.exports = {};\n",
    );
    expect(run(root).problems.join("\n")).toMatch(
      /pcf\/WorkloadSnapshotPCF\/babel\.config\.js: Babel configuration/,
    );
  });
  it("catches a package.json setting that swaps files in the bundle", () => {
    const root = copy();
    edit(
      root,
      "package.json",
      '"private": true,',
      '"private": true,\n  "browser": { "./src/core/util.ts": "./other.js" },',
    );
    expect(run(root).problems.join("\n")).toMatch(
      /package\.json: "browser" section/,
    );
  });
  it("catches a package.json added next to the control's code", () => {
    const root = copy();
    writeFileSync(
      join(root, "src/core/package.json"),
      '{ "browser": { "./util.ts": "./x.js" } }',
    );
    expect(run(root).problems.join("\n")).toMatch(
      /src\/core\/package\.json: "browser" section/,
    );
  });
});
