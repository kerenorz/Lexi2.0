import CloseIcon from '@mui/icons-material/Close';
import { Box, Button, IconButton, TextField, Typography } from '@mui/material';
import { sendReplyFeedback } from '@DAL/server-requests/conversations';
import { useEffect, useRef, useState } from 'react';
import { enterKeyHintFor, isTouchFirstDevice, shouldSendOnEnter } from './input-box/enterKey';

// Experiment option "Ask Why After Like or Dislike": one open question under a reply the
// participant marked. It can be closed or ignored; the conversation goes on either way.

const THANKS_MS = 3000;
// The server cuts at the same length.
const MAX_FEEDBACK_CHARS = 4000;

const QUESTIONS = {
    '1': 'What worked for you in this reply?',
    '-1': "What didn't work for you in this reply?",
};

interface ReplyFeedbackBoxProps {
    messageId: string;
    feedbackId: string;
    annotation: 1 | -1;
    onClose: () => void;
}

const ReplyFeedbackBox: React.FC<ReplyFeedbackBoxProps> = ({ messageId, feedbackId, annotation, onClose }) => {
    const [text, setText] = useState('');
    const [status, setStatus] = useState<'open' | 'sending' | 'failed' | 'sent'>('open');
    const boxRef = useRef<HTMLDivElement>(null);
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;

    // Under the last reply the box can open below the visible part of the chat. No focus is taken,
    // so a phone's keyboard doesn't jump up.
    useEffect(() => {
        boxRef.current?.scrollIntoView({ block: 'nearest' });
    }, []);

    useEffect(() => {
        if (status !== 'sent') return;
        const timer = setTimeout(() => onCloseRef.current(), THANKS_MS);
        return () => clearTimeout(timer);
    }, [status]);

    const send = async () => {
        if (!text.trim() || status === 'sending') return;
        setStatus('sending');
        try {
            await sendReplyFeedback(messageId, feedbackId, text);
            setStatus('sent');
        } catch {
            // The text stays, so nothing typed is lost.
            setStatus('failed');
        }
    };

    if (status === 'sent') {
        return (
            <Typography role="status" variant="body2" sx={{ marginTop: 1, color: 'text.secondary' }}>
                Thanks
            </Typography>
        );
    }

    return (
        <Box
            ref={boxRef}
            sx={{
                marginTop: 1,
                width: '100%',
                maxWidth: 520,
                minWidth: { xs: 240, sm: 380 },
            }}
        >
            <Box display="flex" alignItems="center" justifyContent="space-between">
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                    {QUESTIONS[annotation]}
                </Typography>
                <IconButton size="small" aria-label="Close the question" onClick={onClose}>
                    <CloseIcon sx={{ fontSize: '1.1rem' }} />
                </IconButton>
            </Box>
            <Box display="flex" alignItems="flex-end" gap={1}>
                <TextField
                    fullWidth
                    multiline
                    maxRows={5}
                    size="small"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    // As in the message box: Enter sends on a computer and adds a line on a phone.
                    onKeyDown={(e) => {
                        if (!shouldSendOnEnter(e, isTouchFirstDevice())) return;
                        e.preventDefault();
                        send();
                    }}
                    disabled={status === 'sending'}
                    // Per-text direction, as in the chat.
                    inputProps={{
                        dir: 'auto',
                        maxLength: MAX_FEEDBACK_CHARS,
                        enterKeyHint: enterKeyHintFor(isTouchFirstDevice()),
                        'aria-label': QUESTIONS[annotation],
                    }}
                />
                <Button
                    size="small"
                    sx={{ textTransform: 'none' }}
                    onClick={send}
                    disabled={!text.trim() || status === 'sending'}
                >
                    Send
                </Button>
            </Box>
            {status === 'failed' && (
                <Typography role="alert" variant="caption" color="error">
                    This wasn't sent. Please try again.
                </Typography>
            )}
        </Box>
    );
};

export default ReplyFeedbackBox;
