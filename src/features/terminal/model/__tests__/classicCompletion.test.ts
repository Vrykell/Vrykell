import { Terminal } from '@xterm/xterm';
import { expect, it } from 'vitest';
import { classicCompletionInput, readClassicPromptLine, trackClassicPrompt, type ClassicPromptLine } from '../classicCompletion';

it('tracks echoed input across native key records and yields after submission', async () => {
  const term = new Terminal({ vtExtensions: { win32InputMode: true } });
  Object.defineProperty(term, 'textarea', { value: document.activeElement });
  let line: ClassicPromptLine | null = null;
  const tracker = trackClassicPrompt(
    term,
    (current) => {
      line = current;
    },
    () => true,
  );
  const write = (data: string) => new Promise<void>((resolve) => term.write(data, resolve));
  try {
    await write('\x1b[?9001h$ \x1b]133;B\x07');
    tracker.input('\x1b[I');
    tracker.input('\x1b[71;34;103;1;0;1_');
    tracker.input('\x1b[71;34;103;0;0;1_');
    await write('g');
    expect(line).toMatchObject({ text: 'g' });
    const origin = tracker.snapshot();
    expect(origin).toEqual({ rowOffset: 0, column: 2 });
    tracker.restore(origin!);
    tracker.input('i');
    await write('i');
    expect(line).toMatchObject({ text: 'gi' });
    tracker.input('\x1b[13;28;13;1;0;1_');
    tracker.input('\x1b[71;34;103;1;0;1_');
    await write('g');
    expect(line).toBeNull();
    expect(tracker.snapshot()).toBeUndefined();
  } finally {
    tracker.dispose();
    term.dispose();
  }
});

it('reads the shell input through wrapped rows without including the prompt', async () => {
  const terminal = new Terminal({ cols: 10, rows: 6 });
  const write = (text: string) => new Promise<void>((resolve) => terminal.write(text, resolve));
  try {
    await write('λ $ ');
    const marker = terminal.registerMarker(0)!;
    await write('git status');
    expect(readClassicPromptLine(terminal, marker, 4)?.text).toBe('git status');
    await write('\r\ncontinuation');
    expect(readClassicPromptLine(terminal, marker, 4)).toBeUndefined();
    await write('\x1b[?1049h');
    expect(readClassicPromptLine(terminal, marker, 4)).toBeUndefined();
  } finally {
    terminal.dispose();
  }
});

it('sends only the text edit and rejects input that could submit a command', () => {
  expect(classicCompletionInput('git sta', { text: 'git status', cursor: 10 })).toBe('tus');
  expect(classicCompletionInput('git g', { text: 'git log', cursor: 7 })).toBe('\x7flog');
  expect(classicCompletionInput('git', { text: 'git\n', cursor: 4 })).toBeUndefined();
  expect(classicCompletionInput('git', { text: 'git\x1b[A', cursor: 6 })).toBeUndefined();
  expect(classicCompletionInput('git λ', { text: 'git log', cursor: 7 })).toBeUndefined();
  expect(classicCompletionInput('git', { text: 'git log', cursor: 3 })).toBeUndefined();
});
