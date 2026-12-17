// Quote Reply: the participant can quote part of a reply in their next message, as in familiar
// chat apps. The quote is stored on their message apart from what they typed; the model reads it
// as a Markdown block quote above their text.

// A quote longer than this is cut. The client cuts it the same way first.
export const MAX_QUOTE_CHARS = 4000;

// The quote as stored, or undefined when there is none to keep.
export const cleanQuote = (raw: unknown): string | undefined => {
    if (typeof raw !== 'string') return undefined;
    const quote = raw
        .replace(/\r\n?/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
        .slice(0, MAX_QUOTE_CHARS)
        .trim();
    return quote || undefined;
};

// What the model reads for a message that quotes: the quote as a block quote, then the text.
export const quotedForModel = (quote: string, text: string): string =>
    `${quote
        .split('\n')
        .map((line) => (line ? `> ${line}` : '>'))
        .join('\n')}\n\n${text}`;

// A transcript message as the model reads it.
export const withQuoteForModel = <M>(message: M): M => {
    const plain: any = typeof (message as any)?.toObject === 'function' ? (message as any).toObject() : message;
    if (!plain?.quote) return message;
    const { quote, ...rest } = plain;
    return { ...rest, content: quotedForModel(quote, rest.content ?? '') } as M;
};
