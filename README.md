# lezer-macaulay2

A [Lezer](https://lezer.codemirror.net/) parser for the
[Macaulay2](https://macaulay2.com/) language. Lezer is the incremental,
error-tolerant parser system used by [CodeMirror 6](https://codemirror.net/),
so this package can drive Macaulay2 syntax highlighting and structural editing
in a browser.

## Installation

```sh
npm install lezer-macaulay2
```

## Usage

```js
import { parser } from "lezer-macaulay2"

const tree = parser.parse("for i from 1 to 10 do print i")
console.log(tree.toString())
```

The exported `parser` is configured with highlighting tags. To use it in a
CodeMirror 6 language:

```js
import { LRLanguage, LanguageSupport } from "@codemirror/language"
import { parser } from "lezer-macaulay2"

export const macaulay2 = new LanguageSupport(
  LRLanguage.define({ parser })
)
```

`macaulay2Highlight` (the `styleTags` props) is also exported if you want to
configure the parser yourself.

## What it parses

- Literals: integers (decimal/binary/octal/hex), floats (including `p`
  precision and `e`/`E` exponents), strings, `///`-delimited raw strings,
  identifiers (with `'` and `$`).
- Comments: `--` line, `-* … *-` block, `#!` shebang.
- The full Macaulay2 operator table — binary, prefix, and postfix — with
  faithful per-group precedence and associativity.
- Function application by adjacency (`f x`, `f(x)`, `f[x]`, `f<|x|>`), with
  `#`/`.` member access binding tighter than application.
- Control constructs: `if`/`then`/`else`, `while`, `for` (`from`/`to`/`in`/
  `when`/`list`/`do`), `try`/`then`/`else`/`except`, `new`/`of`/`from`, and the
  control/debug keywords (`return`, `break`, `throw`, …).
- Comma sequences (`CommaList`) and `;`/newline statement separation.

Control constructs bind loosest and their clause bodies extend as far right as
possible, matching Macaulay2:

```
1 + if x then 2 else 3      parses as   1 + (if x then 2 else 3)
if x then y else z + w      parses as   if x then y else (z + w)
(if x then y else z) + w    keeps the parenthesized if as a left operand
```

## Development

The grammar is **generated**: `src/macaulay2.grammar` is produced from
`src/macaulay2.grammar.template` + `src/operator-info.json` by
`scripts/gen-grammar.js` (run automatically as the `prebuild` step).

```sh
npm run generate   # regenerate src/macaulay2.grammar
npm run build      # generate, then bundle to dist/ with @lezer/generator
npm test           # run the test corpus in test/cases/*.txt
npm run check:mem  # assert the grammar still builds under a heap cap
```

### Notes on the grammar design

- `operator-info.json` is the single source of truth for the operator table.
- Control constructs are alternatives of the one shared `expr` nonterminal, sit
  at the loosest `pctl` precedence level, and use precedence-named clause nodes
  (`ThenClause`, `FromClause`, …). Adjacency/application and `;`/newline
  separation are handled by a stack-aware external tokenizer in `src/tokens.js`
  (`appSpace`/`appIndex`/`sep`), ported from tree-sitter-macaulay2's `SPACE`
  scanner.
- The LR table is memory-sensitive to build. `@precedence` must be emitted from
  highest to lowest binding power (the order Lezer expects), and operators must
  share the single `expr` nonterminal; deviating from either makes the generator
  OOM. The healthy build peaks around ~3.3 GB — `npm run build` raises the Node
  heap limit accordingly, and `npm run check:mem` guards against regressions.

## License

MIT
