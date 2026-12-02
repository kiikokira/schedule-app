// 建物に囲まれて歩けない道路を、建物の文字を道路（=）に変えて開通させる。
// 歩行判定は src/lib/sfcCampusGridQuery.test.ts の BFS と同じ：8 単位マスの中心に半径 6 の人を置くと、
// 中心の 3×3 マスがすべて塞がれていないときだけ歩ける（グリッド外は塞がれている）。移動は 4 方向。
// 入口は sfcCampusGridQuery.ts が「スポーンから歩けるマス」から選ぶため、ここでは対象にしない。

const DIR4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const MAX_STEPS = 500;

const fixedBlock = (ch) => ch === '#' || ch === '~' || ch === ' ';

function gridOf(rows, buildingChars) {
  const cols = rows[0].length;
  const height = rows.length;
  const g = rows.join('').split('');
  const inside = (c, r) => c >= 0 && r >= 0 && c < cols && r < height;
  const openAt = (c, r) => {
    if (!inside(c, r)) return false;
    const ch = g[r * cols + c];
    return !fixedBlock(ch) && !buildingChars.has(ch);
  };
  return { cols, height, g, buildingChars, inside, openAt };
}

function walkableOf(grid) {
  const { cols, height, openAt } = grid;
  const w = new Uint8Array(cols * height);
  for (let r = 0; r < height; r++) {
    for (let c = 0; c < cols; c++) {
      let ok = true;
      for (let dr = -1; dr <= 1 && ok; dr++) {
        for (let dc = -1; dc <= 1 && ok; dc++) ok = openAt(c + dc, r + dr);
      }
      w[r * cols + c] = ok ? 1 : 0;
    }
  }
  return w;
}

function reachFrom(grid, w, start) {
  const { cols, height, inside } = grid;
  const reach = new Uint8Array(w.length);
  const queue = [start];
  reach[start] = 1;
  for (let h = 0; h < queue.length; h++) {
    const i = queue[h];
    const c = i % cols;
    const r = Math.floor(i / cols);
    for (const [dc, dr] of DIR4) {
      if (!inside(c + dc, r + dr)) continue;
      const j = (r + dr) * cols + (c + dc);
      if (reach[j] || !w[j]) continue;
      reach[j] = 1;
      queue.push(j);
    }
  }
  return reach;
}

function spawnIndexOf(grid, w, spawn) {
  const { cols, g } = grid;
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < w.length; i++) {
    if (!w[i] || g[i] !== '=') continue;
    const d = Math.hypot(i % cols - spawn.col, Math.floor(i / cols) - spawn.row);
    if (d < bestD) {
      best = i;
      bestD = d;
    }
  }
  if (best < 0) throw new Error('通路の起点になる歩ける道路がない');
  return best;
}

// 候補の建物マスを道路にしたとき、建物の文字の合計が下限を割るなら、その文字を返す。
// 1 棟が複数の部分に分かれてもよい（設計書「建物の断片」）ので、連結の大きさは見ない。
function violationsOf(grid, cellsToCarve, minCells) {
  const { g } = grid;
  const byChar = new Map();
  for (const i of cellsToCarve) {
    const ch = g[i];
    if (!byChar.has(ch)) byChar.set(ch, []);
    byChar.get(ch).push(i);
  }
  const bad = new Set();
  for (const [ch, list] of byChar) {
    const floor = minCells.get(ch) ?? 0;
    if (countOf(grid, ch) - list.length < floor) bad.add(ch);
  }
  return bad;
}

function countOf(grid, ch) {
  let n = 0;
  for (const c of grid.g) if (c === ch) n++;
  return n;
}

