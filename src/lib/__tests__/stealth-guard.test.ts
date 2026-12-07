import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Temporary pre-launch stealth guard.
 * Fails CI if any public Markdown file in this repository leaks competition,
 * judging, or internal planning keywords before final public release.
 *
 * Scheduled removal: 2026-12-17 (one day before final release).
 */
const FORBIDDEN_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
  { label: "hackathon", regex: /\bhackathon\b/i },
  { label: "ckboost", regex: /\bckboost\b/i },
  { label: "show me the use case", regex: /show\s+me\s+the\s+use\s+case/i },
  { label: "fiber network product", regex: /fiber\s+network\s+product/i },
  { label: "prize / prize pool", regex: /\bprize(\s+pool)?\b/i },
  { label: "judge / judges / judging", regex: /\bjudg(e|es|ing)\b/i },
  { label: "rubric", regex: /\brubric\b/i },
  { label: "submission", regex: /\bsubmission\b/i },
  { label: "blueprint", regex: /\bblueprint\b/i },
  { label: "build plan", regex: /\bbuild[\s_-]+plan\b/i },
  { label: "dec 18 / december 18", regex: /\bdec(ember)?\.?\s*18\b/i },
  { label: "bri venture", regex: /\bbri\s+venture/i },
  { label: "mdi venture", regex: /\bmdi\s+venture/i },
  { label: "shared public lsp", regex: /shared\s+public\s+lsp/i },
  { label: "commendation", regex: /\bcommendation\b/i },
];

function collectMarkdownFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (
      entry === "node_modules" ||
      entry === ".next" ||
      entry === ".git" ||
      entry === "storage"
    ) {
      continue;
    }
    const full = path.join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      collectMarkdownFiles(full, acc);
    } else if (entry.toLowerCase().endsWith(".md")) {
      acc.push(full);
    }
  }
  return acc;
}

describe("public markdown stealth guard", () => {
  it("contains no forbidden competition or planning keywords in any public .md file", () => {
    const repoRoot = process.cwd();
    const mdFiles = collectMarkdownFiles(repoRoot);
    expect(mdFiles.length).toBeGreaterThan(0);

    const violations: string[] = [];
    for (const file of mdFiles) {
      const rel = path.relative(repoRoot, file);
      const content = readFileSync(file, "utf8");
      for (const rule of FORBIDDEN_PATTERNS) {
        if (rule.regex.test(content)) {
          violations.push(`${rel} matched forbidden keyword "${rule.label}"`);
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
