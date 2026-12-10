import { ActionIcon, Menu } from '@mantine/core';
import { IconChartDots } from '@tabler/icons-react';
import type { Editor } from '@tiptap/react';
import { useTranslation } from 'react-i18next';

export function DiagramGroup({ editor }: { editor: Editor }) {
  const { t } = useTranslation();
  return <Menu floatingStrategy="fixed"><Menu.Target><ActionIcon variant="subtle" aria-label={t('Insert diagram')}><IconChartDots size={16}/></ActionIcon></Menu.Target><Menu.Dropdown>
    <Menu.Item onClick={() => editor.chain().focus().toggleCallout({ type: 'info' }).run()}>{t('Info box')}</Menu.Item>
    {['mermaid', 'drawio', 'excalidraw'].map(type => <Menu.Item key={type} onClick={() => editor.chain().focus().insertContent({ type }).run()}>{type}</Menu.Item>)}
  </Menu.Dropdown></Menu>;
}
