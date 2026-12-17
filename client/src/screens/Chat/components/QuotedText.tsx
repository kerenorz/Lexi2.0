import { Box } from '@mui/material';

interface QuotedTextProps {
    quote: string;
    size?: 'sm' | 'lg';
    // Lines shown before the rest is cut with an ellipsis.
    maxLines?: number;
}

// Quote Reply: a quoted part of a reply, as a grey bar above the participant's message (and above
// the message box before sending).
const QuotedText: React.FC<QuotedTextProps> = ({ quote, size = 'lg', maxLines = 3 }) => (
    <Box
        // The quote keeps its own direction: a Hebrew quote in an English message, or the reverse.
        dir="auto"
        sx={{
            borderInlineStart: '3px solid rgba(0, 0, 0, 0.25)',
            paddingInlineStart: '10px',
            marginBottom: '8px',
            color: 'rgba(0, 0, 0, 0.6)',
            fontSize: size === 'sm' ? '0.85rem' : '1rem',
            lineHeight: 1.4,
            whiteSpace: 'pre-line',
            overflowWrap: 'anywhere',
            display: '-webkit-box',
            WebkitLineClamp: maxLines,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
        }}
    >
        {quote}
    </Box>
);

export default QuotedText;
