import type { JSONContent } from '@tiptap/core';
import { Text, UnstyledButton } from '@mantine/core';
import { useTranslation } from 'react-i18next';

interface Heading { level: number; text: string }
const textOf = (node: JSONContent): string => node.text ?? (node.content ?? []).map(textOf).join('');
function headingsOf(node: JSONContent, found: Heading[] = []): Heading[] {
  if (node.type === 'heading') found.push({ level: Number(node.attrs?.level) || 1, text: textOf(node).trim() });
  else for (const child of node.content ?? []) headingsOf(child, found);
  return found;
}

/** The headings of the text; a click goes to the heading with that number. */
export function NoteOutline({ body, onGo }: { body: JSONContent; onGo: (index: number) => void }) {
  const { t } = useTranslation();
  const headings = headingsOf(body), top = Math.min(...headings.map(heading => heading.level));
  if (!headings.some(heading => heading.text)) return <Text size="sm" c="dimmed">{t('Headings in the text appear here.')}</Text>;
  return <nav className="note-outline" aria-label={t('Outline')}>
    {headings.map((heading, index) => heading.text && <UnstyledButton key={index} style={{ paddingLeft: 10 + (heading.level - top) * 14 }} onClick={() => onGo(index)}>{heading.text}</UnstyledButton>)}
  </nav>;
}
