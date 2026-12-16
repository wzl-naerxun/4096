import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const html = fs.readFileSync(new URL('./index.html', import.meta.url), 'utf8');
const coreScript = html.match(/<script id="core">([\s\S]*?)<\/script>/);
if (!coreScript) throw new Error('index.html 中找不到 id="core" 的脚本');

const sandbox = { module: { exports: {} }, console };
vm.createContext(sandbox);
vm.runInContext(coreScript[1], sandbox);
const Core = sandbox.module.exports;

let passed = 0;
const failures = [];

function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures.push(name);
    console.log(`  FAIL ${name}\n       ${err.message}`);
  }
}

const same = (actual, expected, message) => {
  assert.equal(JSON.stringify(actual), JSON.stringify(expected), message);
};

const sum = (board) => board.flat().reduce((a, b) => a + b, 0);
const count = (board) => board.flat().filter((v) => v !== 0).length;
const isPow2 = (v) => v > 0 && Number.isInteger(Math.log2(v));

console.log('2048 核心逻辑测试');

test('向左合并：一对 2 变 4，得 4 分', () => {
  const plan = Core.planMove(
    [[2, 2, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]],
    'left',
  );
  same(plan.next[0], [4, 0, 0, 0]);
  assert.equal(plan.gained, 4);
  assert.equal(plan.changed, true);
  assert.equal(plan.merges.length, 1);
  assert.equal(plan.slides.length, 2);
});

test('四个相同数字只合并成两对', () => {
  const plan = Core.planMove(
    [[2, 2, 2, 2], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]],
    'left',
  );
  same(plan.next[0], [4, 4, 0, 0]);
  assert.equal(plan.gained, 8);
});

test('合并后的方块本轮不能再次合并', () => {
  const plan = Core.planMove(
    [[2, 2, 4, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]],
    'left',
  );
  same(plan.next[0], [4, 4, 0, 0]);
  assert.equal(plan.gained, 4);
});

test('向右移动', () => {
  const plan = Core.planMove(
    [[2, 2, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]],
    'right',
  );
  same(plan.next[0], [0, 0, 0, 4]);
  assert.equal(plan.gained, 4);
});

test('向上移动', () => {
  const plan = Core.planMove(
    [[2, 0, 0, 0], [2, 0, 0, 0], [0, 0, 0, 0], [4, 0, 0, 0]],
    'up',
  );
  same(plan.next.map((row) => row[0]), [4, 4, 0, 0]);
});

test('向下移动', () => {
  const plan = Core.planMove(
    [[2, 0, 0, 0], [2, 0, 0, 0], [4, 0, 0, 0], [0, 0, 0, 0]],
    'down',
  );
  same(plan.next.map((row) => row[0]), [0, 0, 4, 4]);
});

test('没有可移动的方块时 changed 为 false', () => {
  const plan = Core.planMove(
    [[2, 4, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]],
    'left',
  );
  assert.equal(plan.changed, false);
  same(plan.next[0], [2, 4, 0, 0]);
});

test('满盘无相邻相同数字时判定为游戏结束', () => {
  const board = [
    [2, 4, 2, 4],
    [4, 2, 4, 2],
    [2, 4, 2, 4],
    [4, 2, 4, 2],
  ];
  assert.equal(Core.hasMoves(board), false);
});

test('满盘但存在相邻相同数字时仍可移动', () => {
  const board = [
    [2, 2, 4, 8],
    [4, 8, 16, 32],
    [2, 4, 8, 16],
    [4, 8, 16, 32],
  ];
  assert.equal(Core.hasMoves(board), true);
});

test('有空格时一定可以移动', () => {
  assert.equal(Core.hasMoves(Core.emptyBoard(4)), true);
});

test('emptyCells 返回全部空位坐标', () => {
  const board = Core.emptyBoard(4);
  board[0][0] = 2;
  const cells = Core.emptyCells(board);
  assert.equal(cells.length, 15);
  assert.equal(cells.some(([r, c]) => r === 0 && c === 0), false);
});

