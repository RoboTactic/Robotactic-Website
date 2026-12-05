import test from 'node:test';
import assert from 'node:assert/strict';
import { focusTarget, toggleOpen } from './accordionRules.js';

test('nothing is open at first; opening one question, then another, leaves only the second open', () => {
  let open = null;
  open = toggleOpen(open, 'faq-1');
  assert.equal(open, 'faq-1');
  open = toggleOpen(open, 'faq-2');
  assert.equal(open, 'faq-2');
});

test('choosing the open question closes it', () => {
  assert.equal(toggleOpen('faq-2', 'faq-2'), null);
  assert.equal(toggleOpen(null, 'faq-2'), 'faq-2');
});

test('arrow keys move between questions and wrap; Home and End jump to the ends', () => {
  assert.equal(focusTarget('ArrowDown', 0, 3), 1);
  assert.equal(focusTarget('ArrowDown', 2, 3), 0);
  assert.equal(focusTarget('ArrowUp', 0, 3), 2);
  assert.equal(focusTarget('ArrowUp', 2, 3), 1);
  assert.equal(focusTarget('Home', 2, 3), 0);
  assert.equal(focusTarget('End', 0, 3), 2);
});

test('other keys, and keys pressed outside a question button, are left alone', () => {
  assert.equal(focusTarget('Enter', 0, 3), -1);
  assert.equal(focusTarget('Tab', 1, 3), -1);
  assert.equal(focusTarget('ArrowDown', -1, 3), -1);
  assert.equal(focusTarget('ArrowDown', 0, 0), -1);
});
