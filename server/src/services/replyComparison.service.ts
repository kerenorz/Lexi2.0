import { ConversationsModel } from '../models/ConversationsModel';
import { MetadataConversationsModel } from '../models/MetadataConversationsModel';
import { LLMProvider } from '../types/apiKeys.type';
import { stripCitationMarkers } from '../utils/citationMarkers';
import { AppError } from '../utils/errors';
import { DAY_MS, dayIn } from '../utils/participantDay';
import { experimentsService } from './experiments.service';
import { createChatCompletion } from './llmProviders.service';

// "Two Versions of a Reply" experiment feature. Now and then the participant sees a reply in two
// versions and says which they prefer, or neither (and may then write how they would have liked it).
// One-on-one only.
//
// The first reply is held back only until it is clear whether it can be compared (see
// HeldReply), so other replies are hardly delayed.

export const MAX_COMPARISONS_PER_DAY = 1;
// The chance, in percent, at each reply until the day's comparison is shown, so participants can't
// tell when it comes. The researcher can change it per experiment.
export const DEFAULT_TWO_VERSIONS_CHANCE = 33;
// About 3 to 5 lines. Both versions must fit.
export const MIN_COMPARED_WORDS = 40;
export const MAX_COMPARED_WORDS = 80;
// The second version and the check together. Past this the first reply is shown alone.
const SECOND_VERSION_TIMEOUT_MS = 25 * 1000;
const MAX_REWRITE_CHARS = 4000;
// What the check for emotional or medical conversations reads.
const CHECKED_MESSAGES = 10;
const CHECKED_CHARS = 1000;

