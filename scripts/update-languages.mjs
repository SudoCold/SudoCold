import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const start = '<!-- languages:start -->';
const end = '<!-- languages:end -->';
const escapeXml = (value) => String(value).replace(/[<>&"']/g, (char) => ({
  '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;',
})[char]);

export async function github(path) {
  const response = await fetch(`https://api.github.com${path}`, {
    headers: {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'SudoCold-language-card',
      ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}),
    },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`GitHub ${response.status} for ${path}`);
  return response.json();
}

export async function collectLanguages(owner, request = github) {
  const repositories = [];
  for (let page = 1; ; page++) {
    const batch = await request(`/users/${encodeURIComponent(owner)}/repos?type=owner&per_page=100&page=${page}`);
    repositories.push(...batch);
    if (batch.length < 100) break;
  }

  // Exclude this profile's generated assets and automation from its own statistics.
  const eligible = repositories.filter((repo) => !repo.private && !repo.fork
    && repo.name.toLowerCase() !== owner.toLowerCase());
  const totals = new Map();
  let withLanguages = 0;
  for (const repo of eligible) {
    // Fetch every language, rather than just the repository's primary language.
    // Any API failure aborts the update, preserving the previous complete card.
    const languages = await request(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo.name)}/languages`);
    const detected = Object.entries(languages).filter(([, bytes]) => bytes > 0);
    if (detected.length) withLanguages++;
    for (const [name] of detected) totals.set(name, (totals.get(name) ?? 0) + 1);
  }
  return {
    repositories: withLanguages,
    languages: [...totals].map(([name, repositories]) => ({ name, repositories }))
      .sort((a, b) => b.repositories - a.repositories || a.name.localeCompare(b.name, 'en')),
  };
}

function wrapLabel(label, limit) {
  const lines = [];
  let line = '';
  for (const word of label.split(' ')) {
    if (line && line.length + word.length + 1 > limit) {
      lines.push(line);
      line = '';
    }
    // A future language with a long unbroken name must not overlap its count.
    let remaining = word;
    while (remaining.length > limit) {
      if (line) { lines.push(line); line = ''; }
      lines.push(remaining.slice(0, limit));
      remaining = remaining.slice(limit);
    }
    line += `${line ? ' ' : ''}${remaining}`;
  }
  if (line) lines.push(line);
  return lines;
}

export function renderCard(data, mobile = false) {
  const width = mobile ? 420 : 960;
  const padding = mobile ? 24 : 40;
  const columns = mobile ? 1 : 2;
  const gap = 48;
  const columnWidth = (width - padding * 2 - gap * (columns - 1)) / columns;
  const firstRow = mobile ? 155 : 150;
  const labelSize = mobile ? 19 : 23;
  const body = [];
  let y = firstRow;
  for (let index = 0; index < data.languages.length; index += columns) {
    const row = data.languages.slice(index, index + columns);
    const labels = row.map((item) => wrapLabel(item.name, mobile ? 23 : 22));
    const rowHeight = Math.max(1, ...labels.map((lines) => lines.length)) * 27 + 28;
    row.forEach((item, column) => {
      const x = padding + column * (columnWidth + gap);
      const text = labels[column].map((line, lineIndex) =>
        `<tspan x="${x}" dy="${lineIndex ? 27 : 0}">${escapeXml(line)}</tspan>`).join('');
      body.push(`<text x="${x}" y="${y}" class="label">${text}</text>`);
      body.push(`<text x="${x + columnWidth}" y="${y}" text-anchor="end" class="count">${item.repositories}</text>`);
      body.push(`<path d="M${x} ${y + rowHeight - 40}h${columnWidth}" stroke="#26374B"/>`);
    });
    y += rowHeight;
  }
  if (!data.languages.length) {
    body.push(`<text x="${padding}" y="${y}" class="muted">No languages detected yet.</text>`);
    y += 55;
  }
  const height = y + (mobile ? 76 : 52);
  const summary = data.languages.map((item) => `${item.name}: ${item.repositories} ${item.repositories === 1 ? 'repository' : 'repositories'}`).join('; ');
  const headings = Array.from({ length: columns }, (_, column) => {
    const x = padding + column * (columnWidth + gap);
    return `<text x="${x}" y="${mobile ? 118 : 120}" fill="#A8BBCF" font-size="${mobile ? 13 : 14}" letter-spacing="1.6">LANGUAGE</text>
  <text x="${x + columnWidth}" y="${mobile ? 118 : 120}" fill="#A8BBCF" font-size="${mobile ? 13 : 14}" text-anchor="end" letter-spacing="1.6">REPOS</text>`;
  }).join('\n  ');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none" role="img" aria-labelledby="title desc">
  <title id="title">Languages I build with</title>
  <desc id="desc">${escapeXml(summary || 'No languages detected yet')}. Across public, non-fork repositories. Refreshed every six hours.</desc>
  <defs><linearGradient id="surface" x2="1" y2="1"><stop stop-color="#111C2B"/><stop offset="1" stop-color="#080D15"/></linearGradient></defs>
  <style>
    text { font-family: 'Segoe UI', Arial, sans-serif; }
    .label { fill: #F0F6FF; font-size: ${labelSize}px; font-weight: 600; }
    .count { fill: #8BDEFF; font-size: ${labelSize}px; font-family: Consolas, monospace; }
    .muted { fill: #BDCDDF; font-size: ${mobile ? 16 : 18}px; }
  </style>
  <rect x=".5" y=".5" width="${width - 1}" height="${height - 1}" rx="22" fill="url(#surface)" stroke="#26374B"/>
  <path d="M${padding} 1h120" stroke="#8BDEFF" stroke-width="2"/>
  <text x="${padding}" y="${mobile ? 47 : 53}" fill="#F0F6FF" font-size="${mobile ? 26 : 34}" font-weight="700">Languages I build with<tspan fill="#8BDEFF">.</tspan></text>
  <text x="${padding}" y="${mobile ? 77 : 87}" class="muted">${data.languages.length} languages · ${data.repositories} public repositories</text>
  ${headings}
  ${body.join('\n  ')}
  <circle cx="${padding + 4}" cy="${y + 14}" r="4" fill="#9DE7CF"/>
  <text x="${padding + 18}" y="${y + 20}" class="muted">${mobile ? 'Auto-updated every 6 hours' : 'Auto-updated every 6 hours · Public, non-fork repositories'}</text>
${mobile ? `  <text x="${padding}" y="${y + 47}" class="muted">Public, non-fork repositories</text>\n` : ''}</svg>
`;
}

