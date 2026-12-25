// The participant's time zone as their browser reports it ("America/New_York"), for Today's Date.
// Untrusted: anything that isn't a zone this server knows is dropped, and the date falls back to UTC.
const TIME_ZONE_PATTERN = /^[A-Za-z][A-Za-z0-9_+\-/]{0,63}$/;

export const timeZoneOf = (value: unknown): string | undefined => {
    if (typeof value !== 'string' || !TIME_ZONE_PATTERN.test(value)) return undefined;
    try {
        new Intl.DateTimeFormat('en-GB', { timeZone: value });
        return value;
    } catch {
        return undefined;
    }
};
