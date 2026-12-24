import { fireEvent, waitFor, within } from '@testing-library/react';

export const question = () => document.querySelector<HTMLElement>('.note-question');
/** Answers the question of the product that is open, or is about to open. */
export async function answer(button: string | RegExp, reason?: string) {
  const dialog = await waitFor(() => { const open = question(); if (!open) throw new Error('No question is open.'); return open; });
  if (reason !== undefined) fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: reason } });
  fireEvent.click(within(dialog).getByRole('button', { name: button }));
  await waitFor(() => { if (question()) throw new Error('The question is still open.'); });
}
