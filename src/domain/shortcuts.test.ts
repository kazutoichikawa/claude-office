/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SHORTCUTS, matches, readShortcuts, released, shortcutError, shortcutText, toShortcut } from '@/domain/shortcuts';

const press = (key: string, code: string, mods: Partial<Record<'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey', boolean>> = {}) => ({
  key, code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods,
});
const ctrl = { ctrlKey: true };
const { next, prev, sessions, tasks, newTask } = DEFAULT_SHORTCUTS;

test('matches: はじめのキー。] [ は配列によらず文字で、数字は位置で見分ける', () => {
  assert.ok(matches(next, press(']', 'BracketRight', ctrl)));
  assert.ok(matches(next, press(']', 'Backslash', ctrl))); // JIS
  assert.ok(matches(next, press('\u001d', 'Backslash', ctrl)));
  assert.ok(matches(prev, press('[', 'BracketRight', ctrl))); // JIS
  assert.ok(!matches(prev, press('Escape', 'Escape', ctrl)));
  assert.ok(matches(sessions, press('1', 'Digit1', ctrl)));
  assert.ok(matches(tasks, press('\u0000', 'Digit2', ctrl)));
  assert.ok(matches(tasks, press('2', '', ctrl)));
  assert.ok(matches(newTask, press(';', 'Semicolon', ctrl)));
  assert.ok(!matches(newTask, press(';', 'Semicolon')));
  assert.ok(!matches(next, press(']', 'BracketRight')));
  for (const mod of ['metaKey', 'altKey', 'shiftKey']) assert.ok(!matches(sessions, press('1', 'Digit1', { ...ctrl, [mod]: true })));
});

test('toShortcut: option で文字が変わっても、キーの名前で覚えて見分ける', () => {
  const s = toShortcut(press('∆', 'KeyJ', { altKey: true }));
  assert.ok(s);
  assert.equal(shortcutText(s), 'option + J');
  assert.ok(matches(s, press('∆', 'KeyJ', { altKey: true })));
  assert.ok(!matches(s, press('˚', 'KeyK', { altKey: true })));
  assert.equal(toShortcut(press('Control', 'ControlLeft', ctrl)), null);
  assert.equal(toShortcut(press('\u001d', 'Backslash', ctrl))?.key, ']');
  assert.equal(shortcutText(DEFAULT_SHORTCUTS.office), 'option + スペース');
});

test('released: 押したままの修飾キーを離したら true。shift は見ない', () => {
  assert.ok(released(next, press('Control', 'ControlLeft')));
  assert.ok(!released(next, press(']', 'BracketRight', ctrl)));
  assert.ok(!released({ ...next, shift: true }, press('Shift', 'ShiftLeft', ctrl)));
});

test('shortcutError: 修飾キーなし・メニューのキー・ほかと同じキーは使えない', () => {
  const of = (key: string, code: string, mods = {}) => {
    const s = toShortcut(press(key, code, mods));
    assert.ok(s);
    return s;
  };
  const error = (...a: Parameters<typeof of>) => shortcutError('tasks', of(...a), DEFAULT_SHORTCUTS);
  assert.match(error('j', 'KeyJ') ?? '', /一緒に/);
  assert.match(error('J', 'KeyJ', { shiftKey: true }) ?? '', /一緒に/);
  assert.match(error('q', 'KeyQ', { metaKey: true }) ?? '', /メニュー/);
  assert.match(error(']', 'Backslash', ctrl) ?? '', /一覧で下/);
  assert.equal(error('2', 'Digit2', ctrl), null); // いまの自分のキー
  assert.equal(error('F5', 'F5'), null);
  assert.match(shortcutError('next', of('F5', 'F5'), DEFAULT_SHORTCUTS) ?? '', /離したとき/);
});

test('readShortcuts: 保存した分だけ替え、壊れたものははじめのキー', () => {
  const j = { key: 'J', code: 'KeyJ', ctrl: false, alt: true, shift: false, meta: false };
  const read = readShortcuts({ next: j, prev: { key: 3 }, tasks: null, other: j });
  assert.deepEqual(read, { ...DEFAULT_SHORTCUTS, next: j });
  assert.deepEqual(readShortcuts(null), DEFAULT_SHORTCUTS);
});
