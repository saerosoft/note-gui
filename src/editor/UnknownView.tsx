import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import { heldSource } from './unknownContent';
import classes from './blocks.module.css';

/** A part of the note that this version does not know. It is shown as it is stored and saved unchanged. */
export default function UnknownView({ node, selected }: NodeViewProps) {
  const { t } = useTranslation();
  const { type, text, json } = heldSource(node.attrs.json);
  if (node.isInline) return <NodeViewWrapper as="span" contentEditable={false} className={classes.unknownInline} data-selected={selected || undefined} title={t('This version cannot show this part. It is kept as it is.')}>{text || type}</NodeViewWrapper>;
  return <NodeViewWrapper contentEditable={false} data-drag-handle className={classes.unknownBlock} data-selected={selected || undefined}>
    <p><strong>{type}</strong> · {t('This version cannot show this part. It is kept as it is.')}</p>
    <pre tabIndex={0}>{text || json}</pre>
  </NodeViewWrapper>;
}
