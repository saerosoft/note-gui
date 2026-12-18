import { FC, useCallback, useEffect, useRef, useState } from "react";
import { BubbleMenu } from "@tiptap/react/menus";
import { useEditorState, type Editor } from "@tiptap/react";
import { useAtom } from "jotai";
import { showLinkMenuAtom } from "@/features/editor/atoms/editor-atoms";
import { LinkEditorPanel } from "@/features/editor/components/link/link-editor-panel";
import { PluginKey, TextSelection } from "@tiptap/pm/state";
import { ActionIcon, Anchor, Group, Paper, Tooltip } from "@mantine/core";
import { IconEdit, IconExternalLink, IconLinkOff } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { safeLinkUrl } from "@knowledge/docmost/safeLinkUrl";

type EditorLinkMenuProps = {
  editor: Editor;
  appendTo: HTMLElement;
};

export const EditorLinkMenu: FC<EditorLinkMenuProps> = ({ editor, appendTo }) => {
  const { t } = useTranslation();
  const [showLinkMenu, setShowLinkMenu] = useAtom(showLinkMenuAtom);
  const [pluginKey] = useState(() => new PluginKey("noteLinkMenu"));
  const showLinkMenuRef = useRef(showLinkMenu);

  const containerRef = useRef<HTMLDivElement>(null);

  const activeLink = useEditorState({
    editor,
    selector: ctx => {
      if (!ctx.editor.isEditable || !ctx.editor.isActive("link") || !ctx.editor.state.selection.empty) return null;
      const href = ctx.editor.getAttributes("link").href;
      return typeof href === "string" ? href : null;
    },
  });
  const safeActiveHref = activeLink ? safeLinkUrl(activeLink) : null;

  useEffect(() => {
    showLinkMenuRef.current = showLinkMenu;
    if (showLinkMenu) {
      editor.commands.focus();
    }
    editor.view.dispatch(editor.state.tr.setMeta(pluginKey, showLinkMenu && editor.isEditable ? "show" : "hide"));
  }, [showLinkMenu, editor, pluginKey]);

  const focusInput = useCallback(() => {
    if (!showLinkMenuRef.current) return;
    requestAnimationFrame(() => {
      containerRef.current
        ?.querySelector<HTMLInputElement>("input")
        ?.focus({ preventScroll: true });
    });
  }, []);

  const onSetLink = useCallback(
    (url: string) => {
      if (editor.state.selection.empty) {
        if (editor.isActive("link")) {
          editor.chain().focus().extendMarkRange("link").setLink({ href: url }).run();
          setShowLinkMenu(false);
          return;
        }
        editor.commands.insertContent({ type: "text", text: url, marks: [{ type: "link", attrs: { href: url } }] });
      }
      editor
        .chain()
        .focus()
        .setLink({
          href: url,
        })
        .command(({ tr }) => {
          tr.setSelection(TextSelection.create(tr.doc, tr.selection.to));
          return true;
        })
        .run();
      setShowLinkMenu(false);
    },
    [editor, setShowLinkMenu],
  );

  useEffect(() => {
    if (!showLinkMenu) return;

    const dismiss = () => {
      setShowLinkMenu(false);
      editor.commands.focus();
      editor.commands.setTextSelection(editor.state.selection.to);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        dismiss();
      }
    };

    const handleMouseDown = (e: MouseEvent) => {
      if (containerRef.current && e.target instanceof Node && !containerRef.current.contains(e.target)) {
        dismiss();
      }
    };

    const pane = editor.view.dom.closest<HTMLElement>(".pane");
    pane?.addEventListener("keydown", handleKeyDown);
    appendTo.addEventListener("mousedown", handleMouseDown);
    return () => {
      pane?.removeEventListener("keydown", handleKeyDown);
      appendTo.removeEventListener("mousedown", handleMouseDown);
    };
  }, [showLinkMenu, setShowLinkMenu, editor, appendTo]);

  return (
    <BubbleMenu
      editor={editor}
      pluginKey={pluginKey}
      appendTo={appendTo}
      shouldShow={({ editor }) => {
        if (!editor.isEditable) return false;
        if (showLinkMenuRef.current) return true;
        return editor.isActive("link") && editor.state.selection.empty;
      }}
      options={{
        placement: "bottom",
        offset: 8,
        onShow: focusInput,
        onHide: () => {
          setShowLinkMenu(false);
        },
      }}
      style={{ zIndex: 44, position: "relative" }}
    >
      {showLinkMenu ? (
        <Paper ref={containerRef} w={320} p="sm" shadow="md" radius={6} withBorder>
          <LinkEditorPanel onSetLink={onSetLink} />
        </Paper>
      ) : activeLink ? (
        <Paper ref={containerRef} px="xs" py={4} shadow="md" radius={6} withBorder>
          <Group gap={6} wrap="nowrap">
            {safeActiveHref ? (
              <Anchor
                href={safeActiveHref}
                target="_blank"
                rel="noopener noreferrer"
                size="xs"
                style={{ display: "inline-flex", alignItems: "center", gap: 4, maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                aria-label={`${t("Open link")}: ${safeActiveHref}`}
              >
                <IconExternalLink size={14} style={{ flexShrink: 0 }} />
                <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{t("Open link")}</span>
              </Anchor>
            ) : null}
            <Tooltip label={t("Edit link")} withArrow withinPortal={false}>
              <ActionIcon variant="subtle" size="sm" aria-label={t("Edit link")} onClick={() => setShowLinkMenu(true)}>
                <IconEdit size={14} />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t("Remove link")} withArrow withinPortal={false}>
              <ActionIcon
                variant="subtle"
                color="red"
                size="sm"
                aria-label={t("Remove link")}
                onClick={() => editor.chain().focus().extendMarkRange("link").unsetLink().run()}
              >
                <IconLinkOff size={14} />
              </ActionIcon>
            </Tooltip>
          </Group>
        </Paper>
      ) : null}
    </BubbleMenu>
  );
};
