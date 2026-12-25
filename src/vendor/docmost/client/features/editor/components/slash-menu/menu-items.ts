import { IconBlockquote, IconBrush, IconChartDots, IconCheckbox, IconCode, IconH1, IconH2, IconH3, IconInfoCircle, IconList, IconListNumbers, IconMenu4, IconPageBreak, IconPaperclip, IconMath, IconMathFunction, IconSitemap, IconTable, IconTypography } from "@tabler/icons-react";
import type { CommandProps, SlashMenuGroupedItemsType } from "./types";
import { docmostI18n as i18n } from "@knowledge/docmost/i18n";
import { insertAndOpen } from "@knowledge/docmost/diagramOpenRequest";

const CommandGroups: SlashMenuGroupedItemsType = {
  "Text & lists": [
    {
      title: "Text",
      description: "Just start typing with plain text.",
      group: "Text & lists",
      searchTerms: ["p", "paragraph"],
      icon: IconTypography,
      command: ({ editor, range }: CommandProps) => {
        editor
          .chain()
          .focus()
          .deleteRange(range)
          .toggleNode("paragraph", "paragraph")
          .run();
      },
    },
    {
      title: "Heading 1",
      description: "Big section heading.",
      group: "Text & lists",
      searchTerms: ["title", "big", "large"],
      icon: IconH1,
      command: ({ editor, range }: CommandProps) => {
        editor
          .chain()
          .focus()
          .deleteRange(range)
          .setNode("heading", { level: 1 })
          .run();
      },
    },
    {
      title: "Heading 2",
      description: "Medium section heading.",
      group: "Text & lists",
      searchTerms: ["subtitle", "medium"],
      icon: IconH2,
      command: ({ editor, range }: CommandProps) => {
        editor
          .chain()
          .focus()
          .deleteRange(range)
          .setNode("heading", { level: 2 })
          .run();
      },
    },
    {
      title: "Heading 3",
      description: "Small section heading.",
      group: "Text & lists",
      searchTerms: ["subtitle", "small"],
      icon: IconH3,
      command: ({ editor, range }: CommandProps) => {
        editor
          .chain()
          .focus()
          .deleteRange(range)
          .setNode("heading", { level: 3 })
          .run();
      },
    },
    {
      title: "To-do list",
      description: "Track tasks with a to-do list.",
      group: "Text & lists",
      searchTerms: ["todo", "task", "list", "check", "checkbox"],
      icon: IconCheckbox,
      command: ({ editor, range }: CommandProps) => {
        editor.chain().focus().deleteRange(range).toggleTaskList().run();
      },
    },
    {
      title: "Bullet list",
      description: "Create a simple bullet list.",
      group: "Text & lists",
      searchTerms: ["unordered", "point", "list"],
      icon: IconList,
      command: ({ editor, range }: CommandProps) => {
        editor.chain().focus().deleteRange(range).toggleBulletList().run();
      },
    },
    {
      title: "Numbered list",
      description: "Create a list with numbering.",
      group: "Text & lists",
      searchTerms: ["numbered", "ordered", "list", "ol"],
      icon: IconListNumbers,
      command: ({ editor, range }: CommandProps) => {
        editor.chain().focus().deleteRange(range).toggleOrderedList().run();
      },
    },
  ],
  "Blocks": [
    {
      title: "Quote",
      description: "Create block quote.",
      group: "Blocks",
      searchTerms: ["blockquote", "quotes"],
      icon: IconBlockquote,
      command: ({ editor, range }: CommandProps) =>
        editor.chain().focus().deleteRange(range).toggleBlockquote().run(),
    },
    {
      title: "Callout",
      description: "Insert callout notice.",
      group: "Blocks",
      searchTerms: [
        "callout",
        "notice",
        "panel",
        "info",
        "warning",
        "success",
        "error",
        "danger",
      ],
      icon: IconInfoCircle,
      command: ({ editor, range }: CommandProps) =>
        editor.chain().focus().deleteRange(range).toggleCallout().run(),
    },
    {
      title: "Code block",
      description: "Insert code snippet.",
      group: "Blocks",
      searchTerms: ["code", "codeblock"],
      icon: IconCode,
      command: ({ editor, range }: CommandProps) =>
        editor.chain().focus().deleteRange(range).toggleCodeBlock().run(),
    },
    {
      title: "Table",
      description: "Insert a table.",
      group: "Blocks",
      searchTerms: ["table", "rows", "columns"],
      icon: IconTable,
      command: ({ editor, range }: CommandProps) =>
        editor
          .chain()
          .focus()
          .deleteRange(range)
          .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
          .run(),
    },
    {
      title: "Divider",
      description: "Insert horizontal rule divider",
      group: "Blocks",
      searchTerms: ["horizontal rule", "hr"],
      icon: IconMenu4,
      command: ({ editor, range }: CommandProps) =>
        editor.chain().focus().deleteRange(range).setHorizontalRule().run(),
    },
    {
      title: "Page break",
      description: "Insert a page break for printing.",
      group: "Blocks",
      searchTerms: ["page", "break", "pagebreak", "print"],
      icon: IconPageBreak,
      command: ({ editor, range }: CommandProps) =>
        editor.chain().focus().deleteRange(range).setPageBreak().run(),
    },
  ],
  "Diagrams, formulas & files": [
    {
      title: "Mermaid diagram",
      description: "Insert a Mermaid flowchart, sequence, or ER diagram.",
      group: "Diagrams, formulas & files",
      searchTerms: ["mermaid", "diagram", "flowchart", "sequence", "chart", "머메이드", "다이어그램", "차트"],
      icon: IconChartDots,
      command: ({ editor, range }: CommandProps) =>
        insertAndOpen(editor, "mermaid", range),
    },
    {
      title: "Excalidraw drawing",
      description: "Insert an interactive hand-drawn Excalidraw canvas.",
      group: "Diagrams, formulas & files",
      searchTerms: ["excalidraw", "drawing", "sketch", "whiteboard", "드로잉", "스케치", "화이트보드", "그림"],
      icon: IconBrush,
      command: ({ editor, range }: CommandProps) =>
        insertAndOpen(editor, "excalidraw", range),
    },
    {
      title: "Draw.io diagram",
      description: "Insert a Draw.io architecture or technical diagram.",
      group: "Diagrams, formulas & files",
      searchTerms: ["drawio", "draw.io", "diagram", "architecture", "드로우", "아키텍처", "도식"],
      icon: IconSitemap,
      command: ({ editor, range }: CommandProps) =>
        insertAndOpen(editor, "drawio", range),
    },
    {
      title: "Formula",
      description: "Insert a formula on a line of its own.",
      group: "Diagrams, formulas & files",
      searchTerms: ["formula", "math", "equation", "latex", "katex", "수식", "공식"],
      icon: IconMath,
      command: ({ editor, range }: CommandProps) => insertAndOpen(editor, "blockMath", range),
    },
    {
      title: "Inline formula",
      description: "Insert a formula into the sentence.",
      group: "Diagrams, formulas & files",
      searchTerms: ["formula", "math", "equation", "latex", "katex", "수식", "공식"],
      icon: IconMathFunction,
      command: ({ editor, range }: CommandProps) => insertAndOpen(editor, "inlineMath", range),
    },
    {
      title: "Attach file",
      description: "Upload and embed a file or image inline in this note.",
      group: "Diagrams, formulas & files",
      searchTerms: ["file", "attachment", "upload", "pdf", "docx", "image", "파일", "첨부", "업로드"],
      icon: IconPaperclip,
      command: ({ editor, range }: CommandProps) => {
        editor.chain().focus().deleteRange(range).run();
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("note-gui-attach-file", { detail: { editor } }));
        }
      },
    },
  ],
};

