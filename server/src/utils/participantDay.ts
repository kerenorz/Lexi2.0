export const DAY_MS = 24 * 60 * 60 * 1000;

// The calendar day in the participant's zone (UTC when unknown), e.g. "2026-12-25". For limits of
// "once a day" by the participant's own day.
export const dayIn = (at: Date, timeZone?: string): string =>
    new Intl.DateTimeFormat('en-CA', {
        timeZone: timeZone ?? 'UTC',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(at);
