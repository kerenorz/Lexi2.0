import { ConversationsModel } from '../models/ConversationsModel';
import { MetadataConversationsModel } from '../models/MetadataConversationsModel';
import { AgentsMode } from '../types/common.type';
import { apiKeysService } from './apiKeys.service';
import { experimentsService } from './experiments.service';
import { createChatCompletion, getProviderFromModel } from './llmProviders.service';

// "Conversation History" experiment feature: a participant's list of their own past
// conversations, each with a short topic title written by the conversation's own model,
// the way familiar chat apps label their chats.
//
// Titles are generated lazily, when the list is read, so the message flow is untouched:
// the first list read after a conversation's first exchange writes its title. A title is a
// label for the participant's menu only; it never enters the conversation sent to the model.

export interface ConversationListItem {
    _id: string;
    title: string;
    lastMessageDate?: Date;
}

const LIST_LIMIT = 100;
// Titles written per list read, so a participant with many untitled conversations (from before
// the feature was on) is not one slow request.
const TITLES_PER_READ = 3;
// How long a list read waits for new titles before answering with the opening words instead.
const TITLE_WAIT_MS = 5000;
// After a failed title, retry no sooner than this.
const TITLE_RETRY_AFTER_MS = 10 * 60 * 1000;
const TITLE_MAX_CHARS = 60;
const PREVIEW_MAX_CHARS = 60;
// The model reads only the start of a conversation to name it.
const TITLE_SOURCE_MESSAGES = 4;
const TITLE_SOURCE_CHARS_PER_MESSAGE = 1000;

export const TITLE_INSTRUCTIONS =
    "You name conversations for a chat app's list of past chats. Read the start of the conversation and " +
    'write a short title of 2 to 6 words that says what it is about. Write it in the language the user ' +
    'wrote in. Reply with the title only: no quotes, no emoji, no period at the end.';

// Titles in progress in this process, so overlapping list reads don't name a conversation twice.
const inFlight = new Set<string>();

const clip = (text: string, max: number): string => {
    const oneLine = text.replace(/\s+/g, ' ').trim();
    return oneLine.length > max ? `${oneLine.slice(0, max - 1).trimEnd()}…` : oneLine;
};

