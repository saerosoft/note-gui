import { ActionIcon, Menu, Tooltip } from '@mantine/core';
import { IconChartDots } from '@tabler/icons-react';
import type { Editor } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import { continueAfterInsertedBlock } from '../editor/continueAfterInsertedBlock';

export function DiagramGroup({ editor }: { editor: Editor }) {
  const { t } = useTranslation();
  return <Menu position="top-start" floatingStrategy="fixed"><Menu.Target><Tooltip label={t('Insert diagram')} withArrow><ActionIcon variant="subtle" color="dark" size="md" aria-label={t('Insert diagram')}><IconChartDots size={16}/></ActionIcon></Tooltip></Menu.Target><Menu.Dropdown>
    <Menu.Item onClick={() => editor.chain().focus().toggleCallout({ type: 'info' }).run()}>{t('Info box')}</Menu.Item>
    {['mermaid', 'drawio', 'excalidraw'].map(type => <Menu.Item key={type} onClick={() => editor.chain().focus().insertContent({ type }).command(continueAfterInsertedBlock).run()}>{type}</Menu.Item>)}
  </Menu.Dropdown></Menu>;
}
