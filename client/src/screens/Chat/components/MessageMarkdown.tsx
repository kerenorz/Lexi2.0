import PublicOutlinedIcon from '@mui/icons-material/PublicOutlined';
import { Box } from '@mui/material';
import { createContext, isValidElement, useContext } from 'react';
import ReactMarkdown, { Components } from 'react-markdown';
import remarkBreaks from 'remark-breaks';
import remarkGfm from 'remark-gfm';

// Renders an assistant reply the way familiar chat apps do: lists, headings and bold as
// formatting, and links as short labels instead of raw `[text](https://...)` markup.
//  - A link inside a sentence becomes a small chip with the site's name.
//  - A list whose every item carries one link (hotels, articles, recipes...) becomes a stack of
//    cards: the item's text, then the site's name, the whole card opening the link.
// Raw HTML in the reply is not rendered (react-markdown's default), so a reply cannot inject markup.

type HastNode = {
    type?: string;
    tagName?: string;
    value?: string;
    properties?: Record<string, unknown>;
    children?: HastNode[];
};

const hrefsIn = (node: HastNode | undefined, found: Set<string> = new Set()): Set<string> => {
    if (!node) return found;
    if (node.type === 'element' && node.tagName === 'a' && typeof node.properties?.href === 'string') {
        found.add(node.properties.href);
    }
    node.children?.forEach((child) => hrefsIn(child, found));
    return found;
};

// The direction of a block, from the first letter in its text: Hebrew or Arabic reads right to
// left, Latin, Greek or Cyrillic left to right. Lists and quotes need this set from here: their
// lines each carry dir="auto", and a browser skips those when it works out dir="auto" for the
// block around them, so the block fell back to left to right and its numbers and bullets sat on
// the left of Hebrew text.
const plainTextOf = (node: HastNode | undefined): string =>
    !node ? '' : node.type === 'text' ? node.value ?? '' : (node.children ?? []).map(plainTextOf).join('');

const FIRST_STRONG_LETTER = /([\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF])|([A-Za-z\u00C0-\u024F\u0370-\u04FF])/;

const directionOf = (node: HastNode | undefined): 'rtl' | 'ltr' | 'auto' => {
    const match = FIRST_STRONG_LETTER.exec(plainTextOf(node));
    if (!match) return 'auto';
    return match[1] ? 'rtl' : 'ltr';
};

const isWebLink = (href: string | undefined): href is string => !!href && /^https?:\/\//i.test(href);

export const siteNameOf = (href: string): string => {
    try {
        return new URL(href).hostname.replace(/^www\./i, '');
    } catch {
        return href;
    }
};

// The words of a link, bold and italic included ("[**Title**](url)" reads as "Title").
const textOf = (children: React.ReactNode): string => {
    if (Array.isArray(children)) return children.map(textOf).join('');
    if (typeof children === 'string' || typeof children === 'number') return String(children);
    if (isValidElement<{ children?: React.ReactNode }>(children)) return textOf(children.props.children);
    return '';
};

// True when a link's text says nothing beyond the address itself ("booking.com", a pasted URL).
const isJustTheAddress = (text: string, href: string): boolean => {
    const plain = text
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, '')
        .replace(/^www\./, '')
        .replace(/\/$/, '');
    const site = siteNameOf(href).toLowerCase();
    return !plain || plain === site || plain.startsWith(`${site}/`) || href.toLowerCase().includes(plain);
};

// Some models (OpenAI's, when they search the web) mark their sources inline with private-use
// characters around ids that point into the search results, e.g. "<U+E200>cite<U+E202>turn0search0<U+E201>".
// They are not links and show as empty boxes, so they are hidden: in replies saved before the server
// dropped them, and while a reply is still arriving (a marker cut off at the end goes too).
const CITATION_MARKER = /[\uE000-\uF8FF]?cite(?:[\uE000-\uF8FF][A-Za-z0-9_]+)+[\uE000-\uF8FF]?/g;
const CITATION_MARKER_CUT_OFF = /[\uE000-\uF8FF]cite(?:[\uE000-\uF8FF][A-Za-z0-9_]*)*$/;
const PRIVATE_USE = /[\uE000-\uF8FF]/g;

