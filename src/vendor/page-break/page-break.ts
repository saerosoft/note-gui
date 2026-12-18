import { mergeAttributes, Node } from "@tiptap/core";
import { continueAfterInsertedBlock } from "@knowledge/editor/continueAfterInsertedBlock";
import { docmostI18n } from "@knowledge/docmost/i18n";

export interface PageBreakOptions {
  HTMLAttributes: Record<string, any>;
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    pageBreak: {
      setPageBreak: () => ReturnType;
    };
  }
}

export const PageBreak = Node.create<PageBreakOptions>({
  name: "pageBreak",

  group: "block",

  atom: true,

  selectable: true,

  addOptions() {
    return {
      HTMLAttributes: {},
    };
  },

  parseHTML() {
    return [
      {
        tag: `div[data-type="${this.name}"]`,
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(
        { "data-type": this.name, class: "page-break", "data-label": docmostI18n.t("Page break") },
        this.options.HTMLAttributes,
        HTMLAttributes,
      ),
    ];
  },

  addNodeView() {
    return ({ HTMLAttributes }) => {
      const dom = document.createElement("div");
      for (const [name, value] of Object.entries(mergeAttributes({ "data-type": this.name, class: "page-break" }, this.options.HTMLAttributes, HTMLAttributes))) dom.setAttribute(name, String(value));
      // The label follows a live language switch instead of keeping the language the block was drawn in.
      const label = () => dom.setAttribute("data-label", docmostI18n.t("Page break"));
      label();
      docmostI18n.on("languageChanged", label);
      return { dom, ignoreMutation: () => true, destroy: () => docmostI18n.off("languageChanged", label) };
    };
  },

  addCommands() {
    return {
      setPageBreak:
        () =>
        ({ chain }) =>
          chain()
            .insertContent({ type: this.name })
            .command(continueAfterInsertedBlock)
            .focus()
            .run(),
    };
  },
});
