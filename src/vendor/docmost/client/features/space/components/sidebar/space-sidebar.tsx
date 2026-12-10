import { Group, SegmentedControl, Text, UnstyledButton } from '@mantine/core';
import { IconHome, IconMessages, IconSearch, IconSettings } from '@tabler/icons-react';
import type { MouseEventHandler, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { SwitchSpace } from './switch-space';
import classes from './space-sidebar.module.css';
import layout from '@knowledge/docmost/HostLayout.module.css';

interface Props {
  spaces: { id: string; name: string }[];
  spaceId: string | null;
  onSpaceChange: (id: string) => void;
  overviewHref?: string;
  askHref?: string;
  settingsHref?: string;
  sourceHref: string;
  onNavigate: MouseEventHandler<HTMLAnchorElement>;
  onSearch: () => void;
  split: boolean;
  target: string;
  onTargetChange: (target: string) => void;
  children: ReactNode;
}
export function SpaceSidebar({ spaces, spaceId, onSpaceChange, overviewHref, askHref, settingsHref,
  sourceHref, onNavigate, onSearch, split, target, onTargetChange, children }: Props) {
  const { t } = useTranslation();
  return <div className={classes.navbar}>
    <div className={classes.section + ' ' + classes.spaceSection}>
      <Group gap={4} wrap="nowrap" justify="space-between" style={{ width: '100%' }}>
        <SwitchSpace spaces={spaces} value={spaceId} onChange={onSpaceChange}/>
      </Group>
    </div>
    <div className={classes.section}>
      <div className={classes.menuItems}>
        {overviewHref && <UnstyledButton component="a" href={overviewHref} onClick={onNavigate} className={classes.menu}>
          <div className={classes.menuItemInner}><IconHome size={18} className={classes.menuItemIcon} stroke={2}/><span>{t('Overview')}</span></div>
        </UnstyledButton>}
        <UnstyledButton className={classes.menu} onClick={onSearch} disabled={!spaceId}>
          <div className={classes.menuItemInner}><IconSearch size={18} className={classes.menuItemIcon} stroke={2}/><span>{t('Search')}</span></div>
        </UnstyledButton>
        {askHref && <UnstyledButton component="a" href={askHref} onClick={onNavigate} className={classes.menu}>
          <div className={classes.menuItemInner}><IconMessages size={18} className={classes.menuItemIcon} stroke={2}/><span>{t('AI chat')}</span></div>
        </UnstyledButton>}
        {settingsHref && <UnstyledButton component="a" href={settingsHref} onClick={onNavigate} className={classes.menu}>
          <div className={classes.menuItemInner}><IconSettings size={18} className={classes.menuItemIcon} stroke={2}/><span>{t('Space configuration')}</span></div>
        </UnstyledButton>}
      </div>
    </div>
    {split && <div className={layout.paneTarget}>
      <Text size="xs" c="dimmed" mb={4}>{t('Pane to open notes in')}</Text>
      <SegmentedControl size="xs" fullWidth aria-label={t('Pane to open notes in')} value={target}
        onChange={onTargetChange} data={[{ value: 'left', label: t('Left pane') }, { value: 'right', label: t('Right pane') }]}/>
    </div>}
    <div className={`${classes.section} ${classes.sectionPages} ${layout.sectionPages}`}><div className={`${classes.pages} ${layout.pages}`}>{children}</div></div>
    <div className={classes.footer}>
      <Text size="xs" c="dimmed"><a href={sourceHref} target="_blank" rel="noreferrer" style={{ color: 'inherit', textDecoration: 'none' }}>{t('Source · AGPL')}</a></Text>
    </div>
  </div>;
}
