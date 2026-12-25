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
//
// "Auto Memory", a separate option, adds a second list kept by the same request: facts the
// participant told about themselves (who they are, what is going on in their life, interests,
// people they mention), as familiar chat apps remember them. Only what they said themselves, never
// guesses about them; sensitive details only when they ask. Also silent. With Auto Memory off,
// User Memory works exactly as before.

const MAX_ITEMS = 30;
const MAX_FACTS = 30;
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

// Auto Memory: the rules for the facts list.
const FACT_RULES = [
    "Add a fact only when the user's newest message states something lasting about themselves that would help in later",
    'conversations: who they are (role, studies, work, family role), what is going on in their life now (projects, goals,',
    'events coming up), their interests, people they mention (with how they relate to the user), practical details (where',
    'they live, what they eat). Record only what the user said themselves, about themselves. Never record guesses or',
    'interpretations: their mood, their personality, or how they seem to like being answered.',
    'Do not record one-off details that matter only for the current question.',
    'Do not record sensitive details (health, diagnoses including autism or ADHD, mental state, medication, religion,',
    'political views, sexuality) unless the user explicitly asks you to remember them.',
    'When a fact changes or stops being true, remove the old item and add the new one if needed. When the user asks you to',
    'forget something, remove it. Do not add anything already on the list.',
    'Write each new fact as one short sentence about the user (under 20 words), in the language the user wrote in.',
];

// Auto Memory: one request keeps both lists, or the facts list alone without User Memory.
export const extractionInstructionsFor = (withInstructions: boolean): string =>
    [
        withInstructions
            ? 'You keep two short lists about a user of a chat assistant: standing instructions they gave about how the assistant should respond to them, and facts about them to remember in future conversations.'
            : 'You keep a short list of facts about a user of a chat assistant, to remember in future conversations.',
        "You are shown the current list(s), the assistant's previous reply (for context) and the user's newest message.",
        ...(withInstructions
            ? [
                  '',
                  'INSTRUCTIONS LIST',
                  "Add an item only when the user's newest message gives a lasting instruction for how the assistant should respond from now on",
                  '(style, length, tone, wording to use or avoid, language, formatting, how to address them). Do not add requests that only',
                  'concern the current question. Facts about the user belong on the facts list, not here. Do not add anything already on the list.',
                  'Remove an item when the user cancels it or changes their mind; for a change, remove the old item and add the new one.',
                  'Write each new item as one short instruction to the assistant (under 20 words), in the language the user wrote in, keeping',
                  'any exact words the user quoted.',
              ]
            : []),
        '',
        'FACTS LIST',
        ...FACT_RULES,
        '',
        withInstructions
            ? 'Reply with JSON only, in this form: {"instructions": {"add": ["..."], "remove": [item numbers]}, "facts": {"add": ["..."], "remove": [item numbers]}}'
            : 'Reply with JSON only, in this form: {"facts": {"add": ["..."], "remove": [item numbers]}}',
        withInstructions
            ? 'Most messages change nothing: {"instructions": {"add": [], "remove": []}, "facts": {"add": [], "remove": []}}'
            : 'Most messages change nothing: {"facts": {"add": [], "remove": []}}',
    ].join('\n');

