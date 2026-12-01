import { IUserMemoryItem, UserMemoryModel } from '../models/UserMemoryModel';
import { apiKeysService } from './apiKeys.service';
import { experimentsService } from './experiments.service';
import { createChatCompletion, getProviderFromModel } from './llmProviders.service';

// "User Memory" experiment feature. When a participant tells the assistant how to respond from now
// on ("don't open with 'great question'", "keep it short", "remember that I prefer...") the
// instruction is saved for them and given to the model in every later reply, in every one of their
// conversations in the experiment. Silent, as in familiar chat apps: nothing is shown in the chat.
// A participant changes or cancels an instruction by saying so, and the list follows.
//
// Only standing instructions and things the participant explicitly asks to be remembered are kept;
// personal details are never collected on the model's own initiative.
//
// After each participant message, a small separate request (the conversation's own model and key)
// decides whether the list changes. It runs alongside the reply and never delays or fails it.

const MAX_ITEMS = 30;
const MAX_ITEM_CHARS = 200;
const USER_TEXT_CHARS = 2000;
const PREVIOUS_REPLY_CHARS = 600;

export const MEMORY_EXTRACTION_INSTRUCTIONS = [
    'You keep a short list of standing instructions that a user has given a chat assistant about how it should respond to them.',
    "You are shown the current list, the assistant's previous reply (for context) and the user's newest message.",
    '',
    "Add an item only when the user's newest message gives a lasting instruction for how the assistant should respond from now on",
    '(style, length, tone, wording to use or avoid, language, formatting, how to address them), or explicitly asks the assistant',
    'to remember something. Do not add requests that only concern the current question. Do not record personal details the user',
    'did not ask to be remembered. Do not add anything already on the list.',
    'Remove an item when the user cancels it or changes their mind; for a change, remove the old item and add the new one.',
    'Write each new item as one short instruction to the assistant (under 20 words), in the language the user wrote in, keeping',
    'any exact words the user quoted.',
    '',
    'Reply with JSON only, in this form: {"add": ["..."], "remove": [item numbers]}',
    'Most messages change nothing: {"add": [], "remove": []}',
].join('\n');

export const memoryInstructionFor = (items: { text: string }[]): string =>
    [
        'Standing instructions from this user (they asked for these in earlier messages). Follow them in every reply,',
        'unless the user asks otherwise now. Do not mention that you remember them unless asked.',
        ...items.map((item) => `- ${item.text}`),
    ].join('\n');

export interface MemoryChange {
    add: string[];
    remove: number[];
}

// The model's reply as a change to a list of `count` items; anything malformed changes nothing.
export const parseMemoryChange = (raw: string, count: number): MemoryChange => {
    const none = { add: [], remove: [] };
    const match = /\{[\s\S]*\}/.exec(raw || '');
    if (!match) return none;
    let parsed: any;
    try {
        parsed = JSON.parse(match[0]);
    } catch {
        return none;
    }
    const add = (Array.isArray(parsed?.add) ? parsed.add : [])
        .filter((text: unknown) => typeof text === 'string')
        .map((text: string) => text.replace(/\s+/g, ' ').trim().slice(0, MAX_ITEM_CHARS))
        .filter(Boolean);
    const remove = (Array.isArray(parsed?.remove) ? parsed.remove : [])
        .map((n: unknown) => Number(n))
        .filter((n: number) => Number.isInteger(n) && n >= 1 && n <= count);
    return { add, remove: Array.from(new Set<number>(remove)) };
};

const isOneOnOne = (meta: any): boolean => meta?.mode !== 'Group' && !Array.isArray(meta?.segments);

// One update at a time per participant and experiment, so two quick messages can't overwrite each other.
const queues = new Map<string, Promise<void>>();

class UserMemoryService {
    isEnabled = async (experimentId: string): Promise<boolean> => {
        const features = await experimentsService.getExperimentFeatures(experimentId);
        return !!features?.userMemory;
    };

    getItems = async (userId: string, experimentId: string): Promise<IUserMemoryItem[]> => {
        const doc: any = await UserMemoryModel.findOne({ userId, experimentId }, { items: 1 }).lean();
        return doc?.items ?? [];
    };

