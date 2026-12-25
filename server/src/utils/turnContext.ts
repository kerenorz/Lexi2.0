// Context a researcher can switch on per experiment (Experiment Features), added to each 1-1 turn
// before it goes to the model. Off by default, so existing studies send exactly what they did.

// A system line with the participant's current date and time, e.g. "Tuesday, 24 November 2026, 14:05
// (GMT-5)". The zone comes from their browser (see timeZone.ts); the model has no clock of its own.
// It gets the offset, not the zone's name, which would hint at a city. The line sits next to the
// agent's prompt, so the participant never sees it.
export const todaysDateLine = (timeZone?: string, now: Date = new Date()): string => {
    const zone = timeZone ?? 'UTC';
    const date = new Intl.DateTimeFormat('en-GB', {
        timeZone: zone,
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
    }).format(now);
    const time = new Intl.DateTimeFormat('en-GB', {
        timeZone: zone,
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
    }).format(now);
    const usage =
        'Use it to understand questions about today, this week or upcoming dates; do not mention it unless it is relevant.';
    if (!timeZone) {
        return (
            `Current date and time: ${date}, ${time} (UTC). ` +
            `The user's own time zone is unknown, so their local time and date may differ. ${usage}`
        );
    }
    const offset = new Intl.DateTimeFormat('en-GB', { timeZone: zone, timeZoneName: 'longOffset' })
        .formatToParts(now)
        .find((part) => part.type === 'timeZoneName')?.value;
    return `Current date and time where the user is: ${date}, ${time} (${offset}). ${usage}`;
};

export interface TurnContextFeatures {
    todaysDate?: boolean;
    webSearch?: boolean;
    webPageReading?: boolean;
}

// Adds the switched-on context to a chat request built by getChatRequest. The date goes in as a
// system message right after the agent's prompt; web search is a flag the provider layer turns into
// its own search tool (see llmProviders.service).
export const applyTurnContext = <R extends { messages: any[] }>(
    chatRequest: R,
    features: TurnContextFeatures | null | undefined,
    timeZone?: string,
    now: Date = new Date(),
): R & { webSearch?: boolean; webPageReading?: boolean } => {
    if (!features) return chatRequest;
    const out: any = { ...chatRequest, messages: [...chatRequest.messages] };
    if (features.todaysDate) {
        const firstNonSystem = out.messages.findIndex((m: any) => m.role !== 'system');
        const at = firstNonSystem === -1 ? out.messages.length : firstNonSystem;
        out.messages.splice(at, 0, { role: 'system', content: todaysDateLine(timeZone, now) });
    }
    if (features.webSearch) out.webSearch = true;
    // Opening a found page goes with search, never on its own.
    if (features.webSearch && features.webPageReading) out.webPageReading = true;
    return out;
};
