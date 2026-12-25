import { chooseReplyVersion } from '@DAL/server-requests/conversations';
import { Box, Button, Typography } from '@mui/material';
import { MessageType } from '@root/models/AppModels';
import { useEffect, useRef, useState } from 'react';
import MessageMarkdown from './MessageMarkdown';

// Experiment option "Two Versions of a Reply": both versions together, side by side on a computer
// and one under the other on a phone. The participant picks one, or neither, or just writes on, and
// then the version shown first stays (see MessageList).

interface ReplyComparisonProps {
    message: MessageType;
    size: 'sm' | 'lg';
    onUpdateReply: (messageId: string, change: Partial<MessageType>) => void;
}

const ReplyComparison: React.FC<ReplyComparisonProps> = ({ message, size, onUpdateReply }) => {
    const [isSending, setIsSending] = useState(false);
    const [hasFailed, setHasFailed] = useState(false);
    const topRef = useRef<HTMLDivElement>(null);

    // The chat scrolls to its end on a new message; on a phone that would hide the first version's
    // start. After that scroll, hence the frame.
    useEffect(() => {
        const frame = requestAnimationFrame(() => topRef.current?.scrollIntoView({ block: 'start' }));
        return () => cancelAnimationFrame(frame);
    }, []);

    const choose = async (choice: 0 | 1 | 'neither') => {
        if (isSending) return;
        setIsSending(true);
        setHasFailed(false);
        try {
            const content = await chooseReplyVersion(message._id, choice);
            onUpdateReply(message._id, { content, comparison: undefined, askRewrite: choice === 'neither' });
        } catch (error: any) {
            // Closed on the server (another tab, or the conversation went on): the first version stays.
            if (error?.response?.status === 409) {
                onUpdateReply(message._id, { comparison: undefined });
                return;
            }
            setHasFailed(true);
            setIsSending(false);
        }
    };

    const choiceButton = { textTransform: 'none' } as const;

    return (
        <Box
            ref={topRef}
            role="group"
            aria-label="Two versions of the reply"
            sx={{ clear: 'both', marginBottom: 2 }}
        >
            <Typography variant="body2" sx={{ color: 'text.secondary', marginBottom: 1 }}>
                Here are two versions of this reply. Which one do you prefer?
            </Typography>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 2 }}>
                {message.comparison.versions.map((version, index) => (
                    <Box
                        key={index}
                        sx={{
                            border: '1px solid #d0d0d0',
                            borderRadius: '16px',
                            padding: 2,
                            display: 'flex',
                            flexDirection: 'column',
                            justifyContent: 'space-between',
                            gap: 1.5,
                            minWidth: 0,
                        }}
                    >
                        <Typography
                            variant="body2"
                            component="div"
                            dir="auto"
                            sx={{ fontSize: size === 'sm' ? '1rem' : '1.25rem', fontWeight: 500 }}
                        >
                            <MessageMarkdown content={version} />
                        </Typography>
                        <Button
                            variant="outlined"
                            sx={choiceButton}
                            disabled={isSending}
                            onClick={() => choose(index as 0 | 1)}
                        >
                            I prefer this one
                        </Button>
                    </Box>
                ))}
            </Box>
            <Box display="flex" justifyContent="center" marginTop={1}>
                <Button sx={choiceButton} disabled={isSending} onClick={() => choose('neither')}>
                    Neither
                </Button>
            </Box>
            {hasFailed && (
                <Typography role="alert" variant="caption" color="error">
                    This wasn't sent. Please try again.
                </Typography>
            )}
        </Box>
    );
};

export default ReplyComparison;
