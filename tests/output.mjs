import { mkdirSync } from "node:fs";
import { join } from "node:path";

export function testOutput(name) {
  const dir = join("artifacts", "tests");
  mkdirSync(dir, { recursive: true });
  return join(dir, name);
}
