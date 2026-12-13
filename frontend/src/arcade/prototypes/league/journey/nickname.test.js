import test from 'node:test';
import assert from 'node:assert/strict';
import { checkNick, normaliseNick } from './nickname.js';

const taken = ['NovaByte', 'لمى', 'RoboTactic', 'روبوتاكتيك'];

test('C37: 3–16 characters, Arabic or English letters, digits and underscore, one script', () => {
  assert.equal(checkNick('Falcon_7').status, 'available');
  assert.equal(checkNick('صقر_٧').status, 'available');
  assert.equal(checkNick('ab').status, 'invalid', 'too short');
  assert.equal(checkNick('a'.repeat(17)).status, 'invalid', 'too long');
  assert.equal(checkNick('Robo Fan').status, 'invalid', 'no spaces');
  assert.equal(checkNick('name!').status, 'invalid', 'no symbols');
  const mixed = checkNick('ليانNawaf');
  assert.equal(mixed.status, 'invalid');
  assert.equal(mixed.checks.oneScript, false);
  assert.equal(mixed.checks.length, true);
  assert.equal(checkNick('   ').status, 'empty');
});

test('uniqueness compares the normalised form: case, digits and Arabic letter variants do not make a new name', () => {
  assert.equal(normaliseNick('NOVA_٧'), 'nova_7');
  assert.equal(normaliseNick('أحمد'), normaliseNick('احمد'));
  assert.equal(checkNick('novabyte', taken).status, 'taken');
  assert.equal(checkNick('لمي', taken).status, 'taken', 'ى and ي look alike, so لمي is لمى');
  assert.equal(checkNick('لمار', taken).status, 'available', 'a really different name is free');
  assert.equal(checkNick('roboTACTIC', taken).status, 'taken', 'reserved names are taken');
  assert.equal(checkNick('Falcon_7', taken).status, 'available');
});
