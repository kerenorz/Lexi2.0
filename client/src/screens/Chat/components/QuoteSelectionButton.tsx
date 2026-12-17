import FormatQuoteIcon from '@mui/icons-material/FormatQuote';
import { Button } from '@mui/material';
import { useEffect, useRef, useState } from 'react';

// Must match the server's cut (utils/quoteReply.ts).
export const MAX_QUOTE_CHARS = 4000;

// Replies mark their text with this attribute (Message.tsx).
const QUOTABLE = '[data-quotable]';

const BUTTON_HEIGHT = 36;
const GAP = 10;

interface Spot {
    top: number;
    left: number;
}

const quotableOf = (node: Node | null): Element | null => {
    const element = node instanceof Element ? node : node?.parentElement;
    return element?.closest(QUOTABLE) ?? null;
};

// The selected text, when it lies inside one reply.
const selectedQuote = (selection: Selection | null): string | null => {
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
    const reply = quotableOf(selection.anchorNode);
    if (!reply || reply !== quotableOf(selection.focusNode)) return null;
    const text = selection.toString().trim();
    return text ? text.slice(0, MAX_QUOTE_CHARS) : null;
};

interface QuoteSelectionButtonProps {
    onQuote: (quote: string) => void;
}

// Quote Reply: while part of a reply is selected, a Quote button floats by the selection, as in
// familiar chat apps. On touch screens it sits below the selection, since the phone's own menu
// (Copy, Look Up...) opens above it.
const QuoteSelectionButton: React.FC<QuoteSelectionButtonProps> = ({ onQuote }) => {
    const [spot, setSpot] = useState<Spot | null>(null);
    // Read on press: by then a tap may already have begun to clear the selection.
    const quoteRef = useRef<string | null>(null);

    useEffect(() => {
        const place = () => {
            const selection = window.getSelection();
            const quote = selectedQuote(selection);
            quoteRef.current = quote;
            if (!quote || !selection) {
                setSpot(null);
                return;
            }
            const box = selection.getRangeAt(0).getBoundingClientRect();
            const touch = window.matchMedia?.('(pointer: coarse)').matches ?? false;
            const below = box.bottom + GAP;
            const above = box.top - GAP - BUTTON_HEIGHT;
            // The preferred side, unless it falls off the screen.
            let top = touch ? below : above;
            if (top < GAP) top = below;
            if (top + BUTTON_HEIGHT > window.innerHeight - GAP) top = Math.max(GAP, above);
            const left = Math.min(Math.max(box.left + box.width / 2, 60), window.innerWidth - 60);
            setSpot({ top, left });
        };
        document.addEventListener('selectionchange', place);
        // The chat scrolls inside its own box; capture catches that too.
        window.addEventListener('scroll', place, true);
        window.addEventListener('resize', place);
        return () => {
            document.removeEventListener('selectionchange', place);
            window.removeEventListener('scroll', place, true);
            window.removeEventListener('resize', place);
        };
    }, []);

    if (!spot) return null;

    const quote = (event: React.PointerEvent) => {
        // Keeps the selection (and the button) in place until the quote is taken.
        event.preventDefault();
        const text = quoteRef.current;
        if (!text) return;
        onQuote(text);
        window.getSelection()?.removeAllRanges();
        quoteRef.current = null;
        setSpot(null);
    };

    return (
        <Button
            variant="contained"
            size="small"
            startIcon={<FormatQuoteIcon />}
            onPointerDown={quote}
            // Keyboard users: Enter or Space on the focused button.
            onClick={(event) => {
                if (event.detail === 0 && quoteRef.current) {
                    onQuote(quoteRef.current);
                    window.getSelection()?.removeAllRanges();
                    setSpot(null);
                }
            }}
            sx={{
                position: 'fixed',
                top: spot.top,
                left: spot.left,
                transform: 'translateX(-50%)',
                height: BUTTON_HEIGHT,
                zIndex: 1400,
                borderRadius: '18px',
                textTransform: 'none',
                boxShadow: 3,
            }}
        >
            Quote
        </Button>
    );
};

export default QuoteSelectionButton;
