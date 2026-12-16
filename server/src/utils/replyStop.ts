// Stop Button: a participant's request to stop the 1-1 reply being written in their conversation.
// The round checks it before passing on each piece of streamed text.
//
// In-process only, like conversationLock: correct while a single instance serves the API.

interface StopEntry {
    requested: boolean;
}

const writing = new Map<string, StopEntry>();

export interface StoppableReply {
    readonly requested: boolean;
    // Call once the reply is no longer being written.
    close: () => void;
}

// Registers a reply being written. close() in a finally.
export const openStoppableReply = (conversationId: string): StoppableReply => {
    const key = String(conversationId);
    const entry: StopEntry = { requested: false };
    writing.set(key, entry);
    return {
        get requested() {
            return entry.requested;
        },
        close: () => {
            if (writing.get(key) === entry) writing.delete(key);
        },
    };
};

// Returns false when no reply is being written (it already finished, or never streamed).
export const requestReplyStop = (conversationId: string): boolean => {
    const entry = writing.get(String(conversationId));
    if (!entry) return false;
    entry.requested = true;
    return true;
};

// Thrown from the stream callback to end the provider call. Caught by the round.
export class ReplyStoppedError extends Error {
    constructor() {
        super('the participant stopped the reply');
        this.name = 'ReplyStoppedError';
    }
}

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
