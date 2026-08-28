// Regression guard for the LR-table blow-up documented in the grammar template.
// Generates the grammar and runs @lezer/generator's buildParserFile under a heap
// cap.  The build peaks around ~365 MB, in the same range as @lezer/python (406
// MB) and @lezer/javascript (561 MB) measured the same way.
//
// It used to take ~3.4 GB, because each control construct spelled its own chain
// of optional trailing clauses and those continuation contexts multiplied with
// the ~24 operator precedence levels.  Giving every construct one shared clause
// list fixed that.  A 768 MB cap leaves room for ordinary growth while failing
// loudly if a change reintroduces the multiplication -- reverting to per-
// construct clause sets alone costs ~1269 MB and would trip this.
//
//   node --max-old-space-size=768 scripts/check-mem.js
//
// (the `check:mem` npm script sets the cap for you).
import { execFileSync } from 'child_process'
import { buildParserFile } from '@lezer/generator'
import { readFileSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
execFileSync('node', [join(root, 'scripts/gen-grammar.js')], { stdio: 'inherit' })

const file = join(root, 'src/macaulay2.grammar')
const t0 = Date.now()
buildParserFile(readFileSync(file, 'utf8'), { fileName: file, moduleStyle: 'es' })
const rss = (process.memoryUsage().rss / 1048576).toFixed(0)
console.log(`grammar builds OK in ${((Date.now() - t0) / 1000).toFixed(1)}s, peak rss ~${rss} MB`)
