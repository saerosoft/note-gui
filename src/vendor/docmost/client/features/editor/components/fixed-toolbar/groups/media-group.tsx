import { FC } from "react";
import { ActionIcon, Menu, Tooltip } from "@mantine/core";
import { IconFileTypePdf, IconPaperclip, IconPhoto } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import type { Editor } from "@tiptap/react";

export const MediaGroup: FC<{ editor: Editor }> = ({ editor }) => {
  function pickFile(accept: string) { window.dispatchEvent(new CustomEvent("note-gui-attach-file", { detail: { editor, accept } })); }
  const { t } = useTranslation();

  return (
    <Menu shadow="md" position="top-start" withArrow={false} floatingStrategy="fixed">
      <Menu.Target>
        <Tooltip label={t("Insert media")} withArrow>
          <ActionIcon
            variant="subtle"
            color="dark"
            size="md"
            aria-label={t("Insert media")}
          >
            <IconPhoto size={16} />
          </ActionIcon>
        </Tooltip>
      </Menu.Target>
      <Menu.Dropdown>
          <Menu.Item
            leftSection={<IconPhoto size={16} />}
            onClick={() => pickFile("image/png,image/jpeg,image/webp")}
          >
            {t("Image")}
          </Menu.Item>
        <Menu.Item
          leftSection={<IconFileTypePdf size={16} />}
          onClick={() =>
            pickFile("application/pdf")
          }
        >
          PDF
        </Menu.Item>
          <Menu.Item
            leftSection={<IconPaperclip size={16} />}
            onClick={() =>
              pickFile("")
            }
          >
            {t("Attach file")}
          </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
};
