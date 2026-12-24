import { useEffect, useRef, useState } from 'react';
import { Button, Group, Modal, Text, Textarea } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { docmostI18n } from './docmost/i18n';

export interface Question {
  title: string;
  text?: string;
  confirm: string;
  /** Removes or discards something. */
  danger?: boolean;
  /** Asks for a reason as well; the answer is its text. */
  reason?: string;
}
type Asked = Question & { answer: (value: string | null) => void };

const hosts: ((asked: Asked) => void)[] = [];

/** Asks in a dialog of the product. The answer is the reason (or an empty text), and null when the person stays with what is. */
export function ask(question: Question): Promise<string | null> {
  const host = hosts.at(-1);
  return host ? new Promise(answer => host({ ...question, answer })) : Promise.resolve(null);
}

/** Text that is not saved, or a drawing that is not taken over, is about to be lost. */
export const askDiscard = (text: string) => ask({ title: docmostI18n.t('Discard changes?'), text, confirm: docmostI18n.t('Discard'), danger: true }).then(answer => answer !== null);

/** Stands once in the GUI, inside its root, whose colours it takes. */
export function QuestionDialog() {
  const { t } = useTranslation();
  const [asked, setAsked] = useState<Asked>();
  const [reason, setReason] = useState('');
  const open = useRef<Asked>(undefined);
  open.current = asked;
  useEffect(() => {
    const show = (next: Asked) => { open.current?.answer(null); open.current = next; setReason(''); setAsked(next); };
    hosts.push(show);
    return () => { hosts.splice(hosts.indexOf(show), 1); open.current?.answer(null); };
  }, []);
  const close = (value: string | null) => { const now = open.current; open.current = undefined; setAsked(undefined); now?.answer(value); };
  if (!asked) return null;
  const missing = Boolean(asked.reason) && !reason.trim();
  return <Modal opened onClose={() => close(null)} title={asked.title} centered withinPortal={false} zIndex={1600} withCloseButton={false} classNames={{ content: 'note-question' }}>
    {/* The keys of a question belong to it and not to the page below. */}
    <form onKeyDown={event => event.stopPropagation()} onSubmit={event => { event.preventDefault(); event.stopPropagation(); if (!missing) close(reason.trim()); }}>
      {asked.text && <Text size="sm">{asked.text}</Text>}
      {asked.reason && <Textarea data-autofocus label={asked.reason} value={reason} maxLength={1000} autosize minRows={2} maxRows={8} onChange={event => setReason(event.currentTarget.value)}/>}
      <Group justify="flex-end" gap="xs" mt="md">
        <Button variant="default" data-autofocus={asked.reason ? undefined : true} onClick={() => close(null)}>{t('Cancel')}</Button>
        <Button type="submit" color={asked.danger ? 'red' : undefined} disabled={missing}>{asked.confirm}</Button>
      </Group>
    </form>
  </Modal>;
}
