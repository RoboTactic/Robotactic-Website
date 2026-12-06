import test from 'node:test';
import assert from 'node:assert/strict';
import { isPreviewMode, previewModeFrom } from './previewMode.js';
import { RECOGNITION_PREVIEW_NOTICE } from './recognition.js';

test('the preview notice is off in a production build unless the build asks for it', () => {
  assert.equal(previewModeFrom({ DEV: false, PROD: true }), false, 'live site');
  assert.equal(previewModeFrom({}), false);
  assert.equal(previewModeFrom(undefined), false);
  assert.equal(previewModeFrom({ DEV: true }), true, 'development');
  assert.equal(previewModeFrom({ DEV: false, VITE_PREVIEW_MODE: 'true' }), true, 'a build marked as a preview');
  for (const value of ['false', '1', 'TRUE', '', true]) assert.equal(previewModeFrom({ DEV: false, VITE_PREVIEW_MODE: value }), false, `only the exact text "true" turns it on (${value})`);
  assert.equal(isPreviewMode(), false, 'outside a build there is no preview');
});

test('the recognition preview notice carries the approved texts in both languages', () => {
  assert.deepEqual(RECOGNITION_PREVIEW_NOTICE, {
    label: ['وضع المعاينة', 'PREVIEW MODE'],
    title: ['معاينة تكريم الفريق', 'A Preview of Team Recognition'],
    description: ['الأسماء والأقسام المعروضة في هذه الصفحة تجريبية، ولا تمثل تكريمًا فعليًا.', 'Names and department selections shown on this page are illustrative and do not represent actual recognition.'],
  });
});
