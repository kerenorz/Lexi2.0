// Slows down guessing a participant's password: after too many wrong ones in a row, that
// participant can't log in for a few minutes. In memory, so a restart clears it.
const MAX_WRONG = 8;
const PAUSE_MS = 5 * 60 * 1000;

const wrong = new Map<string, { count: number; last: number }>();

const current = (userId: string): number => {
    const entry = wrong.get(userId);
    if (entry && Date.now() - entry.last > PAUSE_MS) wrong.delete(userId);
    return wrong.get(userId)?.count ?? 0;
};

export const isLoginPaused = (userId: string): boolean => current(userId) >= MAX_WRONG;

export const noteWrongPassword = (userId: string): void => {
    wrong.set(userId, { count: current(userId) + 1, last: Date.now() });
};

export const clearWrongPasswords = (userId: string): void => {
    wrong.delete(userId);
};
