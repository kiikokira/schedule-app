// 歩けない道路を芝に戻す。建物の文字は削らない。
// 歩行判定は src/lib/sfcCampusGridQuery.test.ts の BFS と同じ：8 単位マスの中心に半径 6 の人を置くと、
// 中心の 3×3 マスがすべて塞がれていないときだけ歩ける（グリッド外は塞がれている）。移動は 4 方向。
// 入口は sfcCampusGridQuery.ts が「スポーンから歩けるマス」から選ぶため、ここでは対象にしない。

const DIR4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIR8 = [
  [1, 0], [-1, 0], [0, 1], [0, -1],
  [1, 1], [1, -1], [-1, 1], [-1, -1],
];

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

// スポーンに最も近い道路マス（歩けるかどうかは問わない）。
function nearestRoadOf(grid, spawn) {
  const { cols, g } = grid;
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < g.length; i++) {
    if (g[i] !== '=') continue;
    const d = Math.hypot(i % cols - spawn.col, Math.floor(i / cols) - spawn.row);
    if (d < bestD) {
      best = i;
      bestD = d;
    }
  }
  return best;
}

export function walkableMask(rows, buildingChars) {
  return walkableOf(gridOf(rows, buildingChars));
}

export function reachableMask(rows, buildingChars, spawn) {
  const grid = gridOf(rows, buildingChars);
  const w = walkableOf(grid);
  return reachFrom(grid, w, spawnIndexOf(grid, w, spawn));
}

// 歩けない道路を芝（.）に戻す。
// 1. 歩けるがスポーンから行けない道路を芝にする。
// 2. スポーンに最も近い道路を起点に、8 近傍の道路の連結成分を作り、成分外の道路を芝にする。
// keepRoad(c, r) が真のマス（病院私道など）はどちらの段階でも刈らない。
export function pruneRoads(rows, { spawn, buildingChars, keepRoad }) {
  const grid = gridOf(rows, buildingChars);
  const { cols, height, g, inside } = grid;
  const keep = keepRoad ?? (() => false);
  if (nearestRoadOf(grid, spawn) < 0) throw new Error('道路の起点になるマスがない');

  const w = walkableOf(grid);
  const reach = reachFrom(grid, w, spawnIndexOf(grid, w, spawn));
  let pruned = 0;
  for (let i = 0; i < g.length; i++) {
    if (!w[i] || reach[i] || g[i] !== '=') continue;
    const c = i % cols;
    const r = Math.floor(i / cols);
    if (keep(c, r)) continue;
    g[i] = '.';
    pruned++;
  }

  const start = nearestRoadOf(grid, spawn);
  const component = new Uint8Array(g.length);
  const queue = [start];
  component[start] = 1;
  for (let h = 0; h < queue.length; h++) {
    const i = queue[h];
    const c = i % cols;
    const r = Math.floor(i / cols);
    for (const [dc, dr] of DIR8) {
      if (!inside(c + dc, r + dr)) continue;
      const j = (r + dr) * cols + (c + dc);
      if (component[j] || g[j] !== '=') continue;
      component[j] = 1;
      queue.push(j);
    }
  }
  for (let i = 0; i < g.length; i++) {
    if (g[i] !== '=' || component[i]) continue;
    const c = i % cols;
    const r = Math.floor(i / cols);
    if (keep(c, r)) continue;
    g[i] = '.';
    pruned++;
  }

  const out = [];
  for (let r = 0; r < height; r++) out.push(g.slice(r * cols, (r + 1) * cols).join(''));
  return { rows: out, pruned };
}
