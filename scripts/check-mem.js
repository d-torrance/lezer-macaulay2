// Regression guard for the LR-table blow-up documented in the grammar template.
// Generates the grammar and runs @lezer/generator's buildParserFile under a
// heap cap.  The healthy build peaks around ~3.35 GB; the historical blow-ups
// (control as a left operand, or operators with a separate right-operand
// nonterminal) run well past 4.5 GB.  A 4.6 GB cap passes today and fails loudly
// if a future change reintroduces the explosion.
//
//   node --max-old-space-size=4608 scripts/check-mem.js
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