    // Adds the participant's saved instructions to a one-on-one chat request, after the agent's own
    // system prompt. Unchanged when the feature is off or nothing is saved; never throws.
    applyTo = async (chatRequest: any, meta: any): Promise<any> => {
        try {
            if (!isOneOnOne(meta) || !(await this.isEnabled(meta.experimentId))) return chatRequest;
            const items = await this.getItems(String(meta.userId), String(meta.experimentId));
            if (!items.length || !Array.isArray(chatRequest?.messages)) return chatRequest;
            const messages = [...chatRequest.messages];
            let at = 0;
            while (at < messages.length && messages[at]?.role === 'system') at += 1;
            messages.splice(at, 0, { role: 'system', content: memoryInstructionFor(items) });
            return { ...chatRequest, messages };
        } catch (error: any) {
            console.warn(`[memory] could not add saved instructions: ${error?.message ?? error}`);
            return chatRequest;
        }
    };

    // Called for each participant message in a one-on-one conversation. Runs in the background.
    considerTurn = (params: {
        meta: any;
        callerRole: string;
        callerUserId: string;
        userText: unknown;
        previousReply?: unknown;
    }): void => {
        const { meta } = params;
        if (!meta || !isOneOnOne(meta) || typeof params.userText !== 'string' || !params.userText.trim()) return;
        const key = `${meta.userId}:${meta.experimentId}`;
        const previous = queues.get(key) ?? Promise.resolve();
        const next = previous
            .then(() => this.updateFromTurn(params))
            .catch((error: any) => console.warn(`[memory] update skipped: ${error?.message ?? error}`))
            .finally(() => {
                if (queues.get(key) === next) queues.delete(key);
            });
        queues.set(key, next);
    };

    private updateFromTurn = async (params: {
        meta: any;
        callerRole: string;
        callerUserId: string;
        userText: unknown;
        previousReply?: unknown;
    }): Promise<void> => {
        const { meta, callerRole, callerUserId } = params;
        const userId = String(meta.userId);
        const experimentId = String(meta.experimentId);
        if (!meta.agent?.model || !(await this.isEnabled(experimentId))) return;

        const items = await this.getItems(userId, experimentId);
        const list = items.length ? items.map((item, i) => `${i + 1}. ${item.text}`).join('\n') : '(empty)';
        const previousReply = typeof params.previousReply === 'string' ? params.previousReply : '';
        const prompt = [
            `Current list:\n${list}`,
            `Assistant's previous reply:\n${previousReply.slice(0, PREVIOUS_REPLY_CHARS) || '(none)'}`,
            `User's newest message:\n${String(params.userText).slice(0, USER_TEXT_CHARS)}`,
        ].join('\n\n');

        const provider = getProviderFromModel(meta.agent.model);
        const ownerId = apiKeysService.resolveKeyOwnerId(callerRole, callerUserId, meta.ownerId);
        const experiment: any = await experimentsService.getExperiment(experimentId);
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
                    { role: 'system', content: MEMORY_EXTRACTION_INSTRUCTIONS },
                    { role: 'user', content: prompt },
                ],
            },
            false,
        );

        const change = parseMemoryChange(reply, items.length);
        if (!change.add.length && !change.remove.length) return;
        await this.applyChange(userId, experimentId, items, change, String(meta._id));
    };

    private applyChange = async (
        userId: string,
        experimentId: string,
        items: IUserMemoryItem[],
        change: MemoryChange,
        conversationId: string,
    ): Promise<void> => {
        const now = new Date();
        const removeIndexes = new Set(change.remove.map((n) => n - 1));
        const kept = items.filter((_, i) => !removeIndexes.has(i));
        const removed = items
            .filter((_, i) => removeIndexes.has(i))
            .map((item: any) => ({ ...item, removedAt: now, removedInConversationId: conversationId }));
        const known = new Set(kept.map((item) => item.text.toLowerCase()));
        const added = change.add
            .filter((text) => !known.has(text.toLowerCase()))
            .map((text) => ({ text, createdAt: now, conversationId }));
        let next = [...kept, ...added];
        // Over the cap: the oldest instructions make way.
        if (next.length > MAX_ITEMS) {
            const overflow = next.slice(0, next.length - MAX_ITEMS);
            removed.push(
                ...overflow.map((item: any) => ({
                    ...item,
                    removedAt: now,
                    removedInConversationId: conversationId,
                })),
            );
            next = next.slice(next.length - MAX_ITEMS);
        }
        await UserMemoryModel.updateOne(
            { userId, experimentId },
            {
                $set: { items: next, updatedAt: now },
                ...(removed.length ? { $push: { removedItems: { $each: removed } } } : {}),
            },
            { upsert: true },
        );
    };
}

export const userMemoryService = new UserMemoryService();
