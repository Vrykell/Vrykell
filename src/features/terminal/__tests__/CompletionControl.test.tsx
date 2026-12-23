import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import CompletionControl from '@features/terminal/components/CompletionControl';
import { useAgentSettings } from '@features/agent';

describe('CompletionControl', () => {
  const settingsSnapshot = useAgentSettings.getState();

  afterEach(() => {
    cleanup();
    useAgentSettings.setState(settingsSnapshot, true);
  });

  it('opens a wider menu with a command completion switch', () => {
    const onReturnFocus = vi.fn();
    render(<CompletionControl onReturnFocus={onReturnFocus} />);
    fireEvent.click(screen.getByRole('button', { name: '补全快捷键' }));

    const menu = screen.getByRole('menu', { name: '补全快捷键' });
    expect(menu.parentElement?.style.width).toBe('240px');
    const toggle = screen.getByRole('switch', { name: '命令自动补全' });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    expect(menu.querySelector('.completion-enable-row')).toContainElement(toggle);

    fireEvent.click(toggle);
    expect(useAgentSettings.getState().global.completeEnabled).toBe(false);
    expect(onReturnFocus).toHaveBeenCalledOnce();
  });

  it('reflects a disabled completion setting in the switch', () => {
    useAgentSettings.setState((state) => ({ global: { ...state.global, completeEnabled: false } }));
    render(<CompletionControl onReturnFocus={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '补全快捷键' }));

    expect(screen.getByRole('switch', { name: '命令自动补全' })).toHaveAttribute('aria-checked', 'false');
  });
});
