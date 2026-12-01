import { createConversation, listOwnConversations } from '@DAL/server-requests/conversations';
import { extractError } from '@DAL/extractError';
import { Pages } from '@app/App';
import { SnackbarStatus, useSnackbar } from '@contexts/SnackbarProvider';
import useActiveUser from '@hooks/useActiveUser';
import { ConversationListItem } from '@models/AppModels';
import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

// Conversation History feature: state shared by the chat page (which knows whether the
// experiment has the feature on) and the top bar (which holds the menu button on a phone).
// Provided around both by ProtectedExperimentRoute. Without a provider everything is off.

interface ConversationsMenuState {
    // The open experiment has Conversation History on.
    isEnabled: boolean;
    setIsEnabled: (enabled: boolean) => void;
    // The phone drawer.
    isDrawerOpen: boolean;
    setIsDrawerOpen: (open: boolean) => void;
    conversations: ConversationListItem[];
    refresh: () => Promise<void>;
    // The open conversation has no participant message yet, so "New chat" has nothing to replace.
    setCurrentIsEmpty: (empty: boolean) => void;
    startNewConversation: () => Promise<void>;
    openConversation: (conversationId: string) => void;
}

const noop = () => undefined;
const ConversationsMenuContext = createContext<ConversationsMenuState>({
    isEnabled: false,
    setIsEnabled: noop,
    isDrawerOpen: false,
    setIsDrawerOpen: noop,
    conversations: [],
    refresh: async () => undefined,
    setCurrentIsEmpty: noop,
    startNewConversation: async () => undefined,
    openConversation: noop,
});

export const useConversationsMenu = () => useContext(ConversationsMenuContext);

export const ConversationsMenuProvider: React.FC<{
    experimentId: string;
    children: React.ReactNode;
}> = ({ experimentId, children }) => {
    const navigate = useNavigate();
    const { openSnackbar } = useSnackbar();
    const { activeUser } = useActiveUser();
    const [isEnabled, setIsEnabled] = useState(false);
    const [isDrawerOpen, setIsDrawerOpen] = useState(false);
    const [conversations, setConversations] = useState<ConversationListItem[]>([]);
    const currentIsEmptyRef = useRef(false);
    const isCreatingRef = useRef(false);

    const refresh = useCallback(async () => {
        try {
            setConversations(await listOwnConversations(experimentId));
        } catch {
            // The menu keeps what it had; the next refresh retries.
        }
    }, [experimentId]);

    const setCurrentIsEmpty = useCallback((empty: boolean) => {
        currentIsEmptyRef.current = empty;
    }, []);

    const conversationPath = useCallback(
        (conversationId: string) =>
            Pages.EXPERIMENT_CONVERSATION.replace(':experimentId', experimentId).replace(
                ':conversationId',
                conversationId,
            ),
        [experimentId],
    );

    const openConversation = useCallback(
        (conversationId: string) => {
            setIsDrawerOpen(false);
            navigate(conversationPath(conversationId));
        },
        [navigate, conversationPath],
    );

    const startNewConversation = useCallback(async () => {
        setIsDrawerOpen(false);
        // Already in an untouched conversation: that one is the new chat, so don't stack empty ones.
        if (currentIsEmptyRef.current || isCreatingRef.current || !activeUser) return;
        isCreatingRef.current = true;
        try {
            const id = await createConversation(activeUser._id, activeUser.numberOfConversations, experimentId);
            navigate(conversationPath(id));
        } catch (err) {
            const fallback =
                err?.response?.status === 403
                    ? 'Conversations Limit Exceeded'
                    : 'Failed to start a new conversation';
            const { message } = extractError(err, fallback);
            openSnackbar(message, SnackbarStatus.ERROR);
        } finally {
            isCreatingRef.current = false;
        }
    }, [activeUser, experimentId, navigate, conversationPath, openSnackbar]);

    const value = useMemo(
        () => ({
            isEnabled,
            setIsEnabled,
            isDrawerOpen,
            setIsDrawerOpen,
            conversations,
            refresh,
            setCurrentIsEmpty,
            startNewConversation,
            openConversation,
        }),
        [
            isEnabled,
            isDrawerOpen,
            conversations,
            refresh,
            setCurrentIsEmpty,
            startNewConversation,
            openConversation,
        ],
    );

    return <ConversationsMenuContext.Provider value={value}>{children}</ConversationsMenuContext.Provider>;
};