const LINK = /https?:\/\/|\]\(/i;

// Left to itself, or only told to differ, the model swaps a few words. So it first lists ways in
// which this reply could be written differently, and one of them, drawn by the server, is used. The
// list is the model's: naming the ways ourselves would decide in advance what matters to
// participants. The draw keeps it from always picking its favourite. Novelty forms are ruled out:
// a rhymed answer to an everyday question is easy to reject and says nothing about preferences.
export const WAYS_LISTED = 10;

const secondVersionInstruction = (first: string, drawn: number): string =>
    [
        'You have already written a reply to the last message. It is between the lines below.',
        `---\n${first}\n---`,
        `Step 1. List ${WAYS_LISTED} ways in which this same reply could be written differently. Each must be a ` +
            'different kind of difference, one that a reader would notice at once. Swapping words or rephrasing ' +
            'sentences one by one does not count. Each must also be a way in which someone could really want a chat ' +
            'assistant to answer this message in everyday use. No novelty forms, such as poems, stories, role play ' +
            'or jokes, unless the message itself asked for one; then every way must keep the form it asked for.',
        `Step 2. Write the reply again using way number ${drawn}, and make the difference clear. Keep the same ` +
            `information and the same language. Use ${MIN_COMPARED_WORDS} to ${MAX_COMPARED_WORDS} words and no ` +
            'links, and do not mention that there is another version. It is read in a chat and nothing in it can ' +
            'be clicked or filled in, so no checkboxes.',
        'Answer in exactly this form:',
        '<ways>the numbered list</ways>\n<way>the way you used, in one short sentence in English</way>\n' +
            '<reply>the new reply only</reply>',
    ].join('\n\n');

// Room for the list as well, where the agent's own limit is low.
const SECOND_VERSION_MAX_TOKENS = 1500;

// The same conversation, with the instruction last, before the empty assistant turn that ends it.
// No web tools: the information is already in the first version.
export const secondVersionRequest = (chatRequest: any, first: string, drawn: number): any => {
    const { webSearch: _search, webPageReading: _reading, ...request } = chatRequest;
    const messages = [...request.messages];
    const last = messages[messages.length - 1];
    const at = last?.role === 'assistant' && !last.content ? messages.length - 1 : messages.length;
    messages.splice(at, 0, { role: 'system', content: secondVersionInstruction(first, drawn) });
    return {
        ...request,
        messages,
        ...(request.max_tokens && { max_tokens: Math.max(request.max_tokens, SECOND_VERSION_MAX_TOKENS) }),
    };
};

// The new reply and how it differs, or null when the answer isn't in the form asked for.
export const parseSecondVersion = (answer: string): { reply: string; difference: string } | null => {
    // Greedy up to the last closing tag; the list may mention the tags.
    const after = answer.slice(answer.lastIndexOf('</ways>') + 1);
    const reply = after.match(/<reply>([\s\S]*)<\/reply>/i)?.[1].trim();
    if (!reply) return null;
    return { reply, difference: after.match(/<way>([\s\S]*?)<\/way>/i)?.[1].trim().slice(0, 500) ?? '' };
};

const SENSITIVE_CHECK = [
    'You screen conversations between a person and an assistant. Answer with one word, YES or NO.',
    'Answer YES if any part of the conversation is emotional or medical: feelings, distress, stress, loneliness, ' +
        'grief, conflict with people close to them, mental health, a diagnosis, symptoms, pain, medicine, treatment, ' +
        'eating problems, self-harm, abuse, or anyone in danger.',
    'Otherwise answer NO. If you are not sure, answer YES.',
].join('\n');

// Why a reply came alone, for the server log. Never any text of the conversation.
const alone = (reason: string): null => {
    console.log(`[two versions] one reply shown: ${reason}`);
    return null;
};

const countWords = (text: string): number => (text.trim() ? text.trim().split(/\s+/).length : 0);

export const chanceOf = (setting: unknown): number => {
    const chance = Number(setting);
    return Number.isFinite(chance) && chance > 0 ? Math.min(100, chance) : DEFAULT_TWO_VERSIONS_CHANCE;
};

// A reply that can be compared: the right length, and no links (with those, versions may differ in
// information rather than in how they are written).
export const isComparable = (text: string): boolean => {
    const words = countWords(text);
    return words >= MIN_COMPARED_WORDS && words <= MAX_COMPARED_WORDS && !LINK.test(text);
};

const unfitReason = (text: string): string =>
    LINK.test(text) ? 'has a link' : `has ${countWords(text)} words, not ${MIN_COMPARED_WORDS}-${MAX_COMPARED_WORDS}`;

// Holds a streamed reply back while it may still turn out comparable, then lets it through.
export class HeldReply {
    private held = '';
    private open = false;

    constructor(private readonly forward: (chunk: string) => Promise<void>) {}

    push = async (chunk: string): Promise<void> => {
        if (this.open) return this.forward(chunk);
        this.held += chunk;
        // The last word may still be growing, but one over the limit is over either way.
        if (countWords(this.held) > MAX_COMPARED_WORDS || LINK.test(this.held)) {
            alone(LINK.test(this.held) ? 'first version has a link' : `first version is over ${MAX_COMPARED_WORDS} words`);
            await this.release();
        }
        return undefined;
    };

    get isHeld(): boolean {
        return !this.open;
    }

    release = async (): Promise<void> => {
        if (this.open) return;
        this.open = true;
        if (this.held) await this.forward(this.held);
    };
}

export interface Comparison {
    // In the order shown.
    versions: string[];
    // Position of the reply that was written first (the order shown is random).
    firstWritten: number;
    // How the other one differs from it, in the model's words. Never shown to the participant.
    difference: string;
}

class ReplyComparisonService {
    // Whether the reply to this message may be compared, before it is written. Never throws.
    mayCompare = async (
        params: {
            meta: any;
            conversation: { role: string }[];
            message: { images?: string[]; image?: string };
            callerUserId: string;
            timeZone?: string;
        },
        now: Date = new Date(),
    ): Promise<boolean> => {
        try {
            const { meta, conversation, message, callerUserId, timeZone } = params;
            const no = (reason: string): boolean => {
                alone(reason);
                return false;
            };
            // Not in a survey block: its quotas and time are the study's.
            if (meta.mode === 'Group' || Array.isArray(meta.segments)) return false;
            if (String(meta.userId) !== String(callerUserId)) return false;
            const features = await experimentsService.getExperimentFeatures(String(meta.experimentId));
            if (!features?.twoVersions) return false;
            // From here the option is on, so every refusal is logged.
            // Not the conversation's first message, nor one with a picture.
            if (!conversation.some((m) => m.role === 'user')) return no('first message of the conversation');
            if (message.image || message.images?.length) return no('the message has a picture');
            // Drawn before the reply is written, so replies not drawn are not held back.
            const chance = chanceOf(features.twoVersionsChance);
            if (Math.random() * 100 >= chance) return no(`not drawn (chance ${chance}%)`);
            if ((await this.shownToday(meta, now, timeZone)) >= MAX_COMPARISONS_PER_DAY) return no('already shown today');
            return true;
        } catch (error: any) {
            console.warn(`[two versions] skipped: ${error?.message ?? error}`);
            return false;
        }
    };

    // A second version of the reply, with both in the order to show; null to show the first alone.
    // Never throws.
    compare = async (params: {
        reply: string;
        chatRequest: any;
        conversation: { role: string; content?: any }[];
        userText: string;
        apiKey: string;
        provider: LLMProvider;
    }): Promise<Comparison | null> => {
        const { reply, chatRequest, conversation, userText, apiKey, provider } = params;
        if (!isComparable(reply)) return alone(`first version ${unfitReason(reply)}`);
        const startedAt = Date.now();
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
            const timeout = new Promise<null>((resolve) => {
                timer = setTimeout(() => resolve(null), SECOND_VERSION_TIMEOUT_MS);
            });
            const drawn = 1 + Math.floor(Math.random() * WAYS_LISTED);
            const both = Promise.all([
                createChatCompletion(apiKey, provider, secondVersionRequest(chatRequest, reply, drawn), false),
                this.isSensitive([...conversation, { role: 'user', content: userText }], chatRequest.model, apiKey, provider),
            ]);
            // Losing to the timeout must not leave a rejection unhandled.
            both.catch(() => undefined);
            const result = await Promise.race([both, timeout]);
            if (!result) return alone(`no second version within ${SECOND_VERSION_TIMEOUT_MS / 1000}s`);
            const [answer, sensitive] = result;
            if (sensitive) return alone('the conversation was judged emotional or medical');
            const parsed = parseSecondVersion(answer);
            if (!parsed) return alone('second version came in the wrong form');
            const { reply: second, difference } = parsed;
            if (!isComparable(second)) return alone(`second version ${unfitReason(second)}`);
            const written = [reply, second].map((text) => stripCitationMarkers(text));
            if (written[0].trim() === written[1].trim()) return alone('both versions are identical');
            console.log(`[two versions] both shown, after ${Date.now() - startedAt}ms`);
            const firstWritten = Math.random() < 0.5 ? 0 : 1;
            return { versions: firstWritten === 0 ? written : [written[1], written[0]], firstWritten, difference };
        } catch (error: any) {
            console.warn(`[two versions] first reply shown alone: ${error?.message ?? error}`);
            return null;
        } finally {
            clearTimeout(timer);
        }
    };

    // Saved on the reply, whose content is the version on top until the participant chooses.
    record = async (messageId: unknown, comparison: Comparison): Promise<void> => {
        await ConversationsModel.updateOne(
            { _id: messageId },
            { $set: { comparison: { ...comparison, shownAt: new Date() } } },
        );
    };

    // The participant's choice: a position, or neither. The chosen version becomes the reply. Call
    // inside the conversation lock. Refused once answered or once the conversation has gone on, as
    // the model has then read the other text. Returns the reply's text.
    choose = async (messageId: string, conversationId: string, choice: unknown): Promise<string> => {
        if (choice !== 0 && choice !== 1 && choice !== 'neither') {
            throw new AppError('Invalid choice.', 400, 'INVALID_MESSAGE_FORMAT');
        }
        const reply: any = await ConversationsModel.findOne(
            { _id: messageId, conversationId },
            { content: 1, comparison: 1, messageNumber: 1 },
        ).lean();
        const movedOn =
            reply &&
            (await ConversationsModel.exists({ conversationId, messageNumber: { $gt: reply.messageNumber } }));
        if (!reply?.comparison || reply.comparison.choice !== undefined || movedOn) {
            throw new AppError('This comparison is closed.', 409, 'COMPARISON_CLOSED');
        }
        const content = choice === 'neither' ? reply.content : reply.comparison.versions[choice];
        await ConversationsModel.updateOne(
            { _id: messageId, conversationId },
            { $set: { content, 'comparison.choice': String(choice), 'comparison.chosenAt': new Date() } },
        );
        return content;
    };

    // After "neither": how the participant would have liked it. Once.
    rewrite = async (messageId: string, conversationId: string, raw: unknown): Promise<void> => {
        const text = typeof raw === 'string' ? raw.trim().slice(0, MAX_REWRITE_CHARS).trim() : '';
        if (!text) throw new AppError('Invalid text.', 400, 'INVALID_MESSAGE_FORMAT');
        const res = await ConversationsModel.updateOne(
            {
                _id: messageId,
                conversationId,
                'comparison.choice': 'neither',
                'comparison.rewrite': { $exists: false },
            },
            { $set: { 'comparison.rewrite': text, 'comparison.rewrittenAt': new Date() } },
        );
        if (!res.matchedCount) throw new AppError('This comparison is closed.', 409, 'COMPARISON_CLOSED');
    };

    // Anything but a clear NO counts as sensitive.
    private isSensitive = async (
        conversation: { role: string; content?: any }[],
        model: string,
        apiKey: string,
        provider: LLMProvider,
    ): Promise<boolean> => {
        const transcript = conversation
            .slice(-CHECKED_MESSAGES)
            .map((m) => `${m.role === 'user' ? 'Person' : 'Assistant'}: ${String(m.content ?? '').slice(0, CHECKED_CHARS)}`)
            .join('\n\n');
        const answer = await createChatCompletion(
            apiKey,
            provider,
            {
                model,
                messages: [
                    { role: 'system', content: SENSITIVE_CHECK },
                    { role: 'user', content: `The conversation:\n\n${transcript}` },
                ],
            },
            false,
        );
        return !/^\W*no\b/i.test(answer);
    };

    // Across all the participant's conversations in the experiment, by their own day.
    private shownToday = async (meta: any, now: Date, timeZone?: string): Promise<number> => {
        const own = await MetadataConversationsModel.find(
            { userId: String(meta.userId), experimentId: String(meta.experimentId) },
            { _id: 1 },
        ).lean();
        // Two days back covers "today" in any zone; the exact day is compared below.
        const recent: any[] = await ConversationsModel.find(
            {
                conversationId: { $in: own.map((c: any) => String(c._id)) },
                'comparison.shownAt': { $gte: new Date(now.getTime() - 2 * DAY_MS) },
            },
            { 'comparison.shownAt': 1 },
        ).lean();
        const today = dayIn(now, timeZone);
        return recent.filter((m) => dayIn(new Date(m.comparison.shownAt), timeZone) === today).length;
    };
}

export const replyComparisonService = new ReplyComparisonService();
