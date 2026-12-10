import { ActionIcon, Anchor, Box, Group, Text, Tooltip } from '@mantine/core';
import { IconBook2, IconLayoutColumns, IconLayoutSidebar, IconMessages } from '@tabler/icons-react';
import type { MouseEventHandler } from 'react';
import { useTranslation } from 'react-i18next';
import SidebarToggle from '@/components/ui/sidebar-toggle-button';
import { SearchControl, SearchMobileControl } from '@/features/search/components/search-control';
import classes from './app-header.module.css';

export interface AppHeaderProps {
  mobileOpened: boolean;
  desktopOpened: boolean;
  toggleMobile: () => void;
  toggleDesktop: () => void;
  homeHref?: string;
  askHref?: string;
  onNavigate: MouseEventHandler<HTMLAnchorElement>;
  onSearch: () => void;
  searchDisabled: boolean;
  split: boolean;
  onSplit: () => void;
}

export function AppHeader({ mobileOpened, desktopOpened, toggleMobile, toggleDesktop,
  homeHref, askHref, onNavigate, onSearch, searchDisabled, split, onSplit }: AppHeaderProps) {
  const { t } = useTranslation();
  return <Group h="100%" px="md" justify="space-between" wrap="nowrap" gap="sm">
    <Group wrap="nowrap" gap="sm">
      <Tooltip label={t('Page navigation')}>
        <SidebarToggle aria-label={t('Page navigation')} aria-controls="page-navigation" opened={mobileOpened}
          onClick={toggleMobile} hiddenFrom="sm" size="sm"/>
      </Tooltip>
      <Tooltip label={t('Page navigation')}>
        <SidebarToggle aria-label={t('Page navigation')} aria-controls="page-navigation" opened={desktopOpened}
          onClick={toggleDesktop} visibleFrom="sm" size="sm"/>
      </Tooltip>
      <Anchor component={homeHref ? 'a' : 'span'} href={homeHref} c="inherit" underline="never" onClick={homeHref ? onNavigate : undefined} aria-label={t('Knowledge Engine home')}>
        <Box hiddenFrom="sm"><IconBook2 size={20} stroke={1.7}/></Box>
        <Text component="span" size="lg" fw={600} visibleFrom="sm">Knowledge Engine</Text>
      </Anchor>
      {homeHref && <a href={homeHref} className={classes.link + ' desktop-home-link'} onClick={onNavigate}>{t('Home')}</a>}
    </Group>
    <Group visibleFrom="md"><SearchControl aria-label={t('Search notes')} disabled={searchDisabled} onClick={onSearch}/></Group>
    <Group gap="sm" wrap="nowrap">
      <Group hiddenFrom="md"><SearchMobileControl onSearch={onSearch} disabled={searchDisabled}/></Group>
      {askHref && <Tooltip label={t('AI chat')}><ActionIcon component="a" href={askHref} onClick={onNavigate}
        aria-label={t('AI chat')} variant="subtle" color="gray" size="sm"><IconMessages size={20}/></ActionIcon></Tooltip>}
      <Tooltip label={split ? t('Single pane') : t('Two panes')}>
        <ActionIcon variant="subtle" color="gray" size="sm" onClick={onSplit}
          aria-label={split ? t('Single pane') : t('Two panes')} aria-pressed={split}>
          {split ? <IconLayoutSidebar size={20}/> : <IconLayoutColumns size={20}/>}
        </ActionIcon>
      </Tooltip>
    </Group>
  </Group>;
}