export const stripCitationMarkers = (content: string): string =>
    content
        .replace(CITATION_MARKER, '')
        .replace(CITATION_MARKER_CUT_OFF, '')
        .replace(PRIVATE_USE, '')
        .replace(/[ \t]+$/gm, '');

// Search-grounded replies often cite as "...sentence. ([site](url))"; drop the wrapping parentheses
// so the chip or card does not end up as "( )".
export const tidyCitations = (content: string): string =>
    content.replace(/\(\s*(\[[^\]\n]+\]\([^)\s]+\))\s*\)/g, ' $1');

// Boxes written as characters at the start of a line ("\u2610 text"), hidden like a checklist's boxes.
const BOX_CHARACTER = /^(\s*(?:(?:[-*+]|\d+[.)])\s+)?)[\u2610\u2611\u2612\u25A1\u25A2]\uFE0F?[ \t]*/gm;

export const dropBoxes = (content: string): string => content.replace(BOX_CHARACTER, '$1');

// Inside a card the whole card is the link, so its own link renders as plain text (no nested <a>).
const CardHrefContext = createContext<string | null>(null);
const CardListContext = createContext(false);

const linkProps = (href: string) => ({
    href,
    target: '_blank',
    rel: 'noopener noreferrer',
});

const SiteChip: React.FC<{ href: string }> = ({ href }) => (
    <Box
        component="a"
        {...linkProps(href)}
        dir="ltr"
        sx={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            verticalAlign: 'middle',
            margin: '0 4px',
            padding: '1px 8px',
            borderRadius: '999px',
            background: 'rgba(0, 0, 0, 0.07)',
            color: 'inherit',
            fontSize: '0.75em',
            lineHeight: 1.6,
            textDecoration: 'none',
            whiteSpace: 'nowrap',
            maxWidth: '100%',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            '&:hover': { background: 'rgba(0, 0, 0, 0.12)' },
        }}
    >
        <PublicOutlinedIcon sx={{ fontSize: '1.1em', opacity: 0.7 }} />
        {siteNameOf(href)}
    </Box>
);

const InlineLink: Components['a'] = ({ href, children }) => {
    const cardHref = useContext(CardHrefContext);
    if (!isWebLink(href)) return <>{children}</>;
    const text = textOf(children);
    if (cardHref === href) {
        // The card shows the site's name in its footer; keep only words that add meaning.
        return isJustTheAddress(text, href) ? null : <>{children}</>;
    }
    if (isJustTheAddress(text, href)) return <SiteChip href={href} />;
    return (
        <>
            <Box component="a" {...linkProps(href)} sx={{ color: 'inherit', textDecorationThickness: '1px' }}>
                {children}
            </Box>
            <SiteChip href={href} />
        </>
    );
};

const isCardItem = (li: HastNode): boolean => {
    const hrefs = Array.from(hrefsIn(li));
    return hrefs.length === 1 && isWebLink(hrefs[0]);
};

const isCardList = (list: HastNode | undefined): boolean => {
    const items = (list?.children ?? []).filter((child) => child.type === 'element' && child.tagName === 'li');
    return items.length > 0 && items.every(isCardItem);
};

const listStyle = { margin: '0.25em 0 0.6em', paddingInlineStart: '1.4em' };

type ListProps = { node?: HastNode; children?: React.ReactNode };

const List: React.FC<ListProps & { tag: 'ul' | 'ol' }> = ({ tag, node, children }) => {
    if (isCardList(node)) {
        return (
            <CardListContext.Provider value>
                <Box
                    component={tag}
                    dir={directionOf(node)}
                    sx={{ listStyle: 'none', margin: '0.4em 0', padding: 0 }}
                >
                    {children}
                </Box>
            </CardListContext.Provider>
        );
    }
    return (
        <CardListContext.Provider value={false}>
            <Box component={tag} dir={directionOf(node)} sx={listStyle}>
                {children}
            </Box>
        </CardListContext.Provider>
    );
};

const UnorderedList: React.FC<ListProps> = (props) => <List tag="ul" {...props} />;
const OrderedList: React.FC<ListProps> = (props) => <List tag="ol" {...props} />;

