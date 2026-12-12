import { createContext, useContext, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

const PaneActions = createContext<HTMLElement | null>(null);
const PaneSlot = createContext<((element: HTMLDivElement | null) => void) | undefined>(undefined);
const ActiveActions = createContext<HTMLElement | null>(null);
export const WorkspaceHeaderActive = createContext<boolean | undefined>(undefined);

export function PaneActionSlot() {
  return <div className="pane-action-slot" ref={useContext(PaneSlot)} />;
}

export function WorkspaceActions({ children }: { children: ReactNode }) {
  const target = useContext(ActiveActions);
  return target ? createPortal(children, target) : children;
}

const HeaderTarget = createContext<{ target: HTMLElement | null; setTarget: (element: HTMLDivElement | null) => void } | undefined>(
  undefined,
);

/** Feature headers keep their existing actions while occupying one shared instance strip. */
export function WorkspaceHeaderProvider({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const value = useMemo(() => ({ target, setTarget }), [target]);
  const [actions, setActions] = useState<HTMLDivElement | null>(null);
  return (
    <PaneSlot.Provider value={setActions}>
      <PaneActions.Provider value={actions}>
        <HeaderTarget.Provider value={value}>{children}</HeaderTarget.Provider>
      </PaneActions.Provider>
    </PaneSlot.Provider>
  );
}

export function WorkspaceHeaderSlot({ visible = true }: { visible?: boolean }) {
  const context = useContext(HeaderTarget);
  return (
    <div
      className="workspace-instance-bar"
      data-testid="workspace-instance-bar"
      style={{ display: visible ? undefined : 'none' }}
      ref={context?.setTarget}
    />
  );
}

export function WorkspaceHeaderScope({ enabled, target, children }: { enabled: boolean; target: HTMLElement | null; children: ReactNode }) {
  const parent = useContext(HeaderTarget);
  const value = useMemo(() => (enabled ? { target, setTarget: () => {} } : parent), [enabled, parent, target]);
  const actions = useContext(PaneActions);
  return (
    <PaneActions.Provider value={enabled ? null : actions}>
      <HeaderTarget.Provider value={value}>{children}</HeaderTarget.Provider>
    </PaneActions.Provider>
  );
}

export default function WorkspaceHeader({ active = true, children }: { active?: boolean; children: ReactNode }) {
  const context = useContext(HeaderTarget);
  const target = context?.target;
  const actions = useContext(PaneActions);
  const [parking, setParking] = useState<HTMLDivElement | null>(null);
  const [host] = useState(() => {
    const element = document.createElement('div');
    element.className = 'workspace-header-surface';
    return element;
  });
  useLayoutEffect(() => {
    if (target === undefined) return;
    const container = active && target ? target : parking;
    if (container) container.appendChild(host);
    return () => {
      host.remove();
    };
  }, [active, host, parking, target]);
  if (target === undefined) return children;
  return (
    <>
      <div hidden ref={setParking} />
      {createPortal(
        <WorkspaceHeaderActive.Provider value={active}>
          <ActiveActions.Provider value={active ? actions : null}>{children}</ActiveActions.Provider>
        </WorkspaceHeaderActive.Provider>,
        host,
      )}
    </>
  );
}
