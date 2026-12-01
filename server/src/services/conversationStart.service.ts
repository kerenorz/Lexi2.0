import { MetadataConversationsModel } from '../models/MetadataConversationsModel';
import { conversationsService } from './conversations.service';

// "Open Straight to Chat" experiment feature: entering the study lands the participant in an
// empty conversation, like opening a familiar chat app, instead of on the welcome page.
//
// If the participant's most recent conversation has nothing in it yet, they are taken back to
// it rather than given another, so repeated visits (or a double load) do not pile up empty
// conversations in the data.

// One start at a time per participant and experiment, so two quick loads share one conversation.
const pending = new Map<string, Promise<string>>();

class ConversationStartService {
    openOrCreate = (userId: string, experimentId: string): Promise<string> => {
        const key = `${userId}:${experimentId}`;
        const running = pending.get(key);
        if (running) return running;
        const start = this.reuseOrCreate(userId, experimentId).finally(() => pending.delete(key));
        pending.set(key, start);
        return start;
    };

    private reuseOrCreate = async (userId: string, experimentId: string): Promise<string> => {
        const latest: any = await MetadataConversationsModel.findOne(
            { userId, experimentId },
            { messagesNumber: 1, isFinished: 1, segments: 1 },
        )
            .sort({ createdAt: -1, _id: -1 })
            .lean();
        const latestIsUntouched =
            !!latest && !latest.messagesNumber && !latest.isFinished && !Array.isArray(latest.segments);
        if (latestIsUntouched) return String(latest._id);
        return conversationsService.createConversation(userId, experimentId);
    };
}

export const conversationStartService = new ConversationStartService();
