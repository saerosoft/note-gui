import { useContext, useId, useState, type ReactNode } from 'react';
import { createStore, Provider } from 'jotai';
import { MantineContext, MantineProvider, Menu, Modal, Popover, Tooltip } from '@mantine/core';
import { I18nextProvider } from 'react-i18next';
import { docmostI18n } from './i18n';

export function DocmostPaneProvider({ children }: { children: ReactNode }) {
  const [store] = useState(createStore);
  const portalId = useId();
  // The pane provider follows the GUI's resolved colour scheme, so node views such as Mermaid render in the host's theme.
  const outerScheme = useContext(MantineContext)?.colorScheme;
  const colorScheme = outerScheme === 'light' || outerScheme === 'dark' ? outerScheme : undefined;
  return <div data-docmost-pane-root={portalId} className="note-gui-pane-root"><Provider store={store}><I18nextProvider i18n={docmostI18n}>
    <MantineProvider theme={{ components: {
      Menu: Menu.extend({ defaultProps: { withinPortal: false, portalProps: { target: `[data-docmost-pane-root="${portalId}"]` } } }),
      Modal: Modal.extend({ defaultProps: { withinPortal: true, portalProps: { target: `[data-docmost-pane-root="${portalId}"]` } } }),
      Popover: Popover.extend({ defaultProps: { withinPortal: false } }),
      Tooltip: Tooltip.extend({ defaultProps: { withinPortal: true, zIndex: 1400 } }),
    } }} forceColorScheme={colorScheme}>{children}</MantineProvider>
  </I18nextProvider></Provider></div>;
}
