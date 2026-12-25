import { ActionIcon, Box, Group, Title, Tooltip } from "@mantine/core";
import { IconX } from "@tabler/icons-react";
import { type ReactNode } from "react";
import { useTranslation } from "react-i18next";

interface Props { title: string; closeLabel: string; panel?: string; onClose: () => void; children: ReactNode }

export default function Aside({ title, closeLabel, panel, onClose, children }: Props) {
  const { t } = useTranslation();
  return <Box className="note-aside-root" data-panel={panel || undefined} style={{ height: "100%", display: "flex", flexDirection: "column" }}>
    <Group justify="space-between" wrap="nowrap" className="note-aside-head" data-bare={!title || undefined}>
      <Title order={2} size="h6" fw={500}>{title}</Title>
      <Tooltip label={t("Close")} withArrow><ActionIcon variant="subtle" color="gray" className="note-aside-close" onClick={onClose} aria-label={closeLabel}><IconX size={18}/></ActionIcon></Tooltip>
    </Group>
    <div className="note-aside-body">{children}</div>
  </Box>;
}
