import { getPaneTerminal } from './terminalClipboard';
import { terminalInputModes } from '../model/terminalInput';
import { terminalDebug } from './terminalDebug';

/** Restore shell input after a remote menu leaves tracking modes enabled, retaining the screen. */
export function resetTerminalInputModes(paneId: string): void {
  const term = getPaneTerminal(paneId);
  if (!term) return;
  const buffer = term.buffer.active.type;
  terminalDebug('terminal-input-modes-reset', { paneId, buffer, ...terminalInputModes(term) });
  // Alternate-screen programs own the mouse protocol. Clearing it turns wheel events into cursor keys.
  const modes = buffer === 'alternate' ? '1;66;1004' : '1;9;66;1000;1002;1003;1004;1005;1006;1015;1016';
  term.write('\x1b[?' + modes + 'l\x1b>', () => {
    if (getPaneTerminal(paneId) !== term) return;
    terminalDebug('terminal-input-modes-restored', { paneId, ...terminalInputModes(term) });
    term.focus();
  });
}
