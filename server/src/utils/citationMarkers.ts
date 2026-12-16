// Some models (OpenAI's, when they search the web) mark their sources inline with private-use
// characters around ids that point into the search results, e.g. "<U+E200>cite<U+E202>turn0search0<U+E201>".
// The ids are not links and mean nothing to a reader, and the characters show as empty boxes, so a
// reply is saved without them. A word "cite" in ordinary text is left alone: the marker form needs
// a private-use character right after it.
const CITATION_MARKER = /[-]?cite(?:[-][A-Za-z0-9_]+)+[-]?/g;
const PRIVATE_USE = /[-]/g;

export const stripCitationMarkers = (text: string): string =>
    text.replace(CITATION_MARKER, '').replace(PRIVATE_USE, '').replace(/[ \t]+$/gm, '');
