import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { NodeProp } from "@lezer/common"
import { parser } from "../dist/index.js"
import { fileTests } from "@lezer/generator/test"
import { readFileSync, readdirSync } from "fs"
import { join, dirname } from "path"
import { fileURLToPath } from "url"

const casesDir = join(dirname(fileURLToPath(import.meta.url)), "macaulay2")

for (const file of readdirSync(casesDir).filter(f => f.endsWith(".txt"))) {
  describe(file.replace(/\.txt$/, ""), () => {
    for (const { name, run } of fileTests(
      readFileSync(join(casesDir, file), "utf8"), file
    ))
      it(name, () => run(parser))
  })
}

describe("bracket props", () => {
  for (const [open, close] of [["(", ")"], ["[", "]"], ["{", "}"], ["<|", "|>"]])
    it(`${open} ${close}`, () => {
      const type = name => parser.nodeSet.types.find(t => t.name == name)
      assert.deepEqual(type(open).prop(NodeProp.closedBy), [close])
      assert.deepEqual(type(close).prop(NodeProp.openedBy), [open])
    })
})
