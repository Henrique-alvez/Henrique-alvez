// Gera os cards do README (estatísticas e linguagens) usando a API do GitHub.
// Executado pela GitHub Action em .github/workflows/readme-stats.yml
import { mkdir, writeFile } from "node:fs/promises";

const TOKEN = process.env.GITHUB_TOKEN;
const USER = process.env.GH_USER;

if (!TOKEN || !USER) {
  console.error("Defina as variáveis GITHUB_TOKEN e GH_USER.");
  process.exit(1);
}

// ---------- Tema ----------
const theme = {
  bg: "#0d1117",
  border: "#30363d",
  title: "#FF7A00",
  text: "#C9D1D9",
  muted: "#8b949e",
  font: "'Segoe UI', Ubuntu, 'Helvetica Neue', Arial, sans-serif",
};

const W = 420;
const H = 165;

// ---------- API ----------
async function graphql(query, variables) {
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Authorization: `bearer ${TOKEN}`,
      "Content-Type": "application/json",
      "User-Agent": "readme-cards",
    },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json();
  if (!res.ok || json.errors) {
    throw new Error(`Erro na API do GitHub: ${JSON.stringify(json.errors || json)}`);
  }
  return json.data;
}

const QUERY = `
query($login: String!, $after: String) {
  user(login: $login) {
    createdAt
    repositories(first: 100, after: $after, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
      totalCount
      pageInfo { hasNextPage endCursor }
      nodes {
        stargazerCount
        languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
          edges { size node { name color } }
        }
      }
    }
  }
}`;

async function fetchData() {
  let after = null;
  let createdAt = null;
  let totalRepos = 0;
  const repos = [];
  do {
    const data = await graphql(QUERY, { login: USER, after });
    if (!data.user) throw new Error(`Usuário "${USER}" não encontrado.`);
    createdAt = data.user.createdAt;
    const r = data.user.repositories;
    totalRepos = r.totalCount;
    repos.push(...r.nodes);
    after = r.pageInfo.hasNextPage ? r.pageInfo.endCursor : null;
  } while (after);
  return { createdAt, totalRepos, repos };
}

// ---------- Helpers ----------
const esc = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const frame = (title, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}">
  <style>
    .t { font: 600 17px ${theme.font}; fill: ${theme.title}; }
    .l { font: 400 13px ${theme.font}; fill: ${theme.text}; }
    .v { font: 700 13px ${theme.font}; fill: ${theme.text}; }
    .m { font: 400 12px ${theme.font}; fill: ${theme.muted}; }
  </style>
  <rect x="0.5" y="0.5" rx="6" width="${W - 1}" height="${H - 1}" fill="${theme.bg}" stroke="${theme.border}"/>
  <text x="25" y="35" class="t">${esc(title)}</text>
${body}
</svg>
`;

// ---------- Cards ----------
function statsCard({ createdAt, totalRepos, repos, langCount }) {
  const stars = repos.reduce((s, r) => s + r.stargazerCount, 0);
  const since = new Date(createdAt).getFullYear();
  const rows = [
    ["Repositórios públicos", totalRepos],
    ["Estrelas recebidas", stars],
    ["Linguagens utilizadas", langCount],
    ["No GitHub desde", since],
  ];
  const body = rows
    .map(([label, value], i) => {
      const y = 70 + i * 24;
      return `  <circle cx="31" cy="${y - 4}" r="4" fill="${theme.title}"/>
  <text x="45" y="${y}" class="l">${esc(label)}:</text>
  <text x="${W - 25}" y="${y}" class="v" text-anchor="end">${esc(value)}</text>`;
    })
    .join("\n");
  return frame("Estatísticas do GitHub", body);
}

function langsCard(langs) {
  if (langs.length === 0) {
    return frame("Linguagens mais usadas", `  <text x="25" y="80" class="m">Nenhuma linguagem encontrada.</text>`);
  }
  const barX = 25;
  const barW = W - 50;
  let x = barX;
  const segments = langs
    .map((l) => {
      const w = (l.pct / 100) * barW;
      const seg = `<rect x="${x.toFixed(2)}" y="0" width="${w.toFixed(2)}" height="8" fill="${l.color}"/>`;
      x += w;
      return seg;
    })
    .join("");

  const items = langs
    .map((l, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const ix = 25 + col * 190;
      const iy = 82 + row * 22;
      return `  <circle cx="${ix + 5}" cy="${iy - 4}" r="5" fill="${l.color}"/>
  <text x="${ix + 16}" y="${iy}" class="l">${esc(l.name)} <tspan class="m">${l.pct.toFixed(1)}%</tspan></text>`;
    })
    .join("\n");

  const body = `  <clipPath id="bar"><rect x="${barX}" y="50" width="${barW}" height="8" rx="4"/></clipPath>
  <g clip-path="url(#bar)" transform="translate(0 50)">${segments}</g>
${items}`;
  return frame("Linguagens mais usadas", body);
}

// ---------- Main ----------
const data = await fetchData();

const totals = new Map();
for (const repo of data.repos) {
  for (const { size, node } of repo.languages.edges) {
    const cur = totals.get(node.name) || { name: node.name, color: node.color || "#8b949e", size: 0 };
    cur.size += size;
    totals.set(node.name, cur);
  }
}
const all = [...totals.values()].sort((a, b) => b.size - a.size);
const top = all.slice(0, 8);
const topSum = top.reduce((s, l) => s + l.size, 0) || 1;
const langs = top.map((l) => ({ ...l, pct: (l.size / topSum) * 100 }));

await mkdir("profile", { recursive: true });
await writeFile("profile/stats.svg", statsCard({ ...data, langCount: all.length }));
await writeFile("profile/top-langs.svg", langsCard(langs));

console.log(`Cards gerados para ${USER}: ${data.totalRepos} repositórios, ${all.length} linguagens.`);
