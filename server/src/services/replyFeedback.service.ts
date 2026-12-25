import mongoose from 'mongoose';
import { ConversationsModel } from '../models/ConversationsModel';
import { MetadataConversationsModel } from '../models/MetadataConversationsModel';
import { AppError } from '../utils/errors';
import { experimentsService } from './experiments.service';

// "Ask Why After Like or Dislike" experiment feature. Marking a reply thumbs down asks what didn't
// work, every time; thumbs up asks what worked, at most once a day per participant. Each time a
// question is shown it is logged on the reply (`feedback`), so ignored questions are known too.
// The model never sees any of it.

export const MAX_FEEDBACK_CHARS = 4000;

const DAY_MS = 24 * 60 * 60 * 1000;

// The calendar day in the participant's zone (UTC when unknown), e.g. "2026-12-25".
const dayIn = (at: Date, timeZone?: string): string =>
    new Intl.DateTimeFormat('en-CA', {
        timeZone: timeZone ?? 'UTC',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(at);

class ReplyFeedbackService {
    // After a reply was marked: logs and returns the question to show, or null for none.
    askAfter = async (
        params: { messageId: string; conversationId: string; annotation: number; callerUserId: string; timeZone?: string },
        now: Date = new Date(),
    ): Promise<string | null> => {
        const { messageId, conversationId, annotation, callerUserId, timeZone } = params;
        if (annotation !== 1 && annotation !== -1) return null;

        const meta: any = await MetadataConversationsModel.findById(conversationId, { experimentId: 1, userId: 1 }).lean();
        // Only the person chatting is asked, not a researcher marking someone else's conversation.
        if (!meta || String(meta.userId) !== String(callerUserId)) return null;
        const features = await experimentsService.getExperimentFeatures(String(meta.experimentId));
        if (!features?.userAnnotation || !features?.askWhy) return null;

        const reply: any = await ConversationsModel.findOne(
            { _id: messageId, conversationId, role: 'assistant' },
            { feedback: 1 },
        ).lean();
        if (!reply) return null;
        // Already explained for this mark.
        if ((reply.feedback ?? []).some((f: any) => f.annotation === annotation && f.text)) return null;
        if (annotation === 1 && (await this.askedAboutLikeToday(meta, now, timeZone))) return null;

        const _id = new mongoose.Types.ObjectId();
        await ConversationsModel.updateOne(
            { _id: messageId, conversationId },
            { $push: { feedback: { _id, annotation, askedAt: now } } },
        );
        return String(_id);
    };

    // The participant's answer. Each question takes one answer.
    answer = async (messageId: string, conversationId: string, feedbackId: unknown, raw: unknown): Promise<void> => {
        const text = typeof raw === 'string' ? raw.trim().slice(0, MAX_FEEDBACK_CHARS).trim() : '';
        // Plain id string only: an operator object would match someone else's question.
        if (!text || typeof feedbackId !== 'string' || !mongoose.isValidObjectId(feedbackId)) {
            throw new AppError('Invalid feedback.', 400, 'INVALID_MESSAGE_FORMAT');
        }
        const res = await ConversationsModel.updateOne(
            {
                _id: messageId,
                conversationId,
                feedback: { $elemMatch: { _id: new mongoose.Types.ObjectId(feedbackId), text: { $exists: false } } },
            },
            { $set: { 'feedback.$.text': text, 'feedback.$.answeredAt': new Date() } },
        );
        if (!res.matchedCount) throw new AppError('Question not found or already answered.', 404, 'MESSAGE_NOT_FOUND');
    };

    // Across all the participant's conversations in the experiment.
    private askedAboutLikeToday = async (meta: any, now: Date, timeZone?: string): Promise<boolean> => {
        const own = await MetadataConversationsModel.find(
            { userId: String(meta.userId), experimentId: String(meta.experimentId) },
            { _id: 1 },
        ).lean();
        // Two days back covers "today" in any zone; the exact day is compared below.
        const recent: any[] = await ConversationsModel.find(
            {
                conversationId: { $in: own.map((c: any) => String(c._id)) },
                feedback: { $elemMatch: { annotation: 1, askedAt: { $gte: new Date(now.getTime() - 2 * DAY_MS) } } },
            },
            { feedback: 1 },
        ).lean();
        const today = dayIn(now, timeZone);
        return recent.some((m) =>
            m.feedback.some((f: any) => f.annotation === 1 && dayIn(new Date(f.askedAt), timeZone) === today),
        );
    };
}

export const replyFeedbackService = new ReplyFeedbackService();
