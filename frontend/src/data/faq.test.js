import test from 'node:test';
import assert from 'node:assert/strict';
import { faqGroups, faqs, groupFaqs } from './faq.js';

const pair = (value) => Array.isArray(value) && value.length === 2 && value.every((s) => typeof s === 'string' && s.trim());

test('every approved question is shown exactly once, with both languages', () => {
  const shown = groupFaqs().flatMap((group) => group.faqs.map((faq) => faq.id));
  assert.deepEqual([...shown].sort(), faqs.map((faq) => faq.id).sort());
  assert.equal(new Set(shown).size, faqs.length);
  for (const faq of faqs) assert.ok(pair(faq.question) && pair(faq.answer), faq.id);
});

test('groups have bilingual titles, name only real questions, and no "Other" group is needed', () => {
  const ids = new Set(faqs.map((faq) => faq.id));
  for (const group of faqGroups) {
    assert.ok(pair(group.title), group.id);
    assert.ok(group.items.length > 0, group.id);
    for (const id of group.items) assert.ok(ids.has(id), `${group.id} lists ${id}`);
  }
  assert.deepEqual(groupFaqs().map((group) => group.id), faqGroups.map((group) => group.id));
});

test('grouping keeps the listed order and returns the question records themselves', () => {
  const [registration] = groupFaqs();
  assert.deepEqual(registration.faqs.map((faq) => faq.id), faqGroups[0].items);
  assert.equal(registration.faqs[0], faqs.find((faq) => faq.id === faqGroups[0].items[0]));
});

test('an ungrouped question is kept in a final group; duplicates, unknown ids and empty groups are dropped', () => {
  const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  const groups = [
    { id: 'one', title: ['١', 'One'], items: ['b', 'missing'] },
    { id: 'two', title: ['٢', 'Two'], items: ['b'] },
  ];
  const grouped = groupFaqs(items, groups);
  assert.deepEqual(grouped.map((group) => [group.id, group.faqs.map((faq) => faq.id)]), [['one', ['b']], ['other', ['a', 'c']]]);
  assert.ok(pair(grouped[1].title));
});
