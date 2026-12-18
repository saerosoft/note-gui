export const NOTE_TITLE_MAX_LENGTH = 240;
export const TITLE_LIMIT_MESSAGE = 'Titles can be up to {{max}} characters, so this input was not applied.';

/** True when a title edit grows past the limit; shortening an existing longer title stays allowed. */
export function rejectsTitleEdit(previousLength: number, nextLength: number): boolean {
  return nextLength > NOTE_TITLE_MAX_LENGTH && nextLength > previousLength;
}