test('随机对局模糊测试：总和与方块数守恒', () => {
  const dirs = ['left', 'right', 'up', 'down'];
  let board = Core.emptyBoard(4);
  const open = Core.emptyCells(board);
  for (let i = 0; i < 2; i++) {
    const [r, c] = open.splice(Math.floor(Math.random() * open.length), 1)[0];
    board[r][c] = 2;
  }

  for (let step = 0; step < 2000; step++) {
    const dir = dirs[Math.floor(Math.random() * dirs.length)];
    const before = JSON.stringify(board);
    const plan = Core.planMove(board, dir);

    // 合并只改变布局和分数，棋盘上的数字总和不变
    assert.equal(sum(plan.next), sum(board), `第 ${step} 步总和不等`);
    assert.equal(count(plan.next), count(board) - plan.merges.length, `第 ${step} 步方块数不等`);
    assert.equal(plan.changed, before !== JSON.stringify(plan.next), `第 ${step} 步 changed 判定错误`);
    plan.next.flat().forEach((v) => assert.ok(v === 0 || isPow2(v), `非法数字 ${v}`));
    plan.merges.forEach((m) => assert.equal(plan.next[m.r][m.c], m.value));
    assert.equal(plan.merges.reduce((acc, m) => acc + m.value, 0), plan.gained);
    plan.slides.forEach((s) => assert.ok(s.value > 0));

    board = plan.next;

    // 真实游戏里只有移动成功才会生成新方块；这里也只在 changed 时生成
    if (!plan.changed) continue;
    if (!Core.hasMoves(board)) break;

    const empties = Core.emptyCells(board);
    const [r, c] = empties[Math.floor(Math.random() * empties.length)];
    board[r][c] = Math.random() < 0.9 ? 2 : 4;
  }
});

test('合并后的最大数字可被检测（胜利条件）', () => {
  const board = [
    [1024, 1024, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ];
  const plan = Core.planMove(board, 'left');
  assert.equal(Core.maxValue(plan.next), 2048);
});

test('growBoard：4×4 扩成 5×5，原方块位置与数值不变', () => {
  const board = [
    [2, 4, 8, 16],
    [32, 64, 128, 256],
    [512, 1024, 2, 4],
    [8, 16, 32, 64],
  ];
  const grown = Core.growBoard(board);
  assert.equal(grown.length, 5);
  grown.forEach((row) => assert.equal(row.length, 5));
  same(grown.slice(0, 4).map((row) => row.slice(0, 4)), board);
  same(grown.slice(0, 4).map((row) => row[4]), [0, 0, 0, 0]);
  same(grown[4], [0, 0, 0, 0, 0]);
  assert.equal(sum(grown), sum(board));
  assert.equal(board.length, 4, 'growBoard 不应修改原棋盘');
});

test('growBoard 后按 5×5 规则向左合并', () => {
  const board = Core.growBoard([
    [2, 2, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ]);
  const plan = Core.planMove(board, 'left');
  same(plan.next[0], [4, 0, 0, 0, 0]);
  assert.equal(plan.gained, 4);
});

test('5×5 棋盘向上合并', () => {
  const board = [
    [0, 2, 0, 0, 0],
    [0, 2, 0, 0, 0],
    [0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0],
  ];
  const plan = Core.planMove(board, 'up');
  same(plan.next.map((row) => row[1]), [4, 0, 0, 0, 0]);
});

test('maxPosition 定位最大块', () => {
  const max = Core.maxPosition([
    [0, 4],
    [2, 4],
  ]);
  assert.equal(max.value, 4);
  assert.equal(max.r, 0);
  assert.equal(max.c, 1);
});

test('growBoard 可朝远离最大块的方向扩盘，最大块仍在原角落', () => {
  const board = [
    [2, 4, 8, 16],
    [32, 64, 128, 256],
    [512, 1024, 2, 4],
    [8, 16, 32, 2048],
  ];
  const max = Core.maxPosition(board);
  assert.equal(max.value, 2048);
  assert.equal(max.r, 3);
  assert.equal(max.c, 3);

  const grown = Core.growBoard(board, 'top', 'left');
  assert.equal(grown.length, 5);
  assert.equal(grown[0].filter((v) => v !== 0).length, 0, '顶部是新空行');
  assert.equal(grown.every((row) => row[0] === 0), true, '左侧是新空列');
  assert.equal(grown[4][4], 2048, '最大块应留在右下角');
  assert.equal(grown[1][1], 2);
  assert.equal(grown[4][1], 8);
  assert.equal(sum(grown), sum(board));
});

console.log('');
if (failures.length) {
  console.log(`${passed} 通过，${failures.length} 失败：${failures.join('、')}`);
  process.exit(1);
}
console.log(`全部 ${passed} 项测试通过`);
