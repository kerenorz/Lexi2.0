import { Fragment, ReactNode } from 'react';

// "Chat App Look": web addresses in the participant's own message show the way familiar chat apps
// show them: the full address, kept left-to-right inside a Hebrew (right-to-left) line, wrapping
// inside the bubble instead of running out of it, and opening in a new tab.

const URL_PATTERN = /(https?:\/\/[^\s<>"]+)/g;
// Punctuation typed right after an address belongs to the sentence, not the address.
const TRAILING_PUNCTUATION = /[.,;:!?)\]}'"״׳]+$/;

const linkStyle: React.CSSProperties = {
    color: 'inherit',
    textDecoration: 'underline',
    textDecorationThickness: '1px',
    // An English address in a Hebrew line: its own left-to-right run, so its parts don't swap places.
    unicodeBidi: 'isolate',
    // The address moves to its own line as a whole when it doesn't fit, and breaks inside only
    // when it is wider than the bubble itself, rather than overflowing it.
    display: 'inline-block',
    maxWidth: '100%',
    overflowWrap: 'anywhere',
};

const linkify = (text: string, keyPrefix: string): ReactNode[] => {
    const nodes: ReactNode[] = [];
    text.split(URL_PATTERN).forEach((chunk, i) => {
        if (!chunk) return;
        if (i % 2 === 0) {
            nodes.push(chunk);
            return;
        }
        const trailing = TRAILING_PUNCTUATION.exec(chunk)?.[0] ?? '';
        const href = trailing ? chunk.slice(0, -trailing.length) : chunk;
        nodes.push(
            <a
                key={`${keyPrefix}-${i}`}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                dir="ltr"
                style={linkStyle}
            >
                {href}
            </a>,
        );
        if (trailing) nodes.push(trailing);
    });
    return nodes;
};

// Turns the addresses in already-formatted message parts (text and <b> elements) into links.
export const withUserMessageLinks = (parts: ReactNode[]): ReactNode[] =>
    parts.map((part, i) =>
        typeof part === 'string' ? <Fragment key={`t-${i}`}>{linkify(part, `l-${i}`)}</Fragment> : part,
    );
