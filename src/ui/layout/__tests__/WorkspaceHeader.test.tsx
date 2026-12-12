import { memo, useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ListReorderPreview, useListReorder } from '@ui/layout/listReorder';
import WorkspaceHeader, {
  PaneActionSlot,
  WorkspaceActions,
  WorkspaceHeaderProvider,
  WorkspaceHeaderSlot,
} from '@ui/layout/WorkspaceHeader';

it('switches the held preview with the header before another pointer move', () => {
  const view = (selected: string) => (
    <WorkspaceHeaderProvider>
      <WorkspaceHeaderSlot />
      {['one', 'two'].map((id) => (
        <WorkspaceHeader key={id} active={selected === id}>
          <ListReorderPreview listId="tabs">{() => <span data-testid="held">{id}</span>}</ListReorderPreview>
        </WorkspaceHeader>
      ))}
    </WorkspaceHeaderProvider>
  );
  const { rerender } = render(view('one'));
  act(() => useListReorder.getState().start({ listId: 'tabs', id: 'one', kind: 'tab' }, { x: 10, y: 10 }));
  expect(screen.getByTestId('held')).toHaveTextContent('one');
  rerender(view('two'));
  expect(screen.getByTestId('held')).toHaveTextContent('two');
  act(() => useListReorder.getState().end());
});

it('routes only active tools into the focused pane and restores them on unsplit', () => {
  function View({ focus }: { focus: string }) {
    return (
      <WorkspaceHeaderProvider>
        <WorkspaceHeaderSlot />
        <WorkspaceHeader>
          <button>Tab</button>
          <WorkspaceActions>
            <button>Search</button>
          </WorkspaceActions>
        </WorkspaceHeader>
        <WorkspaceHeader active={false}>
          <WorkspaceActions>
            <button>Hidden</button>
          </WorkspaceActions>
        </WorkspaceHeader>
        {['left', 'right'].map((id) => (
          <div key={id} data-testid={id}>
            {focus === id && <PaneActionSlot />}
          </div>
        ))}
      </WorkspaceHeaderProvider>
    );
  }
  const view = render(<View focus="left" />);
  const strip = screen.getByTestId('workspace-instance-bar');
  for (const focus of ['left', 'right', '']) {
    view.rerender(<View focus={focus} />);
    expect(strip).toContainElement(screen.getByText('Tab'));
    expect(focus ? screen.getByTestId(focus) : strip).toContainElement(screen.getByText('Search'));
    expect(screen.getByText('Hidden')).not.toBeVisible();
  }
});

it('keeps header consumers stable while their parent resizes', () => {
  const renderHeader = vi.fn();
  const Header = memo(function Header() {
    renderHeader();
    return (
      <WorkspaceHeader>
        <button>Header action</button>
      </WorkspaceHeader>
    );
  });
  function Layout() {
    const [width, setWidth] = useState(200);
    return (
      <WorkspaceHeaderProvider>
        <button onClick={() => setWidth((value) => value + 10)}>Resize</button>
        <div style={{ width }}>
          <WorkspaceHeaderSlot />
          <Header />
        </div>
      </WorkspaceHeaderProvider>
    );
  }
  render(<Layout />);
  const before = renderHeader.mock.calls.length;
  for (let index = 0; index < 10; index += 1) fireEvent.click(screen.getByText('Resize'));
  expect(renderHeader).toHaveBeenCalledTimes(before);
  expect(screen.getByText('Header action')).toBeVisible();
  expect(document.querySelector('.workspace-instance-bar')).toContainElement(screen.getByText('Header action'));
});
