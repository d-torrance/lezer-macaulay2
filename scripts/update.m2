-- Regenerates src/builtins.js and src/operator-info.json; run with
-- `npm run update`.
needsPackage "Style"
generateGrammar("src/builtins.js.in", "src/builtins.js",
    L -> demark(",\n  ", format \ L))

-- The operator table below is adapted from get-operators.m2 on the
-- get-operators branch of https://github.com/d-torrance/tree-sitter-macaulay2.
needsPackage "JSON"

importFrom(Core, "getParsing")

-- Keywords that the grammar handles with dedicated rules rather than the
-- generic operator tables.
specialKeywords = {
    symbol ;,
    symbol do,
    symbol else,
    symbol except,
    symbol for,
    symbol from,
    symbol global,
    symbol if,
    symbol in,
    symbol list,
    symbol local,
    symbol new,
    symbol of,
    symbol symbol,
    symbol then,
    symbol threadLocal,
    symbol to,
    symbol try,
    symbol when,
    symbol while,
    symbol (, symbol ),
    symbol [, symbol ],
    symbol {, symbol },
    symbol <|, symbol |>
}

keywords = unique select(values Core.Dictionary,
    x -> instance(x, Keyword) and not isMember(x, specialKeywords))

binary = new MutableHashTable
unary = new MutableHashTable
postfix = new MutableHashTable

scan(keywords, k -> (
	(prec, binstr, unstr) := toSequence getParsing k;
	-- A binary keyword is filed by comparing prec against binstr, so one
	-- whose prec is neither value would match no branch below and vanish
	-- from every table without a diagnostic.  Reject the shape instead:
	-- with this checked, the branches are exhaustive.  Guarding them on
	-- binstr != -1 also keeps a non-binary keyword whose prec happened to
	-- be 0 from being filed as right-associative at strength -1.
	if binstr != -1 and prec != binstr and prec != binstr + 1 then error(
	    "keyword with unclassifiable precedence: " | toString k | " " |
	    toString getParsing k);
	if binstr != -1 and prec == binstr + 1 then (
	    binary#("right", binstr) ??= {};
	    binary#("right", binstr) |= {k});
	if binstr != -1 and prec == binstr then (
	    binary#("left", binstr) ??= {};
	    binary#("left", binstr) |= {k});
	-- Key the unary table on 1/0 rather than true/false: Boolean has no ?
	-- method, so a (Boolean, ZZ) key would make the sort below fail.
	if binstr != -1 and unstr != -1 then (
	    unary#(1, unstr) ??= {};
	    unary#(1, unstr) |= {k});
	if binstr == -1 and unstr != -1 then (
	    unary#(0, unstr) ??= {};
	    unary#(0, unstr) |= {k});
	if binstr == -1 and unstr == -1 then (
	    postfix#prec ??= {};
	    postfix#prec |= {k})))

-- Core binds some keywords under a second name, such as ⊗ for **.  values
-- Core.Dictionary returns the same Keyword for both, so read the aliases from
-- the keys instead, keeping those whose target is in the tables above.
operators = set apply(flatten join(values binary, values unary, values postfix),
    toString)
synonyms = hashTable select(apply(pairs Core.Dictionary, (k, v) -> (k, toString v)),
    (k, v) -> instance(Core.Dictionary#k, Keyword) and k != v
    and not match("\\$", k) and operators#?v)

operatorInfo = hashTable {
    "adjacent" => (getParsing symbol SPACE)#1,
    "binary" => apply(sort keys binary, (assoc, prec) -> hashTable {
	    "associativity" => assoc,
	    "precedence" => prec,
	    "symbols" => sort binary#(assoc, prec)}),
    "unary" => apply(sort keys unary, (bin, prec) -> hashTable {
	    "binary" => bin == 1,
	    "precedence" => prec,
	    "symbols" => sort unary#(bin, prec)}),
    "postfix" => apply(sort keys postfix, prec -> hashTable {
	    "precedence" => prec,
	    "symbols" => sort postfix#prec}),
    "synonyms" => synonyms}

printerr "generating src/operator-info.json"
"src/operator-info.json" << toJSON(operatorInfo, Indent => 2, Sort => true) << endl << close
