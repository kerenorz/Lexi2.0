// The browser's own time zone (e.g. "America/New_York"), from the device settings; no location
// permission is involved. Undefined where the browser can't tell; the server then falls back to UTC.
export const browserTimeZone = (): string | undefined => {
    try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
    } catch {
        return undefined;
    }
};
