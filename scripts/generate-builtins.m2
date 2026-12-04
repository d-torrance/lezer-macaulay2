-- Regenerates src/builtins.js; run with `npm run update`.
needsPackage "Style"
generateGrammar("src/builtins.js.in", "src/builtins.js",
    L -> demark(",\n  ", format \ L))