// The model's reply, reduced to a single clean label.
export const cleanTitle = (raw: string): string => {
    const firstLine = (raw || '').split('\n').find((line) => line.trim()) ?? '';
    const unquoted = firstLine
        .replace(/^[\s"'“”‘’«»#*_`-]+|[\s"'“”‘’«»*_`]+$/g, '')
        .replace(/^title\s*:\s*/i, '')
        .replace(/[.。]+$/, '');
    return clip(unquoted, TITLE_MAX_CHARS);
};

const textOf = (message: any): string => (typeof message?.content === 'string' ? message.content : '');

class ConversationHistoryService {
    isEnabled = async (experimentId: string): Promise<boolean> => {
        const features = await experimentsService.getExperimentFeatures(experimentId);
        return !!features?.conversationHistory;
    };

    // The caller's own one-on-one conversations in this experiment, newest first. Conversations
    // with no participant message yet (opened, then left) are left out.
    listOwnConversations = async (
        userId: string,
        callerRole: string,
        experimentId: string,
    ): Promise<ConversationListItem[]> => {
        if (!(await this.isEnabled(experimentId))) return [];

        const metas: any[] = await MetadataConversationsModel.find(
            {
                userId,
                experimentId,
                messagesNumber: { $gte: 1 },
                mode: { $ne: AgentsMode.GROUP },
                // Survey-embedded (segmented) conversations belong to their survey, not to a chat list.
                segments: { $exists: false },
            },
            {
                title: 1,
                titleFailedAt: 1,
                lastMessageDate: 1,
                ownerId: 1,
                experimentId: 1,
                'agent.model': 1,
            },
        )
            .sort({ lastMessageDate: -1 })
            .limit(LIST_LIMIT)
            .lean();

        const untitled = metas.filter(
            (m) =>
                !m.title &&
                !inFlight.has(String(m._id)) &&
                !(m.titleFailedAt && Date.now() - m.titleFailedAt < TITLE_RETRY_AFTER_MS),
        );
        const toName = untitled.slice(0, TITLES_PER_READ);
        const naming = Promise.all(toName.map((meta) => this.nameConversation(meta, callerRole, userId)));
        // Answer within TITLE_WAIT_MS either way; a title that is still being written is saved
        // when it arrives and shows on the next read.
        const named = await Promise.race([
            naming,
            new Promise<(string | null)[]>((resolve) => setTimeout(() => resolve([]), TITLE_WAIT_MS)),
        ]);
        const newTitles = new Map<string, string>();
        toName.forEach((meta, i) => {
            if (named[i]) newTitles.set(String(meta._id), named[i] as string);
        });

        return Promise.all(
            metas.map(async (meta) => {
                const id = String(meta._id);
                const title = meta.title || newTitles.get(id) || (await this.previewOf(id));
                return { _id: id, title, lastMessageDate: meta.lastMessageDate };
            }),
        );
    };

    // Until a conversation has its title: the opening words of its first participant message.
    private previewOf = async (conversationId: string): Promise<string> => {
        const first: any = await ConversationsModel.findOne(
            { conversationId, role: 'user' },
            { content: 1, image: 1 },
        )
            .sort({ messageNumber: 1 })
            .lean();
        const text = clip(textOf(first), PREVIEW_MAX_CHARS);
        return text || 'New conversation';
    };

    // Asks the conversation's own model (and key) for a title and saves it. Never throws.
    private nameConversation = async (
        meta: any,
        callerRole: string,
        callerUserId: string,
    ): Promise<string | null> => {
        const id = String(meta._id);
        inFlight.add(id);
        try {
            const messages: any[] = await ConversationsModel.find({ conversationId: id }, { role: 1, content: 1 })
                .sort({ messageNumber: 1 })
                .limit(TITLE_SOURCE_MESSAGES + 1)
                .lean();
            const transcript = messages
                .filter((m) => (m.role === 'user' || m.role === 'assistant') && textOf(m).trim())
                .slice(0, TITLE_SOURCE_MESSAGES)
                .map(
                    (m) =>
                        `${m.role === 'user' ? 'User' : 'Assistant'}: ${textOf(m).slice(0, TITLE_SOURCE_CHARS_PER_MESSAGE)}`,
                )
                .join('\n\n');
            if (!transcript || !meta.agent?.model) return null;

            const provider = getProviderFromModel(meta.agent.model);
            const ownerId = apiKeysService.resolveKeyOwnerId(callerRole, callerUserId, meta.ownerId);
            const experiment: any = await experimentsService.getExperiment(meta.experimentId);
            const apiKey = await apiKeysService.resolveDecryptedKey(
                ownerId,
                provider,
                experiment?.apiKeyOverrides?.[provider],
            );
            const reply = await createChatCompletion(
                apiKey,
                provider,
                {
                    model: meta.agent.model,
                    messages: [
                        { role: 'system', content: TITLE_INSTRUCTIONS },
                        { role: 'user', content: transcript },
                    ],
                },
                false,
            );
            const title = cleanTitle(reply);
            if (!title) throw new Error('empty title');
            await MetadataConversationsModel.updateOne(
                { _id: meta._id, title: { $exists: false } },
                { $set: { title }, $unset: { titleFailedAt: '' } },
            );
            return title;
        } catch (error: any) {
            console.warn(`[history] could not title conversation ${id}: ${error?.message ?? error}`);
            await MetadataConversationsModel.updateOne(
                { _id: meta._id },
                { $set: { titleFailedAt: Date.now() } },
            ).catch(() => undefined);
            return null;
        } finally {
            inFlight.delete(id);
        }
    };
}

export const conversationHistoryService = new ConversationHistoryService();
