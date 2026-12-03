import test from 'node:test';
import assert from 'node:assert/strict';
import { collectLanguages, renderCard, updateReadme } from './update-languages.mjs';

test('paginates repositories and includes secondary languages without publishing private or fork data', async () => {
  const firstPage = Array.from({ length: 97 }, (_, index) => ({ name: `repo-${index}` }));
  firstPage.push({ name: 'private', private: true }, { name: 'fork', fork: true }, { name: 'SudoCold' });
  const requests = [];
  const data = await collectLanguages('SudoCold', async (path) => {
    requests.push(path);
    if (path.endsWith('page=1')) return firstPage;
    if (path.endsWith('page=2')) return [{ name: 'archived', archived: true }, { name: 'empty' }];
    if (path.includes('/empty/')) return {};
    if (path.includes('/archived/')) return { 'C++': 15, Python: 5, Ignored: 0 };
    return { JavaScript: 10, CSS: 2 };
  });
  assert.equal(data.repositories, 98);
  assert.deepEqual(data.languages, [
    { name: 'CSS', repositories: 97 }, { name: 'JavaScript', repositories: 97 },
    { name: 'C++', repositories: 1 }, { name: 'Python', repositories: 1 },
  ]);
  assert(!requests.some((path) => /\/(private|fork|SudoCold)\/languages$/.test(path)));
});

test('an API failure rejects the entire collection instead of dropping languages', async () => {
  await assert.rejects(() => collectLanguages('SudoCold', async (path) => {
    if (path.includes('/users/')) return [{ name: 'example' }];
    throw new Error('GitHub 429');
  }), /GitHub 429/);
});

test('both cards grow beyond top-language limits and escape language names', () => {
  const languages = Array.from({ length: 51 }, (_, index) => ({ name: `Language ${index}`, repositories: 1 }));
  languages.push({ name: '<test> & "safe"', repositories: 2 });
  const data = { repositories: 3, languages };
  for (const mobile of [false, true]) {
    const card = renderCard(data, mobile);
    assert.match(card, /Language 50/);
    assert.match(card, /&lt;test&gt; &amp; &quot;safe&quot;/);
    assert(!card.includes('<test>'));
    assert.equal((card.match(/class="count"/g) || []).length, 52);
    assert(Number(card.match(/height="(\d+)"/)[1]) > 1_000);
    assert.match(card, /aria-labelledby="title desc"/);
  }
  assert.match(renderCard({ repositories: 0, languages: [] }), /No languages detected yet/);
});

test('README updates preserve surrounding content and produce an accessible, stable full list', () => {
  const readme = 'before\n<!-- languages:start -->\nold\n<!-- languages:end -->\nafter';
  const data = { repositories: 1, languages: [{ name: 'C++', repositories: 1 }] };
  const updated = updateReadme(readme, data);
  assert(updated.startsWith('before\n'));
  assert(updated.endsWith('\nafter'));
  assert.match(updated, /max-width: 600px/);
  assert.match(updated, /C\+\+ \(1\)/);
  assert.match(updated, /alt="Languages used/);
  assert.equal(updateReadme(updated, data), updated);
  assert.throws(() => updateReadme('missing markers', data), /markers/);
});
