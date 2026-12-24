import { ActionIcon, Menu, Tooltip } from '@mantine/core';
import { IconBrush, IconChartDots, IconMath, IconMathFunction, IconSitemap } from '@tabler/icons-react';
import type { Editor } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import { insertAndOpen } from './diagramOpenRequest';

const drawings = [['Mermaid diagram', 'mermaid', IconChartDots], ['Excalidraw drawing', 'excalidraw', IconBrush], ['Draw.io diagram', 'drawio', IconSitemap]] as const;
const formulas = [['Formula', 'blockMath', IconMath], ['Inline formula', 'inlineMath', IconMathFunction]] as const;

export function DiagramGroup({ editor }: { editor: Editor }) {
  const { t } = useTranslation();
  const item = ([title, kind, Icon]: (typeof drawings | typeof formulas)[number]) => <Menu.Item key={kind} leftSection={<Icon size={16}/>} onClick={() => insertAndOpen(editor, kind)}>{t(title)}</Menu.Item>;
  return <>
    <Menu position="top-start" floatingStrategy="fixed" returnFocus={false}><Menu.Target><Tooltip label={t('Insert diagram')} withArrow><ActionIcon variant="subtle" color="dark" size="md" aria-label={t('Insert diagram')}><IconChartDots size={16}/></ActionIcon></Tooltip></Menu.Target><Menu.Dropdown>{drawings.map(item)}</Menu.Dropdown></Menu>
    <Menu position="top-start" floatingStrategy="fixed" returnFocus={false}><Menu.Target><Tooltip label={t('Insert formula')} withArrow><ActionIcon variant="subtle" color="dark" size="md" aria-label={t('Insert formula')}><IconMath size={16}/></ActionIcon></Tooltip></Menu.Target><Menu.Dropdown>{formulas.map(item)}</Menu.Dropdown></Menu>
  </>;
}
