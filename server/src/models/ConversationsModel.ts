import { Schema } from 'mongoose';
import { mongoDbProvider } from '../mongoDBProvider';
import { IConversation } from '../types';

export const conversationSchema = new Schema<IConversation>(
    {
        conversationId: { type: String, required: true },
        // A message may be a picture alone, so text is required only when no image is attached.
        // (Mongoose treats '' as missing for a required String.)
        content: {
            type: String,
            required: function (this: { image?: string; images?: string[] }) {
                return !this.image && !this.images?.length;
            },
            default: '',
        },
        role: { type: String, required: true },
        speakerId: { type: String, required: false },
        speakerName: { type: String, required: false },
        timeDelay: {type: Number, default: null},
        prev_message: { type: String, default: null },
        createdAt: { type: Date, default: Date.now },
        timestamp: { type: Number, default: () => Date.now() },
        messageNumber: { type: Number, required: true },
        valence: { type: Number, default: 0, required: true },
        arousal: { type: Number, default: 0, required: true },
        userAnnotation: { type: Number, default: () => 0 },
        pit: {type: Number, default: 0},
        loud: {type: Number, default: 0},
        snr: {type: Number, default: 0},
        // Optional fields below have no `default` on purpose, so they stay absent on docs
        // that don't use them instead of being written onto every message.
        preTypingDelayMs: { type: Number, required: false },
        typingDurationMs: { type: Number, required: false },
        interSegmentPauseMs: { type: Number, required: false },
        segmentGroupId: { type: String, required: false },
        segmentIndex: { type: Number, required: false },
        segmentCount: { type: Number, required: false },
        revealAtMs: { type: Number, required: false },
        displayedAt: { type: Number, required: false },
        // Phase that produced this message (0 = phase 1).
        phaseIndex: { type: Number, required: false },
        phaseLabel: { type: String, required: false },
        // Thread-control move that steered this turn.
        move: { type: String, required: false },
        // Client-sent id on user turns only (utils/clientMessageId); used to dedupe re-sends
        // and to re-sync.
        clientMessageId: { type: String, required: false },
        // Picture attached by the participant, as a data URL. User turns only. Messages from
        // before several pictures were allowed; newer ones use `images`.
        image: { type: String, required: false },
        // Pictures attached by the participant (up to 5), as data URLs. User turns only.
        // No default, so messages without pictures store no empty list.
        images: { type: [String], required: false, default: undefined },
        // Stop Button: the participant stopped this reply. `content` is then the part they saw, and
        // fullContent all the model had written by then. Never sent to the browser or a model.
        stoppedByUser: { type: Boolean, required: false },
        fullContent: { type: String, required: false },
        // Stop Button, on the participant's message: they stopped the reply before any of it showed,
        // so it has none. unshownReply keeps what the model had written by then, if anything.
        replyStoppedBeforeText: { type: Boolean, required: false },
        unshownReply: { type: String, required: false },
        // Quote Reply, user turns only: the part of a reply the participant quoted. `content` stays
        // what they typed; the model reads both (utils/quoteReply).
        quote: { type: String, required: false },
        // Ask Why After Like or Dislike, replies only: one entry per question shown, with the mark
        // it followed. No text means it was closed or ignored. Never sent to the browser or a model.
        feedback: {
            type: [
                new Schema({
                    annotation: { type: Number, required: true },
                    askedAt: { type: Date, required: true },
                    text: { type: String, required: false },
                    answeredAt: { type: Date, required: false },
                }),
            ],
            required: false,
            default: undefined,
        },
        // Two Versions of a Reply, replies only. `content` is the version shown first until the
        // participant chooses, and the chosen one after. No choice means they wrote on or left.
        // Never sent to a model.
        comparison: {
            type: new Schema(
                {
                    // In the order shown, which is random; firstWritten is the original's position.
                    versions: { type: [String], required: true },
                    firstWritten: { type: Number, required: true },
                    // How the second one written differs from the original, in the model's words.
                    difference: { type: String, required: false },
                    shownAt: { type: Date, required: true },
                    // '0' | '1' (a position) | 'neither'
                    choice: { type: String, required: false },
                    chosenAt: { type: Date, required: false },
                    // After 'neither': how the participant would have liked it.
                    rewrite: { type: String, required: false },
                    rewrittenAt: { type: Date, required: false },
                },
                { _id: false },
            ),
            required: false,
        },
    },
    { versionKey: false },
);

// Two indexes on the same pair:
// 1. { conversationId, messageNumber }, not unique: serves transcript reads. Can't be unique
//    because older data holds duplicate pairs.
// 2. { messageNumber, conversationId }, unique, partial on createdAt >= a fixed cutoff, so old
//    duplicates stay outside it. Guards numbering across processes; a clash becomes a 409.
//    Key order differs so MongoDB treats it as a separate index and reads keep using (1).
//    Changing its name, keys or filter (cutoff included) conflicts with the existing index:
//    drop the old one by name first.
// A failed build is silent in mongoose, so the 'index' listener below logs it.
const TRANSCRIPT_UNIQUE_SINCE = new Date('2026-10-09T00:00:00Z');
const TRANSCRIPT_UNIQUE_INDEX = 'messageNumber_unique_per_conversation_since_2026_10_09';

conversationSchema.index({ conversationId: 1, messageNumber: 1 });
conversationSchema.index(
    { messageNumber: 1, conversationId: 1 },
    {
        name: TRANSCRIPT_UNIQUE_INDEX,
        unique: true,
        partialFilterExpression: { createdAt: { $gte: TRANSCRIPT_UNIQUE_SINCE } },
    },
);

export const ConversationsModel = mongoDbProvider.getModel('conversations', conversationSchema);

// Fires once per build with the first failure. Must not throw: it runs in mongoose's build callback.
ConversationsModel.on('index', (error?: { code?: unknown; message?: unknown }) => {
    if (!error) return;
    console.error(
        '[index] conversations: an index could not be built, and the server is running WITHOUT it. ' +
            (error.code === 11000
                ? `${TRANSCRIPT_UNIQUE_INDEX} failed because messages dated from ` +
                  `${TRANSCRIPT_UNIQUE_SINCE.toISOString()} already repeat a (conversationId, messageNumber) ` +
                  'pair, so nothing stops a second writer numbering into a transcript. List them with ' +
                  'tools/transcript-duplicates.js. '
                : '') +
            `Cause: ${String(error.message ?? error)}`,
    );
});