// Auto Memory: how the model is given the facts.
export const factsInstructionFor = (facts: { text: string }[]): string =>
    [
        'What you know about this user from earlier messages (things they told you). Use it naturally when it is relevant;',
        "don't bring it up when it isn't, and don't say that you remember it unless they ask. If they ask what you remember",
        'about them, tell them. If they ask you to forget something, say that you will.',
        ...facts.map((fact) => `- ${fact.text}`),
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

// The JSON object in a model reply, or null.
const jsonOf = (raw: string): any => {
    const match = /\{[\s\S]*\}/.exec(raw || '');
    if (!match) return null;
    try {
        return JSON.parse(match[0]);
    } catch {
        return null;
    }
};

// The model's reply as a change to a list of `count` items; anything malformed changes nothing.
export const parseMemoryChange = (raw: string, count: number): MemoryChange => changeFrom(jsonOf(raw), count);

// Auto Memory: the reply as changes to both lists. A missing or malformed part changes nothing.
export const parseMemoryChanges = (
    raw: string,
    instructionCount: number,
    factCount: number,
): { instructions: MemoryChange; facts: MemoryChange } => {
    const parsed = jsonOf(raw);
    return {
        instructions: changeFrom(parsed?.instructions, instructionCount),
        facts: changeFrom(parsed?.facts, factCount),
    };
};

const changeFrom = (parsed: any, count: number): MemoryChange => {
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

    // Which lists this experiment keeps: User Memory's instructions, Auto Memory's facts.
    enabledLists = async (experimentId: string): Promise<{ instructions: boolean; facts: boolean }> => {
        const features = await experimentsService.getExperimentFeatures(experimentId);
        return { instructions: !!features?.userMemory, facts: !!features?.autoMemory };
    };

    getItems = async (userId: string, experimentId: string): Promise<IUserMemoryItem[]> => {
        const doc: any = await UserMemoryModel.findOne({ userId, experimentId }, { items: 1 }).lean();
        return doc?.items ?? [];
    };

    // Everything saved for one participant, removed items included. For the researcher's export only.
    getForExport = async (userId: string, experimentId: string): Promise<any> =>
        UserMemoryModel.findOne({ userId, experimentId }).lean();

    private getMemory = async (
        userId: string,
        experimentId: string,
    ): Promise<{ items: IUserMemoryItem[]; facts: IUserMemoryItem[] }> => {
        const doc: any = await UserMemoryModel.findOne({ userId, experimentId }, { items: 1, facts: 1 }).lean();
        return { items: doc?.items ?? [], facts: doc?.facts ?? [] };
    };

    // Adds the participant's saved instructions to a one-on-one chat request, after the agent's own
    // system prompt. Unchanged when the feature is off or nothing is saved; never throws.
    applyTo = async (chatRequest: any, meta: any): Promise<any> => {
        try {
            if (!isOneOnOne(meta) || !Array.isArray(chatRequest?.messages)) return chatRequest;
            const lists = await this.enabledLists(String(meta.experimentId));
            if (!lists.instructions && !lists.facts) return chatRequest;
            const { items, facts } = await this.getMemory(String(meta.userId), String(meta.experimentId));
            // Auto Memory's facts first, then User Memory's instructions, as before.
            const added = [
                ...(lists.facts && facts.length ? [{ role: 'system', content: factsInstructionFor(facts) }] : []),
                ...(lists.instructions && items.length
                    ? [{ role: 'system', content: memoryInstructionFor(items) }]
                    : []),
            ];
            if (!added.length) return chatRequest;
            const messages = [...chatRequest.messages];
            let at = 0;
            while (at < messages.length && messages[at]?.role === 'system') at += 1;
            messages.splice(at, 0, ...added);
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
        if (!meta.agent?.model) return;
        const lists = await this.enabledLists(experimentId);
        if (!lists.instructions && !lists.facts) return;

        const { items, facts } = await this.getMemory(userId, experimentId);
        const numbered = (list: IUserMemoryItem[]) =>
            list.length ? list.map((item, i) => `${i + 1}. ${item.text}`).join('\n') : '(empty)';
        const previousReply = typeof params.previousReply === 'string' ? params.previousReply : '';
        const prompt = [
            ...(lists.facts
                ? [
                      ...(lists.instructions ? [`Current instructions list:\n${numbered(items)}`] : []),
                      `Current facts list:\n${numbered(facts)}`,
                  ]
                : [`Current list:\n${numbered(items)}`]),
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
                    {
                        role: 'system',
                        content: lists.facts
                            ? extractionInstructionsFor(lists.instructions)
                            : MEMORY_EXTRACTION_INSTRUCTIONS,
                    },
                    { role: 'user', content: prompt },
                ],
            },
            false,
        );

        const conversationId = String(meta._id);
        const now = new Date();
        if (!lists.facts) {
            const change = parseMemoryChange(reply, items.length);
            if (!change.add.length && !change.remove.length) return;
            await this.save(
                userId,
                experimentId,
                [this.changed('items', items, change, MAX_ITEMS, conversationId, now)],
                now,
            );
            return;
        }
        const changes = parseMemoryChanges(reply, lists.instructions ? items.length : 0, facts.length);
        const updates = [
            ...(lists.instructions
                ? [this.changed('items', items, changes.instructions, MAX_ITEMS, conversationId, now)]
                : []),
            this.changed('facts', facts, changes.facts, MAX_FACTS, conversationId, now),
        ].filter((update) => update.touched);
        if (updates.length) await this.save(userId, experimentId, updates, now);
    };

    // One list after a change. Dropped items keep their record in removedItems or removedFacts.
    private changed = (
        field: 'items' | 'facts',
        items: IUserMemoryItem[],
        change: MemoryChange,
        cap: number,
        conversationId: string,
        now: Date,
    ): { field: 'items' | 'facts'; next: IUserMemoryItem[]; removed: any[]; touched: boolean } => {
        const touched = change.add.length > 0 || change.remove.length > 0;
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
        // Over the cap: the oldest items make way.
        if (next.length > cap) {
            const overflow = next.slice(0, next.length - cap);
            removed.push(
                ...overflow.map((item: any) => ({
                    ...item,
                    removedAt: now,
                    removedInConversationId: conversationId,
                })),
            );
            next = next.slice(next.length - cap);
        }
        return { field, next, removed, touched };
    };

    private save = async (
        userId: string,
        experimentId: string,
        updates: { field: 'items' | 'facts'; next: IUserMemoryItem[]; removed: any[] }[],
        now: Date,
    ): Promise<void> => {
        const set: any = { updatedAt: now };
        const push: any = {};
        for (const { field, next, removed } of updates) {
            set[field] = next;
            if (removed.length) push[field === 'items' ? 'removedItems' : 'removedFacts'] = { $each: removed };
        }
        await UserMemoryModel.updateOne(
            { userId, experimentId },
            { $set: set, ...(Object.keys(push).length ? { $push: push } : {}) },
            { upsert: true },
        );
    };
}

export const userMemoryService = new UserMemoryService();
