import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sectionLinkAttribs } from './section-link.ts';

const href = 'https://example.com';
const newTab = { href, target: '_blank', rel: 'noopener noreferrer' };

test('a new tab never gets an opener', () => {
  for (const target of ['_blank', '_BLANK', ' _blank ']) {
    assert.deepEqual(sectionLinkAttribs({ href, target }), newTab);
    assert.deepEqual(
      sectionLinkAttribs({ href, target, rel: 'opener' }),
      newTab,
    );
  }
});

test('any other target is dropped, and rel with it', () => {
  for (const target of ['foo', '_top', '_parent', '_self', '']) {
    assert.deepEqual(sectionLinkAttribs({ href, target, rel: 'opener' }), {
      href,
    });
  }
  assert.deepEqual(sectionLinkAttribs({ href, title: 'T', rel: 'opener' }), {
    href,
    title: 'T',
  });
});
