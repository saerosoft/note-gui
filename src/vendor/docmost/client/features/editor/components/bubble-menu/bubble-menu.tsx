import { BubbleMenu, BubbleMenuProps } from "@tiptap/react/menus";
import { isNodeSelection, useEditorState } from "@tiptap/react";
import type { Editor } from "@tiptap/react";
import { FC, useEffect, useRef } from "react";
import {
  IconBold,
  IconCode,
  IconItalic,
  IconSparkles,
  IconStrikethrough,
  IconUnderline,
} from "@tabler/icons-react";
import clsx from "clsx";
import classes from "./bubble-menu.module.css";
import { ActionIcon, Button, Menu, rem, Tooltip } from "@mantine/core";
import { isCellSelection, isTextSelected } from "../../../../../editor-ext/selection";
import { LinkSelector } from "./link-selector";
import { useAtomValue } from "jotai";
import { showLinkMenuAtom } from "../../atoms/editor-atoms";
import { useTranslation } from "react-i18next";
import { useNotePaneMeta } from "@knowledge/assistantRuntime";

export interface BubbleMenuItem {
  name: string;
  isActive: () => boolean;
  command: () => void;
  icon: typeof IconBold;
}

const SELECTION_AI_WISHES = [
  { id: "polish", label: "Polish" },
  { id: "shorten", label: "Shorten" },
  { id: "continue", label: "Continue writing" },
  { id: "translate", label: "Translate" },
  { id: "summarize", label: "Summarize" },
  { id: "extract_tasks", label: "Extract tasks" },
] as const;

type EditorBubbleMenuProps = Omit<BubbleMenuProps, "children" | "editor"> & {
  editor: Editor;
  appendTo: HTMLElement;
  suppressOnTouch?: () => boolean;
  onOpenAssistant?: () => void;
};

export const EditorBubbleMenu: FC<EditorBubbleMenuProps> = ({ suppressOnTouch, onOpenAssistant, ...props }) => {
  const { t } = useTranslation();
  const paneMeta = useNotePaneMeta();
  const showLinkMenu = useAtomValue(showLinkMenuAtom);
  const showLinkMenuRef = useRef(showLinkMenu);
  const suppressOnTouchRef = useRef(suppressOnTouch);
  suppressOnTouchRef.current = suppressOnTouch;
  useEffect(() => { showLinkMenuRef.current = showLinkMenu; }, [showLinkMenu]);

  const editorState = useEditorState({
    editor: props.editor,
    selector: (ctx) => {
      if (!props.editor) {
        return null;
      }

      return {
        isBold: ctx.editor.isActive("bold"),
        isItalic: ctx.editor.isActive("italic"),
        isUnderline: ctx.editor.isActive("underline"),
        isStrike: ctx.editor.isActive("strike"),
        isCode: ctx.editor.isActive("code"),
      };
    },
  });

  const items: BubbleMenuItem[] = [
    {
      name: "Bold",
      isActive: () => !!editorState?.isBold,
      command: () => props.editor.chain().focus().toggleBold().run(),
      icon: IconBold,
    },
    {
      name: "Italic",
      isActive: () => !!editorState?.isItalic,
      command: () => props.editor.chain().focus().toggleItalic().run(),
      icon: IconItalic,
    },
    {
      name: "Underline",
      isActive: () => !!editorState?.isUnderline,
      command: () => props.editor.chain().focus().toggleUnderline().run(),
      icon: IconUnderline,
    },
    {
      name: "Strike",
      isActive: () => !!editorState?.isStrike,
      command: () => props.editor.chain().focus().toggleStrike().run(),
      icon: IconStrikethrough,
    },
    {
      name: "Code",
      isActive: () => !!editorState?.isCode,
      command: () => props.editor.chain().focus().toggleCode().run(),
      icon: IconCode,
    },
  ];

  const triggerSelectionWish = (wishId: string) => {
    onOpenAssistant?.();
    if (typeof window !== "undefined") {
      const dispatchWish = () => window.dispatchEvent(new CustomEvent("note-gui-ai-wish", {
        detail: {
          paneId: paneMeta?.paneId,
          spaceId: paneMeta?.spaceId,
          noteId: paneMeta?.noteId,
          wishId,
        },
      }));
      // Wait a tick if the assistant portal is mounting for the first time.
      window.setTimeout(dispatchWish, 40);
    }
  };

  const bubbleMenuProps: EditorBubbleMenuProps = {
    ...props,
    shouldShow: ({ state, editor }) => {
      const { selection } = state;
      const { empty } = selection;

      if (
        !editor.isEditable ||
        suppressOnTouchRef.current?.() ||
        editor.isActive("image") ||
        empty ||
        isNodeSelection(selection) ||
        isCellSelection(selection) ||
        showLinkMenuRef.current
      ) {
        return false;
      }
      return isTextSelected(editor);
    },
    options: {
      placement: "top",
      offset: 8,
      flip: { fallbackPlacements: ["top", "bottom"], padding: { top: 52, bottom: 72, left: 8, right: 8 } },
    },
  };

  return (
    <BubbleMenu
      {...bubbleMenuProps}
      appendTo={props.appendTo}
      style={{ zIndex: 45, position: "relative" }}
    >
      <div className={classes.bubbleMenu}>
        {onOpenAssistant && (
          <Menu position="bottom-start" withinPortal zIndex={1450}>
            <Menu.Target>
              <Button
                variant="subtle"
                size="compact-sm"
                radius="0"
                leftSection={<IconSparkles size={14} stroke={1.8} />}
                aria-label={t("AI")}
                onMouseDown={event => event.preventDefault()}
                style={{ height: 34, paddingInline: 8, borderRight: "1px solid var(--mantine-color-default-border)" }}
              >
                {t("AI")}
              </Button>
            </Menu.Target>
            <Menu.Dropdown>
              {SELECTION_AI_WISHES.map(wish => (
                <Menu.Item
                  key={wish.id}
                  onMouseDown={event => event.preventDefault()}
                  onClick={() => triggerSelectionWish(wish.id)}
                >
                  {t(wish.label)}
                </Menu.Item>
              ))}
            </Menu.Dropdown>
          </Menu>
        )}
            <ActionIcon.Group>
              {items.map((item, index) => (
                <Tooltip
                  key={index}
                  label={t(item.name)}
                  withArrow
                  withinPortal={false}
                >
                  <ActionIcon
                    key={index}
                    variant="default"
                    size="lg"
                    radius="0"
                    aria-label={t(item.name)}
                    className={clsx({ [classes.active]: item.isActive() })}
                    style={{ border: "none" }}
                    onClick={() =>
                      item.command()
                    }
                  >
                    <item.icon style={{ width: rem(16) }} stroke={2} />
                  </ActionIcon>
                </Tooltip>
              ))}
            </ActionIcon.Group>

        <LinkSelector />
      </div>
    </BubbleMenu>
  );
};
