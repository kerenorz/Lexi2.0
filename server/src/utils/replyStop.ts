import { AsyncLocalStorage } from 'async_hooks';

// Stop Button: a participant's request to stop the 1-1 reply to one of their messages.
// Keyed by conversation and the message's clientMessageId, so a stop that arrives before its
// round starts is still found. The provider stream aborts through the entry's signal.
//
// In-process only, like conversationLock: correct while a single instance serves the API.

interface StopEntry {
    requested: boolean;
    controller: AbortController;
    // Set only for a stop with no round yet, so an unclaimed entry doesn't stay forever.
    expiry?: ReturnType<typeof setTimeout>;
}

// A stop for a round that never starts is dropped after this.
const UNCLAIMED_STOP_MS = 2 * 60 * 1000;

// A stop is accepted only this long after the participant's message: far longer than any reply
// takes to be written and shown, far shorter than coming back to an old conversation.
export const STOP_WINDOW_MS = 15 * 60 * 1000;

const entries = new Map<string, StopEntry>();

const keyOf = (conversationId: string, clientMessageId: string): string =>
    `${String(conversationId)}:${clientMessageId}`;

const newEntry = (): StopEntry => ({ requested: false, controller: new AbortController() });

export interface StoppableReply {
    readonly requested: boolean;
    // Aborts when the participant stops the reply.
    readonly signal: AbortSignal;
    // Call once the reply is no longer being written.
    close: () => void;
}

// Registers the reply being written for this message. close() in a finally.
export const openStoppableReply = (conversationId: string, clientMessageId: string): StoppableReply => {
    const key = keyOf(conversationId, clientMessageId);
    // A stop may already be waiting for this round.
    const entry = entries.get(key) ?? newEntry();
    if (entry.expiry) clearTimeout(entry.expiry);
    entry.expiry = undefined;
    entries.set(key, entry);
    return {
        get requested() {
            return entry.requested;
        },
        signal: entry.controller.signal,
        close: () => {
            if (entries.get(key) === entry) entries.delete(key);
        },
    };
};

export const requestReplyStop = (conversationId: string, clientMessageId: string): void => {
    const key = keyOf(conversationId, clientMessageId);
    let entry = entries.get(key);
    if (!entry) {
        entry = newEntry();
        entry.expiry = setTimeout(() => {
            if (entries.get(key) === entry) entries.delete(key);
        }, UNCLAIMED_STOP_MS);
        // Don't keep the process alive at shutdown.
        (entry.expiry as { unref?: () => void }).unref?.();
        entries.set(key, entry);
    }
    entry.requested = true;
    entry.controller.abort();
};

// Thrown to end a provider call the participant stopped. The round catches it.
export class ReplyStoppedError extends Error {
    constructor() {
        super('the participant stopped the reply');
        this.name = 'ReplyStoppedError';
    }
}

// The participant's stop for the provider calls run inside withReplyStop. Read by watchStream,
// which every streamed provider call goes through, so a stop also ends a call still waiting
// for its first text (thinking, or searching the web).
const stopScope = new AsyncLocalStorage<AbortSignal>();

export const withReplyStop = <T>(signal: AbortSignal, run: () => Promise<T>): Promise<T> =>
    stopScope.run(signal, run);

export const currentReplyStopSignal = (): AbortSignal | undefined => stopScope.getStore();

// The start both texts share. Never ends inside an emoji or other surrogate pair.
export const sharedStart = (a: string, b: string): string => {
    const max = Math.min(a.length, b.length);
    let i = 0;
    while (i < max && a.charCodeAt(i) === b.charCodeAt(i)) i++;
    if (i > 0) {
        const last = a.charCodeAt(i - 1);
        if (last >= 0xd800 && last <= 0xdbff) i--;
    }
    return a.slice(0, i);
};
