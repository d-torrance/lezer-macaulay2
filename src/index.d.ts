import { LRParser } from "@lezer/lr"
import { NodePropSource, Parser, ParseWrapper } from "@lezer/common"

/// A Lezer parser for the Macaulay2 language, configured with highlighting
/// tags. It leaves docstrings and `TEST` blocks as strings; configure it with
/// `wrap: configureNesting()` to parse them too.
export declare const parser: LRParser

/// The `styleTags` props the exported parser is configured with. Only needed if
/// you want to configure the raw parser yourself.
export declare const macaulay2Highlight: NodePropSource

/// A Lezer parser for SimpleDoc, the docstring language of `doc ///...///`,
/// configured with highlighting tags. Like `parser`, it needs
/// `wrap: configureNesting()` to parse the Macaulay2 inside a docstring.
export declare const simpleDocParser: LRParser

/// The `styleTags` props the exported SimpleDoc parser is configured with.
export declare const simpleDocHighlight: NodePropSource

/// Creates a parse wrapper that parses docstrings (`doc ///...///`) as
/// SimpleDoc, the bodies of `TEST ///...///` as Macaulay2, and the Macaulay2
/// inside a docstring. Configure both `parser` and `simpleDocParser` with it.
///
/// By default it nests `parser`, and `simpleDocParser` set up to parse the
/// Macaulay2 in a docstring. Pass your own, for example a CodeMirror
/// language's parsers, so that props you add to them also apply to the code
/// they nest.
export declare function configureNesting(config?: {
  macaulay2?: Parser,
  simpleDoc?: Parser
}): ParseWrapper
