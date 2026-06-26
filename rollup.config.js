import { lezer } from "@lezer/generator/rollup"

export default {
  input: "src/index.js",
  external: id => id != "tslib" && !/^(\.\.?\/|\/|\w:)/.test(id),
  output: [
    { file: "dist/index.js",  format: "es" },
    { file: "dist/index.cjs", format: "cjs" }
  ],
  plugins: [lezer()]
}
