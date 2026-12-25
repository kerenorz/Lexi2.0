import { Box, Typography } from "@mui/material";
import theme from "@root/Theme";
import { MessageType } from "@root/models/AppModels";
import MessageMarkdown from "./MessageMarkdown";
import QuestionBox from "./QuestionBox";
import UserAnnotation from "./UserAnnotation";
import { sendPreferredWording } from '@DAL/server-requests/conversations';
import { withUserMessageLinks } from "./userMessageLinks";
import { useEffect, useRef, useState } from "react";
import WaveSurfer from "wavesurfer.js";
import { imagesOfMessage } from './input-box/imageAttachment';
import QuotedText from './QuotedText';

interface MessageProps {
    message: MessageType;
    role: string;
    size?: 'sm' | 'lg';
    experimentHasUserAnnotation: boolean;
    handleUpdateUserAnnotation: (messageId, userAnnotation) => Promise<string | null>;
    speakerColor?: string;
    // Experiment option "Chat App Look": the participant's messages in a light grey bubble and the
    // assistant's replies as plain text across the page, as in familiar chat apps (one-on-one only).
    chatAppLook?: boolean;
    onUpdateReply?: (messageId: string, change: Partial<MessageType>) => void;
}

// The participant's bubble in the chat-app look.
const CHAT_APP_USER_BUBBLE = '#f0f0f0';