const ListItem: React.FC<{ node?: HastNode; children?: React.ReactNode }> = ({ node, children }) => {
    const inCardList = useContext(CardListContext);
    if (!inCardList) {
        return (
            <li dir="auto" style={{ marginBottom: '0.25em' }}>
                {children}
            </li>
        );
    }
    const [href] = Array.from(hrefsIn(node));
    return (
        <Box component="li" sx={{ marginBottom: '8px' }}>
            <Box
                component="a"
                {...linkProps(href)}
                dir="auto"
                sx={{
                    display: 'block',
                    padding: '10px 14px',
                    borderRadius: '14px',
                    background: '#ffffff',
                    border: '1px solid rgba(0, 0, 0, 0.08)',
                    color: 'inherit',
                    textDecoration: 'none',
                    '&:hover': { borderColor: 'rgba(0, 0, 0, 0.2)' },
                    '& p': { margin: 0 },
                }}
            >
                <CardHrefContext.Provider value={href}>{children}</CardHrefContext.Provider>
                {/* Follows the card's direction, so the site's name sits under the start of the text. */}
                <Box
                    sx={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        marginTop: '6px',
                        fontSize: '0.75em',
                        opacity: 0.7,
                    }}
                >
                    <PublicOutlinedIcon sx={{ fontSize: '1.2em' }} />
                    <span
                        dir="ltr"
                        style={{
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                        }}
                    >
                        {siteNameOf(href)}
                    </span>
                </Box>
            </Box>
        </Box>
    );
};

const Heading: React.FC<{ children?: React.ReactNode }> = ({ children }) => (
    <Box component="p" dir="auto" sx={{ fontWeight: 700, fontSize: '1.05em', margin: '0.6em 0 0.3em' }}>
        {children}
    </Box>
);

const components: Components = {
    p: ({ children }) => (
        <Box component="p" dir="auto" sx={{ margin: '0 0 0.6em', '&:last-child': { marginBottom: 0 } }}>
            {children}
        </Box>
    ),
    a: InlineLink,
    ul: UnorderedList as Components['ul'],
    ol: OrderedList as Components['ol'],
    li: ListItem as Components['li'],
    // Checklists ("- [ ] text") show as plain points: a box that can't be ticked looks broken in a chat.
    input: () => null,
    h1: Heading,
    h2: Heading,
    h3: Heading,
    h4: Heading,
    h5: Heading,
    h6: Heading,
    // Remote images are not loaded (privacy, layout); show them as a link to the picture instead.
    img: ({ src }) => (isWebLink(src) ? <SiteChip href={src} /> : null),
    code: ({ children }) => (
        <Box
            component="code"
            dir="ltr"
            sx={{
                fontFamily: 'monospace',
                fontSize: '0.9em',
                background: 'rgba(0,0,0,0.06)',
                borderRadius: '4px',
                px: '4px',
            }}
        >
            {children}
        </Box>
    ),
    pre: ({ children }) => (
        <Box component="pre" dir="ltr" sx={{ overflowX: 'auto', whiteSpace: 'pre', margin: '0.4em 0' }}>
            {children}
        </Box>
    ),
    table: ({ children }) => (
        <Box sx={{ overflowX: 'auto', margin: '0.4em 0' }}>
            <Box
                component="table"
                dir="auto"
                sx={{
                    borderCollapse: 'collapse',
                    '& th, & td': {
                        border: '1px solid rgba(0,0,0,0.15)',
                        padding: '4px 8px',
                    },
                }}
            >
                {children}
            </Box>
        </Box>
    ),
    blockquote: ({ node, children }) => (
        <Box
            component="blockquote"
            dir={directionOf(node as HastNode)}
            sx={{
                margin: '0.4em 0',
                paddingInlineStart: '0.8em',
                borderInlineStart: '3px solid rgba(0,0,0,0.2)',
            }}
        >
            {children}
        </Box>
    ),
};

const MessageMarkdown: React.FC<{ content: unknown }> = ({ content }) =>
    typeof content === 'string' ? (
        <ReactMarkdown remarkPlugins={[remarkGfm, remarkBreaks]} components={components}>
            {dropBoxes(tidyCitations(stripCitationMarkers(content)))}
        </ReactMarkdown>
    ) : null;

export default MessageMarkdown;
