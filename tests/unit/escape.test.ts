// Report text is escaped before it goes into markup. Attributes must be
// double-quoted, so a single quote in that text can't end a single-quoted
// attribute and start a new one (which could run script in the page).
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { esc } from "../../src/core";
import { NEW_ROOT } from "../support/paths.js";

const SINGLE_QUOTED_ATTR = /\s[\w-]+\s*=\s*'[^']*\$\{/;

describe("esc", () => {
  it('escapes single quotes as well as & < > "', () => {
    expect(esc(`x' onmouseover='a()" <b>&`)).toBe(
      "x&#39; onmouseover=&#39;a()&quot; &lt;b&gt;&amp;",
    );
  });
});

describe("markup", () => {
  it("the attribute check catches a single-quoted attribute", () => {
    expect(SINGLE_QUOTED_ATTR.test("<span title='${esc(c)}'>")).toBe(true);
    expect(SINGLE_QUOTED_ATTR.test('<span title="${esc(c)}">')).toBe(false);
  });
  it("no source file puts a value in a single-quoted attribute", () => {
    const src = join(NEW_ROOT, "src");
    const bad = (readdirSync(src, { recursive: true }) as string[])
      .filter((f) => /\.(ts|html)$/.test(f))
      .filter((f) =>
        SINGLE_QUOTED_ATTR.test(readFileSync(join(src, f), "utf8")),
      );
    expect(bad).toEqual([]);
  });
});
