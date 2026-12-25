import ThumbDownIcon from '@mui/icons-material/ThumbDown';
import ThumbDownOutlinedIcon from '@mui/icons-material/ThumbDownOutlined';
import ThumbUpIcon from '@mui/icons-material/ThumbUp';
import ThumbUpOutlinedIcon from '@mui/icons-material/ThumbUpOutlined';
import { Box } from '@mui/material';
import { MessageType } from '@root/models/AppModels';
import { useRef, useState } from 'react';
import { sendReplyFeedback } from '@DAL/server-requests/conversations';
import QuestionBox from './QuestionBox';

const QUESTIONS = {
    '1': 'What worked for you in this reply?',
    '-1': "What didn't work for you in this reply?",
};

interface MessageProps {
    message: MessageType;
    handleUpdateUserAnnotation: (messageId, userAnnotation) => Promise<string | null>;
}

const UserAnnotation: React.FC<MessageProps> = ({ message, handleUpdateUserAnnotation }) => {
    // The open follow-up question, if any (Ask Why After Like or Dislike).
    const [question, setQuestion] = useState<{ feedbackId: string; annotation: 1 | -1 } | null>(null);
    const lastMark = useRef(0);

    const mark = async (annotation: 1 | 0 | -1) => {
        setQuestion(null);
        const current = ++lastMark.current;
        const feedbackId = await handleUpdateUserAnnotation(message._id, annotation);
        // A quicker second click wins.
        if (feedbackId && annotation !== 0 && current === lastMark.current)
            setQuestion({ feedbackId, annotation });
    };

    return (
        <Box>
            <Box display={'flex'} gap={1}>
                {message.userAnnotation === 1 ? (
                    <ThumbUpIcon
                        color="secondary"
                        style={{ cursor: 'pointer', fontSize: '1.1rem' }}
                        onClick={() => mark(0)}
                    />
                ) : (
                    <ThumbUpOutlinedIcon
                        color="secondary"
                        style={{ cursor: 'pointer', fontSize: '1.1rem' }}
                        onClick={() => mark(1)}
                    />
                )}
                {message.userAnnotation === -1 ? (
                    <ThumbDownIcon
                        color="secondary"
                        style={{ cursor: 'pointer', fontSize: '1.1rem' }}
                        onClick={() => mark(0)}
                    />
                ) : (
                    <ThumbDownOutlinedIcon
                        color="secondary"
                        style={{ cursor: 'pointer', fontSize: '1.1rem' }}
                        onClick={() => mark(-1)}
                    />
                )}
            </Box>
            {question && (
                <QuestionBox
                    key={question.feedbackId}
                    question={QUESTIONS[question.annotation]}
                    onSend={(text) => sendReplyFeedback(message._id, question.feedbackId, text)}
                    onClose={() => setQuestion(null)}
                />
            )}
        </Box>
    );
};

export default UserAnnotation;
