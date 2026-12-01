import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");

/** every variable config.ts reads: env.X, num/bool/required(env, "X"), secret(env, "X") (also X_FILE) */
function configVariables() {
  const src = read("../src/config.ts");
  const names = new Set<string>();
  for (const m of src.matchAll(/env\.([A-Z][A-Z0-9_]+)/g)) names.add(m[1]);
  for (const m of src.matchAll(/(?:num|bool|required|secret)\(env, "([A-Z][A-Z0-9_]+)"/g)) names.add(m[1]);
  for (const m of src.matchAll(/secret\(env, "([A-Z][A-Z0-9_]+)"/g)) names.add(`${m[1]}_FILE`);
  return [...names].sort();
}

describe("documentation", () => {
  it("the README describes every environment variable the server reads", () => {
    const vars = configVariables();
    expect(vars.length).toBeGreaterThan(25);
    const readme = read("../../../README.md");
    const missing = vars.filter((v) => !readme.includes(`\`${v}\``));
    expect(missing, "variabili lette da config.ts e assenti dal README").toEqual([]);
  });
});