const Message: React.FC<MessageProps> = ({
    experimentHasUserAnnotation,
    size = 'lg',
    message,
    role,
    handleUpdateUserAnnotation,
    speakerColor,
    chatAppLook = false,
    onUpdateReply,
}) => {
    const isUser = role === "user";
    // A reply shown as plain text, without a bubble.
    const isPlainReply = chatAppLook && !isUser;
    // Pictures the participant attached: one shown large, several side by side.
    const images = imagesOfMessage(message);
    // Group messages carry speakerName: show a label and the speaker's color.
    const isGroupSpeaker = !isUser && !!message.speakerName;
    const assistantBg = isGroupSpeaker && speakerColor ? speakerColor : theme.palette.assistantMessage.main;
    const waveformRef = useRef(null);
    const wavesurferRef = useRef<WaveSurfer | null>(null);
    const [audioUrl, setAudioUrl] = useState<string | null>(null);
    const [isPlaying, setIsPlaying] = useState(false);

    useEffect(() => {
        if (message.content instanceof Blob) {
            const url = URL.createObjectURL(message.content);
            setAudioUrl(url);
        } else {
            setAudioUrl(null);
        }

        return () => {
            if (audioUrl) {
                URL.revokeObjectURL(audioUrl);
            }
        };
    }, [message.content]);

    useEffect(() => {
        if (audioUrl && waveformRef.current) {
            wavesurferRef.current = WaveSurfer.create({
                container: waveformRef.current,
                waveColor: "#ddd",
                progressColor: isUser ? theme.palette.primary.main : "#4caf50",
                cursorColor: "transparent",
                barWidth: 3,
                autoCenter: true,
                height: 50,
            });

            wavesurferRef.current.load(audioUrl);
        }

        return () => {
            if (wavesurferRef.current) {
                wavesurferRef.current.destroy();
            }
        };
    }, [audioUrl]);

    const getFormattedMessage = (content) => {
        if (typeof content === "string") {
        
        const parts = content
            .split(/(\*\*.*?\*\*)/g)
            .map((part) =>
                part.startsWith('**') && part.endsWith('**') ? <b key={part}>{part.slice(2, -2)}</b> : part,
            );
            // Chat App Look: addresses in the participant's own message become proper links.
            return chatAppLook && isUser ? withUserMessageLinks(parts) : parts;
        }
        else {
            // do something
        }
        
    };

    const togglePlay = () => {
        if (wavesurferRef.current) {
            wavesurferRef.current.playPause();
            setIsPlaying(!isPlaying);
        }
    };

    return (
        <Box
            sx={{
                marginBottom: 1.5,
                maxWidth: isPlainReply ? '100%' : '80%',
                width: isPlainReply ? '100%' : undefined,
                display: 'inline-block',
                float: isUser ? 'right' : 'left',
                clear: 'both',
            }}
        >
            <Box display={'flex'} flexDirection={'column'}>
                {isGroupSpeaker && (
                    <Typography
                        // Hebrew names need their own direction, as below.
                        dir="auto"
                        sx={{
                            fontFamily: 'Lato',
                            fontWeight: 700,
                            fontSize: size === 'sm' ? '0.8rem' : '0.95rem',
                            color: theme.palette.primary.main,
                            marginBottom: '2px',
                            marginLeft: '8px',
                        }}
                    >
                        {message.speakerName}
                    </Typography>
                )}
                <Box
                    sx={
                        chatAppLook
                            ? {
                                  marginBottom: 1,
                                  padding: isUser ? '10px 16px' : '4px 4px 8px',
                                  borderRadius: isUser ? '20px' : 0,
                                  background: isUser ? CHAT_APP_USER_BUBBLE : 'transparent',
                                  display: isUser ? 'inline-block' : 'block',
                                  clear: 'both',
                                  float: isUser ? 'right' : 'none',
                                  fontFamily: 'Lato',
                              }
                            : {
                                  marginBottom: 1,
                                  padding: '16px 16px 24px 16px',
                                  borderRadius: isUser ? '26px 26px 0 26px' : '26px 26px 26px 0',
                                  background: isUser ? theme.palette.userMessage.main : assistantBg,
                                  display: 'inline-block',
                                  clear: 'both',
                                  float: isUser ? 'right' : 'left',
                                  fontFamily: 'Lato',
                              }
                    }
                >
                {audioUrl ? (
                        <Box sx={{ display: "flex", alignItems: "center" }}>
                            <button onClick={togglePlay} style={{ marginRight: 10 }}>
                                {isPlaying ? "⏸️" : "▶️"}
                            </button>
                            <div ref={waveformRef} style={{ width: "150px" }} />
                        </Box>
                    ) : (
                        <>
                            {images.length === 1 && (
                                <Box
                                    component="img"
                                    src={images[0]}
                                    alt="Attached"
                                    sx={{
                                        display: 'block',
                                        maxWidth: '100%',
                                        maxHeight: 320,
                                        borderRadius: '16px',
                                        marginBottom: message.content ? 1 : 0,
                                    }}
                                />
                            )}
                            {images.length > 1 && (
                                <Box
                                    sx={{
                                        display: 'flex',
                                        flexWrap: 'wrap',
                                        gap: 1,
                                        marginBottom: message.content ? 1 : 0,
                                    }}
                                >
                                    {images.map((src, index) => (
                                        <Box
                                            key={index}
                                            component="img"
                                            src={src}
                                            alt={`Attached ${index + 1}`}
                                            sx={{
                                                display: 'block',
                                                width: 140,
                                                height: 140,
                                                maxWidth: 'calc(50% - 4px)',
                                                objectFit: 'cover',
                                                borderRadius: '12px',
                                            }}
                                        />
                                    ))}
                                </Box>
                            )}
                            {isUser && message.quote && <QuotedText quote={message.quote} size={size} />}
                            {(!images.length || !!message.content) && (
                                <Typography
                                    variant="body2"
                                    // A reply renders as Markdown (paragraphs, lists, cards), which must not sit in a <p>.
                                    component={isUser ? "p" : "div"}
                                    // Per-message direction so Hebrew punctuation lands on the right.
                                    // `auto`, not `rtl`, since English studies use this too.
                                    dir="auto"
                                    // Quote Reply: text selected inside a reply can be quoted.
                                    {...(!isUser && { 'data-quotable': 'true' })}
                                    sx={{
                                        // Markdown lays out a reply's lines itself; the user's own text keeps its line breaks.
                                        whiteSpace: isUser ? "pre-line" : "normal",
                                        fontSize: size === "sm" ? "1rem" : "1.25rem",
                                        fontWeight: 500,
                                    }}
                                >
                                    {isUser ? (
                                        getFormattedMessage(message.content)
                                    ) : (
                                        <MessageMarkdown content={message.content} />
                                    )}
                                </Typography>
                            )}
                        </>
                    )}
                </Box>
                {!isUser && experimentHasUserAnnotation && message._id && (
                    <UserAnnotation
                        key={message._id}
                        message={message}
                        handleUpdateUserAnnotation={handleUpdateUserAnnotation}
                    />
                )}
                {!isUser && message.askRewrite && message._id && (
                    <QuestionBox
                        question="How would you have liked it to be written?"
                        closeText="Skip"
                        onSend={(text) => sendPreferredWording(message._id, text)}
                        onClose={() => onUpdateReply?.(message._id, { askRewrite: undefined })}
                    />
                )}
            </Box>
        </Box>
    );
};

export default Message;
