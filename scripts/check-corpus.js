// Parses every package in a Macaulay2 source tree and reports how many files
// come out without a single error node.  The unit corpus in test/cases only
// covers snippets that were written with the grammar in mind; this is the check
// that catches constructs real Macaulay2 uses and the grammar does not know.
//
//   node scripts/check-corpus.js [path/to/Macaulay2/packages]
//   M2_PACKAGES=... npm run check:corpus
//
// Skips (exit 0) when no package directory is available, so it can sit in front
// of a build on a machine that has no M2 checkout.
import { readdirSync, readFileSync, statSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import { parser } from '../dist/index.js'

// Raise these as the grammar improves; never lower one to make a run pass.
const MIN_CLEAN = 300
const MAX_ERRORS = 0

const CANDIDATES = [
  process.argv[2],
  process.env.M2_PACKAGES,
  join(dirname(fileURLToPath(import.meta.url)), '../../M2/M2/Macaulay2/packages'),
].filter(Boolean)

const dir = CANDIDATES.find(d => { try { return statSync(d).isDirectory() } catch { return false } })
if (!dir) {
  console.log('no Macaulay2 package directory found; skipping corpus check')
  console.log('(pass one as an argument or set M2_PACKAGES)')
  process.exit(0)
}

// M2 stops reading a file at a top-level `end`, so everything after it is inert
// scratch text -- notes, shell transcripts, half-finished code -- that M2 never
// parses either.  Cut there.
//
// Finding that `end` needs to know what is inside a string or a comment, which
// is exactly what the parser already knows, so ask it rather than guess with a
// regex: parse once and take the first Identifier node spelled `end` that
// starts a line.  (`end` is not a keyword -- it is a protected symbol, and
// Macaulay2/d/interp.dd stops the toplevel loop when a statement's value is that
// symbol -- so it appears in the tree as an ordinary Identifier.  One inside a
// string is covered by the String node and never becomes an Identifier at all.)
//
// Starting a line is the test for "top level" rather than being a direct child
// of Program, because the scratch text after `end` can pull it into a larger
// broken expression: NumericSolutions.m2 follows `end` with prose beginning
// "when using this package", and `when` continues the preceding statement.
function readSource(file) {
  const src = readFileSync(file, 'utf8')
  let cut = -1
  parser.parse(src).iterate({ enter: n => {
    if (cut >= 0) return false
    if (n.type.name === 'Identifier' && (n.from === 0 || src[n.from - 1] === '\n') &&
        src.slice(n.from, n.to) === 'end') cut = n.from
  } })
  return cut < 0 ? src : src.slice(0, cut)
}

const files = readdirSync(dir).filter(f => f.endsWith('.m2')).map(f => join(dir, f))
let clean = 0, errors = 0
const worst = []

for (const file of files) {
  const src = readSource(file)
  let tree
  try {
    tree = parser.parse(src)
  } catch (e) {
    errors++
    worst.push([file, 1, `threw: ${e.message}`])
    continue
  }
  const positions = []
  tree.iterate({ enter: n => { if (n.type.isError) positions.push(n.from) } })
  if (!positions.length) { clean++; continue }
  errors += positions.length
  const line = src.slice(0, positions[0]).split('\n').length
  const text = src.split('\n')[line - 1] || ''
  worst.push([file, positions.length, `L${line}: ${text.trim().slice(0, 80)}`])
}

worst.sort((a, b) => b[1] - a[1])
for (const [file, n, msg] of worst.slice(0, 20))
  console.log(`${String(n).padStart(4)}  ${file.split('/').pop().padEnd(34)} ${msg}`)

console.log(`\n${clean}/${files.length} files parse clean, ${errors} error nodes`)

if (clean < MIN_CLEAN || errors > MAX_ERRORS) {
  console.error(`\nREGRESSION: expected >= ${MIN_CLEAN} clean and <= ${MAX_ERRORS} errors`)
  process.exit(1)
}
console.log(`baseline held (>= ${MIN_CLEAN} clean, <= ${MAX_ERRORS} errors)`)
