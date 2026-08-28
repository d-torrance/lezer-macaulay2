import { describe, it } from "node:test"
import { parser } from "../dist/index.js"
import { fileTests } from "@lezer/generator/test"
import { readFileSync, readdirSync } from "fs"
import { join, dirname } from "path"
import { fileURLToPath } from "url"

const casesDir = join(dirname(fileURLToPath(import.meta.url)), "cases")

for (const file of readdirSync(casesDir).filter(f => f.endsWith(".txt"))) {
  describe(file.replace(/\.txt$/, ""), () => {
    for (const { name, run } of fileTests(
      readFileSync(join(casesDir, file), "utf8"), file
    ))
      it(name, () => run(parser))
  })
}