// 歩けない道路マス・入口の中心から、起点の歩ける領域へつなぐ最も安い経路（建物マスを削る数で重み付け）。
function planPath(grid, reach, banned, isTarget) {
  const { cols, g, buildingChars, inside } = grid;
  const n = g.length;
  const cost = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const c = i % cols;
    const r = Math.floor(i / cols);
    let k = 0;
    let ok = true;
    for (let dr = -1; dr <= 1 && ok; dr++) {
      for (let dc = -1; dc <= 1 && ok; dc++) {
        if (!inside(c + dc, r + dr)) {
          ok = false;
          break;
        }
        const j = (r + dr) * cols + (c + dc);
        const ch = g[j];
        if (fixedBlock(ch) || (buildingChars.has(ch) && banned[j])) ok = false;
        else if (buildingChars.has(ch)) k++;
      }
    }
    cost[i] = ok ? k : -1;
  }
  const dist = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const buckets = [[]];
  for (let i = 0; i < n; i++) {
    if (!reach[i]) continue;
    dist[i] = 0;
    buckets[0].push(i);
  }
  for (let d = 0; d < buckets.length; d++) {
    for (const i of buckets[d]) {
      if (dist[i] !== d) continue;
      if (isTarget(i)) {
        const path = [];
        for (let k = i; k >= 0; k = prev[k]) path.push(k);
        return path.reverse();
      }
      const c = i % cols;
      const r = Math.floor(i / cols);
      for (const [dc, dr] of DIR4) {
        if (!inside(c + dc, r + dr)) continue;
        const j = (r + dr) * cols + (c + dc);
        if (cost[j] < 0) continue;
        const nd = d + cost[j];
        if (nd >= dist[j]) continue;
        dist[j] = nd;
        prev[j] = i;
        while (buckets.length <= nd) buckets.push([]);
        buckets[nd].push(j);
      }
    }
  }
  return null;
}

// 経路の各マスを歩けるようにするため、その 3×3 にある建物マスを集める。
function carveSetOf(grid, path) {
  const { cols, g, buildingChars, inside } = grid;
  const set = new Set();
  for (const i of path) {
    const c = i % cols;
    const r = Math.floor(i / cols);
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (!inside(c + dc, r + dr)) continue;
        const j = (r + dr) * cols + (c + dc);
        if (buildingChars.has(g[j])) set.add(j);
      }
    }
  }
  return [...set];
}

export function walkableMask(rows, buildingChars) {
  return walkableOf(gridOf(rows, buildingChars));
}

export function reachableMask(rows, buildingChars, spawn) {
  const grid = gridOf(rows, buildingChars);
  const w = walkableOf(grid);
  return reachFrom(grid, w, spawnIndexOf(grid, w, spawn));
}

// 起点から歩ける道路マスと入口がすべてつながるまで、建物マスを道路にする。
// minCells: 文字ごとの最少マス数。建物の主な部分（元のマス数の 80% 以上）が連結のまま残るものだけ削る。
export function carvePassages(rows, { spawn, buildingChars, minCells = new Map() }) {
  const grid = gridOf(rows, buildingChars);
  const { g, cols } = grid;
  const banned = new Uint8Array(g.length);
  const carved = new Map();
  for (let step = 0; ; step++) {
    const w = walkableOf(grid);
    const start = spawnIndexOf(grid, w, spawn);
    const reach = reachFrom(grid, w, start);
    const isTarget = (i) => w[i] === 1 && reach[i] === 0 && g[i] === '=';
    let remaining = 0;
    for (let i = 0; i < g.length; i++) if (isTarget(i)) remaining++;
    if (remaining === 0) break;
    if (step >= MAX_STEPS) throw new Error('通路を開けきれなかった（手順数の上限）');
    let cells = null;
    while (cells === null) {
      const path = planPath(grid, reach, banned, isTarget);
      if (path === null) {
        const left = [];
        for (let i = 0; i < g.length; i++) if (isTarget(i)) left.push(`${i % cols},${Math.floor(i / cols)}:${g[i]}`);
        throw new Error(`歩けない道路・入口が ${remaining} マスあり、建物を削っても開通できない（${left.join(' ')}）`);
      }
      const candidate = carveSetOf(grid, path);
      if (candidate.length === 0) throw new Error('通路の候補が空（判定の矛盾）');
      const bad = violationsOf(grid, candidate, minCells);
      if (bad.size === 0) cells = candidate;
      else for (const i of candidate) if (bad.has(g[i])) banned[i] = 1;
    }
    for (const i of cells) {
      carved.set(g[i], (carved.get(g[i]) ?? 0) + 1);
      g[i] = '=';
    }
  }
  const out = [];
  for (let r = 0; r < rows.length; r++) out.push(g.slice(r * cols, (r + 1) * cols).join(''));
  return { rows: out, carved };
}
