import { describe, expect, it } from 'vitest';
import { pruneRoads, reachableMask, walkableMask } from './passages.mjs';
import { isWalkable } from '../../src/lib/sfcCampusMovement';

const BUILDINGS = new Set(['A']);
const CELL = 8;

describe('walkableMask', () => {
  it('歩行判定は sfcCampusMovement.isWalkable（半径 6、8 単位マス）と同じ', () => {
    let seed = 7;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const glyphs = ['=', '=', '.', '.', 'A', 'A', '~', '#', ' '];
    const rows = Array.from({ length: 12 }, () => Array.from({ length: 15 }, () => glyphs[Math.floor(rand() * glyphs.length)]).join(''));
    const blockers = [];
    rows.forEach((line, r) => [...line].forEach((ch, c) => {
      if (ch === '#' || ch === '~' || ch === ' ' || ch === 'A') blockers.push({ kind: 'rect', x: c * CELL, y: r * CELL, w: CELL, h: CELL });
    }));
    const o = { blockers, radius: 6, mapW: 15 * CELL, mapH: 12 * CELL };
    const mask = walkableMask(rows, BUILDINGS);
    rows.forEach((_, r) => {
      for (let c = 0; c < 15; c++) {
        const expected = isWalkable({ x: c * CELL + CELL / 2, y: r * CELL + CELL / 2 }, o);
        expect(mask[r * 15 + c] === 1).toBe(expected);
      }
    });
  });
});

const countOf = (rows, ch) => rows.join('').split(ch).length - 1;

describe('pruneRoads', () => {
  it('つながった道路は変えない', () => {
    const rows = Array.from({ length: 9 }, () => '=========');
    const out = pruneRoads(rows, { spawn: { col: 1, row: 4 }, buildingChars: BUILDINGS });
    expect(out.rows).toEqual(rows);
    expect(out.pruned).toBe(0);
  });

  it('歩けるがスポーンから行けない道路を芝にする', () => {
    const rows = Array.from({ length: 9 }, () => '====A====');
    const out = pruneRoads(rows, { spawn: { col: 1, row: 4 }, buildingChars: BUILDINGS });
    expect(out.rows[4][6]).toBe('.');
    expect(out.rows[4][8]).toBe('.');
    expect(out.rows[4][2]).toBe('=');
    const walk = walkableMask(out.rows, BUILDINGS);
    const reach = reachableMask(out.rows, BUILDINGS, { col: 1, row: 4 });
    for (let i = 0; i < walk.length; i += 1) {
      if (walk[i] && out.rows[Math.floor(i / 9)][i % 9] === '=') expect(reach[i]).toBe(1);
    }
  });

  it('どの道路とも8近傍でつながらない道路を芝にする', () => {
    const rows = [
      '........',
      '..====..',
      '........',
      '........',
      '..=.....',
      '........',
    ];
    const out = pruneRoads(rows, { spawn: { col: 3, row: 1 }, buildingChars: BUILDINGS });
    expect(out.rows[4][2]).toBe('.');
    expect(countOf(out.rows, '=')).toBe(4);
  });

  it('道路が1マスもなければ例外', () => {
    const rows = Array.from({ length: 6 }, () => '......');
    expect(() => pruneRoads(rows, { spawn: { col: 1, row: 1 }, buildingChars: BUILDINGS })).toThrow();
  });

  it('keeps the northeast hospital driveway walkable from spawn', () => {
    const rows = ['===', '===', '==='];
    expect(walkableMask(rows, new Set()).length).toBe(9);
    // 3 マス幅の私道だけが離れている synthetic な島。保護なしでは刈られ、keepRoad で残る。
    const land = [
      '..........',
      '..===.....',
      '..===.....',
      '..===.....',
      '..........',
      '..........',
      '.......==.',
      '.......==.',
    ];
    const spawn = { col: 7, row: 6 };
    const keepRoad = (c, r) => c >= 2 && c <= 4 && r >= 1 && r <= 3;
    const unprotected = pruneRoads(land, { spawn, buildingChars: BUILDINGS });
    expect(unprotected.rows[2][3]).toBe('.');
    const kept = pruneRoads(land, { spawn, buildingChars: BUILDINGS, keepRoad });
    expect(kept.rows[1].slice(2, 5)).toBe('===');
    expect(kept.rows[2].slice(2, 5)).toBe('===');
    expect(kept.rows[3].slice(2, 5)).toBe('===');
    const mask = walkableMask(kept.rows, BUILDINGS);
    const reach = reachableMask(kept.rows, BUILDINGS, spawn);
    for (let r = 1; r <= 3; r += 1) {
      for (let c = 2; c <= 4; c += 1) {
        const i = r * 10 + c;
        expect(mask[i]).toBe(1);
        expect(reach[i]).toBe(1);
      }
    }
  });
});
