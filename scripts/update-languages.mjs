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
    for (const [name, bytes] of detected) {
      const total = totals.get(name) ?? { bytes: 0, repositories: 0 };
      total.bytes += bytes;
      total.repositories++;
      totals.set(name, total);
    }
  }
  return {
    repositories: withLanguages,
    languages: [...totals].map(([name, totals]) => ({ name, ...totals }))
      .sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name, 'en')),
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

const languageColors = {
  JavaScript: '#F1E05A', TypeScript: '#58A6FF', HTML: '#F29B7F', CSS: '#B397ED',
  'C#': '#72D57C', 'C++': '#EF85B5', Python: '#75B7E5', PowerShell: '#7FC6F3', Java: '#E6A16B',
};
const totalBytes = (data) => data.languages.reduce((sum, language) => sum + language.bytes, 0);
const percentage = (bytes, total) => total ? bytes / total * 100 : 0;
const percentLabel = (value) => value > 0 && value < 0.1 ? '<0.1%' : `${value.toFixed(1)}%`;

export function renderCard(data, mobile = false) {
  const width = mobile ? 420 : 960;
  const padding = mobile ? 24 : 40;
  const labelSize = mobile ? 19 : 23;
  const barX = mobile ? padding : 245;
  const barWidth = mobile ? width - padding * 2 : 570;
  const total = totalBytes(data);
  const body = [];
  let y = mobile ? 145 : 160;
  if (!mobile) {
    for (const tick of [0, 25, 50, 75, 100]) {
      body.push(`<text x="${barX + barWidth * tick / 100}" y="122" class="axis" text-anchor="middle">${tick}%</text>`);
    }
  }
  for (const item of data.languages) {
    const lines = wrapLabel(item.name, mobile ? 23 : 15);
    const share = percentage(item.bytes, total);
    const label = percentLabel(share);
    const color = languageColors[item.name] ?? '#8BDEFF';
    const text = lines.map((line, index) =>
      `<tspan x="${padding}" dy="${index ? 27 : 0}">${escapeXml(line)}</tspan>`).join('');
    const barY = mobile ? y + (lines.length - 1) * 27 + 14 : y - 18;
    body.push(`<text x="${padding}" y="${y}" class="label">${text}</text>`);
    body.push(`<rect x="${barX}" y="${barY}" width="${barWidth}" height="${mobile ? 12 : 24}" rx="${mobile ? 6 : 4}" fill="#1C2C3E"/>`);
    body.push(`<rect class="bar" x="${barX}" y="${barY}" width="${(barWidth * share / 100).toFixed(3)}" height="${mobile ? 12 : 24}" rx="${Math.min(mobile ? 6 : 4, barWidth * share / 200).toFixed(3)}" fill="${color}"/>`);
    body.push(`<text x="${width - padding}" y="${y}" text-anchor="end" class="count">${escapeXml(label)}</text>`);
    y += (mobile ? 67 : 52) + (lines.length - 1) * 27;
  }
  if (!data.languages.length) {
    body.push(`<text x="${padding}" y="${y}" class="muted">No languages detected yet.</text>`);
    y += 55;
  }
  const height = y + (mobile ? 76 : 52);
  const summary = data.languages.map((item) => `${item.name}: ${percentLabel(percentage(item.bytes, total))}`).join('; ');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none" role="img" aria-labelledby="title desc">
  <title id="title">Most used languages</title>
  <desc id="desc">${escapeXml(summary || 'No languages detected yet')}. Ranked by share of code bytes across public, non-fork repositories. Refreshed every six hours.</desc>
  <defs><linearGradient id="surface" x2="1" y2="1"><stop stop-color="#111C2B"/><stop offset="1" stop-color="#080D15"/></linearGradient></defs>
  <style>
    text { font-family: 'Segoe UI', Arial, sans-serif; }
    .label { fill: #F0F6FF; font-size: ${labelSize}px; font-weight: 600; }
    .count { fill: #8BDEFF; font-size: ${labelSize}px; font-family: Consolas, monospace; }
    .muted { fill: #BDCDDF; font-size: ${mobile ? 16 : 18}px; }
    .axis { fill: #A8BBCF; font-size: 15px; }
  </style>
  <rect x=".5" y=".5" width="${width - 1}" height="${height - 1}" rx="22" fill="url(#surface)" stroke="#26374B"/>
  <path d="M${padding} 1h120" stroke="#8BDEFF" stroke-width="2"/>
  <text x="${padding}" y="${mobile ? 47 : 53}" fill="#F0F6FF" font-size="${mobile ? 26 : 34}" font-weight="700">Most used languages<tspan fill="#8BDEFF">.</tspan></text>
  <text x="${padding}" y="${mobile ? 77 : 87}" class="muted">${mobile ? 'Share of code by bytes' : `Share of code by bytes · ${data.repositories} public repositories`}</text>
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
  const total = totalBytes(data);
  const allLanguages = data.languages.map((item) => `${item.name}: ${percentLabel(percentage(item.bytes, total)).replace('<', '&lt;')}`).join(', ');
  const section = `${start}
<picture>
  <source media="(max-width: 600px)" srcset="./assets/most-used-languages-graph-mobile.svg" />
  <img src="./assets/most-used-languages-graph.svg" width="100%" alt="Most used languages: bar graph ranked by share of code bytes across my public repositories. Full percentages below." />
</picture>

<details>
<summary>All language percentages</summary>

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
  await writeFile(resolve(root, 'assets/most-used-languages-graph.svg'), renderCard(data));
  await writeFile(resolve(root, 'assets/most-used-languages-graph-mobile.svg'), renderCard(data, true));
  await writeFile(readmePath, readme);
  console.log(`Updated ${data.languages.length} languages across ${data.repositories} public repositories.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
