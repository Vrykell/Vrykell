import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { t } from '@i18n';
import { clampMenuPosition } from '@ui/menus/menuPosition';
import { ClockSmall, FileTextSmall, FolderSmall, Terminal } from '@ui/icons';
import './TerminalSuggestionMenu.css';
import type { TerminalSuggestionMenuState } from '../hooks/useTerminalSuggestions';

type Anchor = Pick<DOMRectReadOnly, 'left' | 'top' | 'bottom'> & { layout: Element };

function SuggestionList({ menu, anchor, above }: { menu: TerminalSuggestionMenuState; anchor: () => Anchor | undefined; above: boolean }) {
  const list = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number }>();
  useLayoutEffect(() => {
    const place = () => {
      const rect = anchor();
      const node = list.current;
      if (!rect || !node) {
        setPosition(undefined);
        return;
      }
      const width = node.offsetWidth;
      const roomAbove = rect.top - 14;
      const roomBelow = window.innerHeight - rect.bottom - 14;
      const up = above || (node.scrollHeight > roomBelow && roomAbove > roomBelow);
      node.style.maxHeight = `min(148px, 35vh, ${Math.max(34, up ? roomAbove : roomBelow)}px)`;
      const height = node.offsetHeight;
      const top = up ? rect.top - height - 6 : rect.bottom + 6;
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      const next = clampMenuPosition({ left: rect.left, top }, { width, height }, viewport);
      setPosition((previous) => (previous?.left === next.left && previous.top === next.top ? previous : next));
    };
    place();
    const observer = new ResizeObserver(place);
    const owner = anchor()?.layout;
    if (owner) observer.observe(owner);
    if (list.current) observer.observe(list.current);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [above, anchor, menu.options.length]);
  useLayoutEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [menu.index, menu.options.length]);

  return createPortal(
    <div
      ref={list}
      id={menu.id}
      className="workspace-floating directory-picker directory-picker-list terminal-suggestion-menu"
      role="listbox"
      aria-label={t('Command suggestions')}
      style={{ position: 'fixed', zIndex: 10000, visibility: position ? undefined : 'hidden', ...position }}>
      {menu.options.map((candidate, index) => {
        const source = menu.source(candidate);
        const Icon =
          source === 'builtin' ? ClockSmall : source === 'path' ? (/[\\/]$/.test(candidate.text) ? FolderSmall : FileTextSmall) : Terminal;
        const match = candidate.text.startsWith(menu.prefix) ? menu.prefix : '';
        return (
          <button
            key={candidate.text}
            id={`${menu.id}-${index}`}
            type="button"
            role="option"
            aria-label={candidate.text}
            aria-selected={index === menu.index}
            className="workspace-floating-row"
            tabIndex={-1}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => menu.accept(index)}>
            <Icon size={16} color={index === menu.index ? 'var(--text-primary)' : 'var(--text-secondary)'} aria-hidden />
            <span data-tip-overflow="">
              {match && <strong>{match}</strong>}
              {candidate.text.slice(match.length)}
            </span>
            {index === menu.index && <kbd aria-hidden>Tab</kbd>}
          </button>
        );
      })}
    </div>,
    document.body,
  );
}

export default function TerminalSuggestionMenu({
  menu,
  anchor,
  above = false,
}: {
  menu: TerminalSuggestionMenuState;
  anchor: () => Anchor | undefined;
  above?: boolean;
}) {
  return menu.active ? <SuggestionList menu={menu} anchor={anchor} above={above} /> : null;
}
