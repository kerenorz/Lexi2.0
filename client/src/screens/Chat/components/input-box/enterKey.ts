import type { KeyboardEvent } from 'react';

// How Enter behaves in the message box, as in familiar chat apps:
//  - with a keyboard and mouse (a computer), Enter sends and Shift+Enter starts a new line;
//  - on a touch device (phone, tablet, the Android app), Enter starts a new line and the send
//    button sends, since a phone keyboard has no Shift+Enter for a line break.
// "Touch device" means the primary pointer is a finger, so a laptop with a touch screen still
// counts as a computer, and a phone held sideways (wider screen) still counts as a phone.
export const isTouchFirstDevice = (): boolean =>
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;

export const shouldSendOnEnter = (event: KeyboardEvent, touchFirst: boolean): boolean =>
    event.key === 'Enter' &&
    !event.shiftKey &&
    !touchFirst &&
    // Mid-composition (some keyboards build a word before committing it): Enter commits the word.
    !(event.nativeEvent as { isComposing?: boolean })?.isComposing;

// The label of the phone keyboard's Enter key: a return arrow where Enter adds a line.
export const enterKeyHintFor = (touchFirst: boolean): 'enter' | 'send' => (touchFirst ? 'enter' : 'send');
