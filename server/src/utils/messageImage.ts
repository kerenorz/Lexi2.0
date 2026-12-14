import { AppError } from './errors';

// A participant's attached picture, sent as a data URL. The client shrinks it to at most 1024px
// before sending, so a real one is a few hundred KB; the cap only stops abuse.
export const MESSAGE_IMAGE_PATTERN = /^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/;
export const MESSAGE_IMAGE_MAX_CHARS = 8_000_000;
// Pictures one message may carry, as in familiar chat apps. The client enforces it too.
export const MAX_MESSAGE_IMAGES = 5;
// All of a message's pictures together. A stored message may not pass 16 MB (MongoDB's limit), so
// this leaves room for the rest of it. Pictures shrunk by the client come nowhere near it.
export const MESSAGE_IMAGES_MAX_TOTAL_CHARS = 12_000_000;

// Undefined when nothing was attached. A malformed or oversized picture is refused, not dropped:
// the participant would otherwise get a reply that ignores what they sent.
export const messageImageOf = (value: unknown): string | undefined => {
    if (value == null || value === '') return undefined;
    if (typeof value !== 'string' || value.length > MESSAGE_IMAGE_MAX_CHARS || !MESSAGE_IMAGE_PATTERN.test(value)) {
        throw new AppError('The attached image could not be read. Please try a different picture.', 400, 'INVALID_IMAGE');
    }
    return value;
};

// The pictures attached to a message: `images` (a list), or `image` from a client that sends one.
// Undefined when there are none. More than MAX_MESSAGE_IMAGES, or any unreadable one, is refused.
export const messageImagesOf = (images: unknown, image?: unknown): string[] | undefined => {
    const sent = images == null ? (image == null || image === '' ? [] : [image]) : images;
    if (!Array.isArray(sent)) {
        throw new AppError('The attached images could not be read. Please try again.', 400, 'INVALID_IMAGE');
    }
    if (sent.length > MAX_MESSAGE_IMAGES) {
        throw new AppError(`You can attach up to ${MAX_MESSAGE_IMAGES} images.`, 400, 'INVALID_IMAGE');
    }
    const valid = sent.map((value) => messageImageOf(value)).filter((value): value is string => !!value);
    const totalChars = valid.reduce((sum, value) => sum + value.length, 0);
    if (totalChars > MESSAGE_IMAGES_MAX_TOTAL_CHARS) {
        throw new AppError(
            'The images are too large. Please try fewer or smaller pictures.',
            400,
            'INVALID_IMAGE',
        );
    }
    return valid.length ? valid : undefined;
};

// Splits a data URL into its media type and base64 body (Anthropic and Gemini want them apart).
export const splitDataUrl = (dataUrl: string): { mediaType: string; data: string } => {
    const match = /^data:([^;]+);base64,(.*)$/.exec(dataUrl);
    return { mediaType: match?.[1] ?? 'image/jpeg', data: match?.[2] ?? '' };
};
