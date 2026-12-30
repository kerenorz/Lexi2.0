import crypto from 'crypto';

// Participants recruited elsewhere (Prolific) don't sign up: the questionnaire site asks for their
// login by participant id, and Lexi makes a username and a password for them. Only a caller that
// has PARTICIPANT_LOGIN_SECRET may ask.
//
// The password is worked out from the secret and the participant, so the same one can be shown
// again later without storing it readable. Only its hash is in the database.
const MIN_SECRET_LENGTH = 32;

const secret = (): string => process.env.PARTICIPANT_LOGIN_SECRET || '';

export const issuedLoginsReady = (): boolean => secret().length >= MIN_SECRET_LENGTH;

const digest = (text: string): Buffer => crypto.createHash('sha256').update(text).digest();

export const isLoginSecret = (given: unknown): boolean =>
    issuedLoginsReady() && typeof given === 'string' && crypto.timingSafeEqual(digest(given), digest(secret()));

// Short everyday words, easy to read and to type on a phone. 128 of them: one byte picks evenly.
const WORDS = (
    'apple arch bag baker ball banana band bank barn basket beach bean bell bench berry bike ' +
    'bird boat book bottle bowl box bread brick bridge brush bucket button cabin cake camel candle ' +
    'carpet carrot castle chair cherry city clock cloud coat coffee comet corn cotton cup desk dish ' +
    'dolphin door drum eagle engine fence field finger flag flower forest fork garden gate glass globe ' +
    'glove grape green guitar hammer harbor hat hill honey horse house island jacket jelly kettle kite ' +
    'ladder lake lamp leaf lemon letter lion map maple market melon milk mirror moon mountain music ' +
    'needle nest ocean olive onion orange paint paper park pencil piano pillow planet plate pocket pond ' +
    'potato rabbit rain ribbon river road robot rocket roof sand ship silver spoon star sugar table'
).split(' ');

// For example river-lamp-482.
export const issuedPassword = (experimentId: string, externalPid: string): string => {
    const bytes = crypto.createHmac('sha256', secret()).update(`${experimentId}.${externalPid}`).digest();
    const word = (i: number): string => WORDS[bytes[i] % WORDS.length];
    return `${word(0)}-${word(1)}-${100 + (bytes.readUInt32BE(2) % 900)}`;
};

export const issuedUsername = (number: number): string => `P${String(number).padStart(3, '0')}`;

// Phones add spaces and change capitals: " p001" is P001.
export const tidyIssuedUsername = (typed: string): string => typed.trim().toUpperCase();

export const wordCount = WORDS.length;
