import { Schema } from 'mongoose';
import { mongoDbProvider } from '../mongoDBProvider';

// User Memory experiment feature: what a participant asked the assistant to keep doing (or to
// remember), saved so it applies in all their conversations in the experiment. One document per
// participant per experiment. Kept out of the user document so the user export is unchanged.

export interface IUserMemoryItem {
    _id?: any;
    // A short instruction, e.g. "Don't open answers with 'great question'".
    text: string;
    createdAt: Date;
    // Where the participant said it.
    conversationId?: string;
}

export interface IUserMemory {
    userId: string;
    experimentId: string;
    items: IUserMemoryItem[];
    // Instructions that were later dropped (the participant changed their mind), kept for the record.
    removedItems?: (IUserMemoryItem & { removedAt: Date; removedInConversationId?: string })[];
    // Auto Memory: facts the participant told about themselves, e.g. "Is a mother of two", and the
    // facts later dropped (changed, forgotten on request, or pushed out by newer ones).
    facts?: IUserMemoryItem[];
    removedFacts?: (IUserMemoryItem & { removedAt: Date; removedInConversationId?: string })[];
    updatedAt: Date;
}

const itemSchema = new Schema(
    {
        text: { type: String, required: true },
        createdAt: { type: Date, default: Date.now },
        conversationId: { type: String },
        removedAt: { type: Date },
        removedInConversationId: { type: String },
    },
    { _id: true },
);

export const userMemorySchema = new Schema<IUserMemory>(
    {
        userId: { type: String, required: true },
        experimentId: { type: String, required: true },
        items: { type: [itemSchema], default: [] },
        removedItems: { type: [itemSchema], default: undefined },
        // No default: experiments without Auto Memory store no facts field.
        facts: { type: [itemSchema], default: undefined },
        removedFacts: { type: [itemSchema], default: undefined },
        updatedAt: { type: Date, default: Date.now },
    },
    { versionKey: false },
);

userMemorySchema.index({ userId: 1, experimentId: 1 }, { unique: true });

export const UserMemoryModel = mongoDbProvider.getModel('user_memories', userMemorySchema);