export const getSuggestionItems = ({
  query,
  excludeItems,
}: {
  query: string;
  excludeItems?: Set<string>;
}): SlashMenuGroupedItemsType => {
  const search = query.toLowerCase();
  const filteredGroups: SlashMenuGroupedItemsType = {};

  const fuzzyMatch = (query: string, target: string) => {
    let queryIndex = 0;
    target = target.toLowerCase();
    for (const char of target) {
      if (query[queryIndex] === char) queryIndex++;
      if (queryIndex === query.length) return true;
    }
    return false;
  };

  for (const [group, items] of Object.entries(CommandGroups)) {
    const filteredItems = items.filter((item) => {
      if (excludeItems?.has(item.title)) return false;
      const translatedTitle = i18n.t(item.title);
      const translatedDescription = i18n.t(item.description);
      return (
        fuzzyMatch(search, item.title) ||
        fuzzyMatch(search, translatedTitle) ||
        item.description.toLowerCase().includes(search) ||
        translatedDescription.toLowerCase().includes(search) ||
        (item.searchTerms &&
          item.searchTerms.some(
            (term: string) =>
              term.includes(search) ||
              i18n.t(term).toLowerCase().includes(search),
          ))
      );
    });

    if (filteredItems.length) {
      filteredGroups[group] = filteredItems.sort((a, b) => {
        const aTitle =
          a.title.toLowerCase().includes(search) ||
          i18n.t(a.title).toLowerCase().includes(search)
            ? 0
            : 1;
        const bTitle =
          b.title.toLowerCase().includes(search) ||
          i18n.t(b.title).toLowerCase().includes(search)
            ? 0
            : 1;
        return aTitle - bTitle;
      });
    }
  }

  return filteredGroups;
};

export default getSuggestionItems;