export function updateReadme(readme, data) {
  const from = readme.indexOf(start);
  const to = readme.indexOf(end);
  if (from < 0 || to < from) throw new Error('README language markers are missing or out of order.');
  const allLanguages = data.languages.map((item) => `${item.name} (${item.repositories})`).join(', ');
  const section = `${start}
<picture>
  <source media="(max-width: 600px)" srcset="./assets/languages-mobile.svg" />
  <img src="./assets/languages.svg" width="100%" alt="Languages used across my public repositories, with repository counts. Full list below." />
</picture>

<details>
<summary>All languages and repository counts</summary>

${allLanguages || 'No languages detected yet.'}

</details>
${end}`;
  return readme.slice(0, from) + section + readme.slice(to + end.length);
}

async function main() {
  const owner = (process.env.GITHUB_REPOSITORY || 'SudoCold/SudoCold').split('/')[0];
  const data = await collectLanguages(owner);
  const readmePath = resolve(root, 'README.md');
  const readme = updateReadme(await readFile(readmePath, 'utf8'), data);
  await writeFile(resolve(root, 'assets/languages.svg'), renderCard(data));
  await writeFile(resolve(root, 'assets/languages-mobile.svg'), renderCard(data, true));
  await writeFile(readmePath, readme);
  console.log(`Updated ${data.languages.length} languages across ${data.repositories} public repositories.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
