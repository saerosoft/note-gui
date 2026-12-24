import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react';
import { Button, Group, Popover, Text, Textarea } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { takeOpenRequest } from '../docmost/diagramOpenRequest';
import { useAttachments } from './attachmentContext';
import { drawMath, loadMath } from './math';
import classes from './blocks.module.css';

const MAX_LENGTH = 10_000;

function useMathEngine() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let alive = true;
    loadMath().then(() => { if (alive) setReady(true); }, () => {});
    return () => { alive = false; };
  }, []);
  return ready;
}

/** A formula in the text or on a line of its own: drawn, and edited as its source. */
export default function MathView(props: NodeViewProps) {
  const { node, editor, selected, getPos } = props;
  const { t } = useTranslation();
  const { editable } = useAttachments();
  const canEdit = editable && editor.isEditable;
  const display = node.type.name === 'blockMath';
  const latex = String(node.attrs.latex ?? '');
  const ready = useMathEngine();
  const [opened, setOpened] = useState(false);
  const [source, setSource] = useState(latex);
  const field = useRef<HTMLTextAreaElement>(null);
  const open = () => { if (canEdit) { setSource(latex); setOpened(true); } };
  useEffect(() => { if (canEdit && takeOpenRequest(props)) open(); }, []);
  useEffect(() => { if (opened) field.current?.focus({ preventScroll: true }); }, [opened]);

  /** What stands in the field is kept, also when somebody clicks beside it. A formula without a source is none. */
  function finish(value: string, back: boolean) {
    setOpened(false);
    const pos = getPos();
    if (editor.isDestroyed || typeof pos !== 'number') return;
    if (!value.trim()) props.deleteNode();
    else if (value !== latex) props.updateAttributes({ latex: value });
    if (back) editor.commands.focus(Math.min(pos + (value.trim() ? node.nodeSize : 0), editor.state.doc.content.size));
  }
  function onKeyDown(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finish(latex, true); }
    else if (event.key === 'Enter' && (!display || event.ctrlKey || event.metaKey)) { event.preventDefault(); finish(source, true); }
  }

  const Tag = display ? 'div' : 'span';
  const shown = opened ? source : latex;
  const drawn = ready ? drawMath(shown, display) : null;
  const content = drawn !== null ? <Tag className={classes.math} dangerouslySetInnerHTML={{ __html: drawn }}/>
    : <code className={classes.mathSource} data-invalid={ready && !!shown.trim() || undefined}>{shown || t('New formula')}</code>;
  const label = t('Formula: {{source}}', { source: latex });
  return <NodeViewWrapper as={Tag} contentEditable={false} data-drag-handle className={display ? classes.blockMath : classes.inlineMath} data-selected={selected || opened || undefined}>
    <Popover opened={opened} onChange={value => { if (!value) finish(source, false); }} position="bottom-start" width={340} shadow="md" trapFocus={false} returnFocus={false} closeOnEscape={false}>
      <Popover.Target>
        {canEdit
          ? <Tag role="button" tabIndex={0} aria-label={label} className={classes.mathButton} onClick={open} onKeyDown={(event: KeyboardEvent) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); open(); } }}>{content}</Tag>
          : <Tag>{content}</Tag>}
      </Popover.Target>
      <Popover.Dropdown className={classes.mathEditor} onKeyDown={onKeyDown}>
        <Textarea ref={field} label={t('LaTeX source')} value={source} maxLength={MAX_LENGTH} autosize minRows={display ? 3 : 1} maxRows={10} spellCheck={false} placeholder={display ? '\\frac{a}{b}' : 'x^2'} onChange={event => setSource(event.currentTarget.value)}/>
        {ready && !!source.trim() && drawn === null && <Text size="xs" c="red" role="alert" mt={6}>{t('This formula cannot be drawn. Check the commands and brackets.')}</Text>}
        <Group justify="flex-end" gap="xs" mt="xs">
          <Button size="compact-sm" variant="subtle" color="gray" onClick={() => finish(latex, true)}>{t('Cancel')}</Button>
          <Button size="compact-sm" onClick={() => finish(source, true)}>{t('Done')}</Button>
        </Group>
      </Popover.Dropdown>
    </Popover>
  </NodeViewWrapper>;
}
