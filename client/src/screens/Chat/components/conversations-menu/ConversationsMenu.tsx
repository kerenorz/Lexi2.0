import { useConversationsMenu } from '@contexts/ConversationsMenuContext';
import AddIcon from '@mui/icons-material/Add';
import { Box, Button, List, ListItemButton, Typography } from '@mui/material';

// Conversation History: "New chat" and the participant's past conversations, newest first.
// Shown in the chat page's side column on a computer and in a drawer on a phone.

interface ConversationsMenuProps {
    currentConversationId?: string;
    // Shown under the list (e.g. the font-size switch on a computer).
    footer?: React.ReactNode;
}

const ConversationsMenu: React.FC<ConversationsMenuProps> = ({ currentConversationId, footer }) => {
    const { conversations, startNewConversation, openConversation } = useConversationsMenu();

    return (
        <Box
            sx={{
                display: 'flex',
                flexDirection: 'column',
                height: '100%',
                minHeight: 0,
            }}
        >
            <Box sx={{ padding: '12px' }}>
                <Button
                    fullWidth
                    variant="outlined"
                    startIcon={<AddIcon />}
                    onClick={startNewConversation}
                    sx={{
                        justifyContent: 'flex-start',
                        borderRadius: '12px',
                        textTransform: 'none',
                        fontSize: '1rem',
                    }}
                >
                    New chat
                </Button>
            </Box>
            {conversations.length > 0 && (
                <Typography
                    sx={{
                        px: '20px',
                        pt: '4px',
                        pb: '4px',
                        fontSize: '0.8rem',
                        color: 'text.secondary',
                    }}
                >
                    Recent
                </Typography>
            )}
            <List sx={{ flex: 1, overflowY: 'auto', px: '8px', py: 0 }}>
                {conversations.map((conversation) => (
                    <ListItemButton
                        key={conversation._id}
                        selected={conversation._id === currentConversationId}
                        onClick={() => openConversation(conversation._id)}
                        sx={{ borderRadius: '10px', mb: '2px', py: '8px' }}
                    >
                        <Typography
                            dir="auto"
                            sx={{
                                width: '100%',
                                fontSize: '0.95rem',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                            }}
                        >
                            {conversation.title}
                        </Typography>
                    </ListItemButton>
                ))}
            </List>
            {footer && <Box sx={{ borderTop: '1px solid #ddd', padding: '12px 16px' }}>{footer}</Box>}
        </Box>
    );
};

export default ConversationsMenu;
