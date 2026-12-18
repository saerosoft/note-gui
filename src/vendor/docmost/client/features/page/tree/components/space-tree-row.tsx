import { ActionIcon, Checkbox, Loader } from "@mantine/core";
import { IconChevronDown, IconChevronRight, IconFileDescription, IconFocus2, IconPointFilled } from "@tabler/icons-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { TreeNote } from "@knowledge/model";
import type { RenderRowProps } from "./doc-tree";
import classes from "../styles/tree.module.css";
import layout from "@knowledge/docmost/TreeLayout.module.css";

type Props = RenderRowProps<TreeNote> & {
  checked: boolean;
  dirty?: boolean;
  onCheck?: () => void;
  onOpen: (id: string) => void;
  onFocusTree?: () => void;
  loading?: boolean;
  pageControls?: ReactNode;
};

export function SpaceTreeRow({ node, isOpen, hasChildren, toggleOpen, rowRef, tabIndex, treeItemProps, checked, dirty, onCheck, onOpen, onFocusTree, loading, pageControls }: Props) {
  const { t } = useTranslation();
  return <div className={`tree-row ${layout.treeRow}`} data-dirty={dirty || undefined}>
    <div ref={element => { if (typeof rowRef === "function") rowRef(element); else if (rowRef) rowRef.current = element; }}
      className={classes.node} data-dirty={dirty || undefined} tabIndex={tabIndex} {...treeItemProps} onClick={() => onOpen(node.id)}
      onKeyDown={event => { if (event.key === "Enter") onOpen(node.id); }}>
      <PageArrow isOpen={isOpen} hasChildren={hasChildren} onToggle={toggleOpen} label={t("Show child tree of {{title}}", { title: node.title })}/>
      {node.icon
        ? <span aria-hidden className={`${classes.icon} ${classes.emojiIcon}`} style={node.iconColor ? { color: node.iconColor, background: `color-mix(in srgb, ${node.iconColor} 15%, transparent)` } : undefined}>{node.icon}</span>
        : <IconFileDescription size={16} stroke={1.7} className={classes.icon} style={node.iconColor ? { color: node.iconColor } : undefined}/>}
      <span className={classes.text} title={node.title || undefined}>{node.title}</span>
      {dirty && <span className="note-gui-tree-dirty-dot" title={t("Unsaved edits")} aria-label={t("Unsaved edits")}/>}
      {loading && <Loader size={12} aria-label={t("Reading child notes of {{title}}", { title: node.title })}/>}
      {pageControls && <span className={layout.pagination}>{pageControls}</span>}
      {hasChildren && onFocusTree && <span className={classes.actions}><ActionIcon size={20} variant="subtle" color="gray" aria-label={t("Focus on child tree of {{title}}", { title: node.title })} onClick={event => { event.stopPropagation(); onFocusTree(); }}><IconFocus2 size={15}/></ActionIcon></span>}
    </div>
    <Checkbox size="xs" className={layout.selection} data-checked={checked || undefined} aria-label={t("Select {{title}}", { title: node.title })} checked={checked} onChange={onCheck} disabled={!onCheck}/>
  </div>;
}

interface PageArrowProps {
  isOpen: boolean;
  hasChildren: boolean;
  onToggle: () => void;
  label: string;
}

function PageArrow({ isOpen, hasChildren, onToggle, label }: PageArrowProps) {
  if (!hasChildren) {
    return (
      <span
        aria-hidden
        className={classes.actionIcon}
        style={{
          width: 20,
          height: 20,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
        }}
      >
        <IconPointFilled size={8} />
      </span>
    );
  }

  return (
    <ActionIcon
      size={20}
      variant="subtle"
      color="gray"
      className={classes.actionIcon}
      aria-label={label}
      aria-expanded={isOpen}
      tabIndex={-1}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onToggle();
      }}
    >
      {isOpen ? (
        <IconChevronDown stroke={2} size={18} />
      ) : (
        <IconChevronRight stroke={2} size={18} />
      )}
    </ActionIcon>
  );
}

