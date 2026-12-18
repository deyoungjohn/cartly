import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Locked UI Invariants:
 * 1. Every select menu across Cartly MUST use <MorphSelect /> (never raw <select>).
 * 2. Every text/email/password/number/search input across Cartly MUST use
 *    <FloatingLabelInput /> (never raw <input>, except inside ui/input.tsx
 *    or non-text file/checkbox/radio/hidden inputs).
 * 3. Every date / date-range picker across Cartly MUST use <DateRangePicker />
 *    (never raw type="date" inputs).
 * 4. No arrows (→, ↗, ←, etc. or arrowLeft/arrowRight icons) in buttons or UI.
 */
function collectTsxFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      collectTsxFiles(full, acc);
    } else if (entry.endsWith(".tsx")) {
      acc.push(full);
    }
  }
  return acc;
}

describe("Cartly UI invariants (FloatingLabelInput + MorphSelect + DateRangePicker)", () => {
  it("forbids raw <select> elements anywhere in src/", () => {
    const srcRoot = path.join(process.cwd(), "src");
    const files = collectTsxFiles(srcRoot);
    const violations: string[] = [];

    for (const file of files) {
      const rel = path.relative(process.cwd(), file);
      const content = readFileSync(file, "utf8");
      if (/<select\b/.test(content)) {
        violations.push(`${rel} contains raw <select> (use MorphSelect)`);
      }
    }

    expect(violations).toEqual([]);
  });

  it("forbids raw text <input> elements outside ui/input.tsx", () => {
    const srcRoot = path.join(process.cwd(), "src");
    const files = collectTsxFiles(srcRoot);
    const violations: string[] = [];

    for (const file of files) {
      const rel = path.relative(process.cwd(), file);
      if (rel.endsWith(path.join("components", "ui", "input.tsx"))) continue;

      const content = readFileSync(file, "utf8");
      const matches = content.matchAll(/<input\b[\s\S]*?\/>/g);
      for (const match of matches) {
        const tag = match[0];
        const isNonText = /type\s*=\s*["'](file|checkbox|radio|hidden|range)["']/.test(tag);
        if (!isNonText) {
          violations.push(
            `${rel} contains raw <input> (use FloatingLabelInput invariant)`
          );
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('forbids raw type="date" inputs anywhere in src/ (use DateRangePicker)', () => {
    const srcRoot = path.join(process.cwd(), "src");
    const files = collectTsxFiles(srcRoot);
    const violations: string[] = [];

    for (const file of files) {
      const rel = path.relative(process.cwd(), file);
      const content = readFileSync(file, "utf8");
      if (/type\s*=\s*["']date["']/.test(content)) {
        violations.push(`${rel} contains type="date" (use DateRangePicker)`);
      }
    }

    expect(violations).toEqual([]);
  });

  it("forbids arrow glyphs and arrow icons in TSX UI components and pages", () => {
    const srcRoot = path.join(process.cwd(), "src");
    const files = collectTsxFiles(srcRoot);
    const violations: string[] = [];

    for (const file of files) {
      const rel = path.relative(process.cwd(), file);
      if (rel.endsWith(path.join("components", "ui", "icons.tsx"))) continue;

      const content = readFileSync(file, "utf8");
      if (/[→↗←↖↘↙➜➔➤⟶]/.test(content)) {
        violations.push(`${rel} contains forbidden arrow glyph in UI`);
      }
      if (/name=["'](arrowLeft|arrowRight)["']/.test(content)) {
        violations.push(`${rel} contains forbidden arrow icon in UI`);
      }
    }

    expect(violations).toEqual([]);
  });

  it("ships an automated local setup script that generates secrets via openssl rand and keeps Resend optional", () => {
    const script = readFileSync(
      path.join(process.cwd(), "scripts", "local-setup.sh"),
      "utf8"
    );
    expect(script).toContain("openssl rand -hex 32");
    expect(script).toContain("openssl rand -hex 24");
    expect(script).toContain("RESEND_API_KEY");
    expect(script).toContain("CARTLY_MASTER_KEY");
    expect(script).toContain("POSTGRES_PASSWORD");
  });
});
