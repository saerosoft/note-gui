import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  CommandListProps,
  SlashMenuItemType,
} from "@/features/editor/components/slash-menu/types";
import {
  ActionIcon,
  Group,
  Paper,
  Text,
  UnstyledButton,
  VisuallyHidden,
} from "@mantine/core";
import { IconX } from "@tabler/icons-react";
import classes from "./slash-menu.module.css";
import clsx from "clsx";
import { useTranslation } from "react-i18next";

const CommandList = ({
  items,
  command,
  editor,
  listId,
  phoneSheet = false,
  onDismiss,
}: CommandListProps) => {
  const { t } = useTranslation();
  const [selectedIndex, setSelectedIndex] = useState(0);
  const viewportRef = useRef<HTMLDivElement>(null);
  const [countAnnouncement, setCountAnnouncement] = useState("");
  const [selectionAnnouncement, setSelectionAnnouncement] = useState("");

  const flatItems = useMemo(() => {
    return Object.values(items).flat();
  }, [items]);

  const selectItem = useCallback(
    (index: number) => {
      const item = flatItems[index];
      if (item) {
        command(item);
      }
    },
    [command, flatItems],
  );

  useEffect(() => {
    const navigationKeys = ["ArrowUp", "ArrowDown", "Enter"];
    const onKeyDown = (e: KeyboardEvent) => {
      if (editor.view.hasFocus() && navigationKeys.includes(e.key) && flatItems.length) {
        e.preventDefault();

        if (e.key === "ArrowUp") {
          setSelectedIndex(
            (selectedIndex + flatItems.length - 1) % flatItems.length,
          );
          return true;
        }

        if (e.key === "ArrowDown") {
          setSelectedIndex((selectedIndex + 1) % flatItems.length);
          return true;
        }

        if (e.key === "Enter") {
          selectItem(selectedIndex);
          return true;
        }
        return false;
      }
    };
    const element = editor.view.dom;
    element.addEventListener("keydown", onKeyDown);
    return () => {
      element.removeEventListener("keydown", onKeyDown);
    };
  }, [flatItems, selectedIndex, setSelectedIndex, selectItem, editor]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [flatItems]);

  useEffect(() => {
    if (flatItems.length === 0) {
      setCountAnnouncement("");
      return;
    }
    setCountAnnouncement(
      t("{{count}} command available", { count: flatItems.length }),
    );
  }, [flatItems.length, t]);

  useEffect(() => {
    const item = flatItems[selectedIndex];
    if (!item) {
      setSelectionAnnouncement("");
      return;
    }
    setSelectionAnnouncement(`${t(item.title)}, ${t(item.description)}`);
  }, [selectedIndex, flatItems, t]);

  useEffect(() => {
    viewportRef.current
      ?.querySelector(`[data-item-index="${selectedIndex}"]`)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [selectedIndex]);

  if (phoneSheet) {
    let flatIndex = -1;
    return (
      <div
        className={classes.sheetBackdrop}
        role="dialog"
        aria-modal="false"
        aria-label={t("Insert block")}
        onPointerDown={event => {
          if (event.target === event.currentTarget) {
            event.preventDefault();
            onDismiss?.();
          }
        }}
      >
        <div
          id={listId}
          ref={viewportRef}
          className={classes.sheet}
          role="listbox"
          aria-label={t("Insert block")}
          aria-activedescendant={flatItems.length > 0 ? `${listId}-option-${selectedIndex}` : undefined}
          onMouseDown={event => event.preventDefault()}
        >
          <div className={classes.sheetHandle} />
          <div className={classes.sheetHead}>
            <strong style={{ fontSize: 15 }}>{t("Insert block")}</strong>
            <ActionIcon
              variant="subtle"
              color="gray"
              size="lg"
              aria-label={t("Close")}
              onClick={() => onDismiss?.()}
            >
              <IconX size={18} />
            </ActionIcon>
          </div>
          <VisuallyHidden role="status" aria-live="polite" aria-atomic="true">
            {countAnnouncement}
          </VisuallyHidden>
          {flatItems.length === 0 ? (
            <Text size="sm" c="dimmed" py="sm">{t("No command matches")}</Text>
          ) : (
            Object.entries(items).map(([category, categoryItems]) => (
              <div key={category} className={classes.group} role="group" aria-label={t(category)}>
                <div className={classes.groupHeader}>{t(category)}</div>
                <div className={classes.sheetGrid}>
                  {categoryItems.map((item: SlashMenuItemType) => {
                    flatIndex += 1;
                    const itemIndex = flatIndex;
                    return (
                      <button
                        key={item.title}
                        type="button"
                        data-item-index={itemIndex}
                        id={`${listId}-option-${itemIndex}`}
                        role="option"
                        aria-selected={itemIndex === selectedIndex}
                        className={clsx(classes.sheetItem, itemIndex === selectedIndex && classes.sheetItemSelected)}
                        onClick={() => selectItem(itemIndex)}
                      >
                        <item.icon size={18} />
                        <span>{t(item.title)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  return flatItems.length > 0 ? (
    <Paper
      id={listId}
      shadow="md"
      p="xs"
      withBorder
      role="listbox"
      aria-label={t("Slash commands")}
      aria-activedescendant={`${listId}-option-${selectedIndex}`}
    >
      <VisuallyHidden role="status" aria-live="polite" aria-atomic="true">
        {countAnnouncement}
      </VisuallyHidden>
      <VisuallyHidden role="status" aria-live="polite" aria-atomic="true">
        {selectionAnnouncement}
      </VisuallyHidden>
      <div
        ref={viewportRef}
        className={classes.desktopScroll}
      >
        {(() => {
          let flatIndex = -1;
          return Object.entries(items).map(([category, categoryItems]) => (
          <div key={category} className={classes.group} role="group" aria-label={t(category)}>
            <div className={classes.groupHeader}>
              {t(category)}
            </div>
            {categoryItems.map((item: SlashMenuItemType) => {
              flatIndex += 1;
              const itemIndex = flatIndex;
              return (
              <UnstyledButton
                key={item.title}
                data-item-index={itemIndex}
                id={`${listId}-option-${itemIndex}`}
                role="option"
                aria-selected={itemIndex === selectedIndex}
                onMouseDown={event => event.preventDefault()}
                onClick={() => selectItem(itemIndex)}
                className={clsx(classes.menuBtn, {
                  [classes.selectedItem]: itemIndex === selectedIndex,
                })}
              >
                <Group wrap="nowrap" gap="xs">
                  <ActionIcon variant="default" component="div" aria-hidden="true" size="md">
                    <item.icon size={16} />
                  </ActionIcon>

                  <div style={{ flex: 1, minWidth: 0 }}>
                    <Text size="sm" fw={500} lh={1.3}>
                      {t(item.title)}
                    </Text>

                    <Text c="dimmed" size="xs" lh={1.3} lineClamp={1}>
                      {t(item.description)}
                    </Text>
                  </div>

                </Group>
              </UnstyledButton>
              );
            })}
          </div>
          ));
        })()}
      </div>
    </Paper>
  ) : (
    <Paper id={listId} shadow="md" px="sm" py={8} withBorder role="status">
      <Text size="sm" c="dimmed">{t("No command matches")}</Text>
    </Paper>
  );
};

export default CommandList;
