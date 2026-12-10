import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const skill = fileURLToPath(new URL('../', import.meta.url));
// Skill 名稱（資料夾名稱是 C-機器人工坊與對戰，打包成 zip 時才用這個名稱當資料夾）
const SKILL_NAME = 'arena-ui-threejs-battle';
// 往上找到有 package.json 的資料夾當專案根目錄，Skill 資料夾搬到哪裡都能執行
function findRoot(start) {
  let dir = resolve(start);
  while (!existsSync(resolve(dir, 'package.json'))) {
    const parent = dirname(dir);
    if (parent === dir) throw new Error('找不到專案根目錄（package.json），請在專案資料夾裡執行');
    dir = parent;
  }
  return dir + sep;
}
const root = findRoot(skill);
const args = process.argv.slice(2);
if (args.length && (args.length !== 1 || !['--require-modern', '--allow-legacy'].includes(args[0]))) {
  console.error('用法：node verify-arena-ui.mjs [--require-modern | --allow-legacy]');
  process.exit(2);
}
const requiredModern = !args.includes('--allow-legacy');
const totals = { PASS: 0, FAIL: 0, SKIP: 0, MANUAL: 0 };
const docs = ['SKILL.md', 'references/ui-and-assets.md', 'references/battle-lifecycle-and-testing.md'];
const ui = [
  'art', 'audio-manager', 'audio-synth', 'battle-effects', 'battle-result', 'collection',
  'components', 'effect-preferences', 'home', 'learning-flow', 'nickname-catalog', 'nickname-editor',
  'robot-catalog', 'skill-card', 'skill-reward', 'workshop',
];
const idList = ['classic', 'dragon', 'rabbit', 'shadow', 'angel', 'titan', 'cat', 'cosmic'];
// 基準來自 13-1C-7 外部原圖與匯入檔的獨立 SHA-256 比對。
const assets = {
  dimension: '9709257a628e8ad71d11bf5707da342936aba5d2b04ff97888cf54128ca7c7be',
  fire: 'f972b1c6b3cabd54c6f30bf291906d3ffd4becb1bda97cc229eb1955474d3110',
  ice: '28acbc9d633c0a4339a9b18ef66ac39b04a7b9be2412bb7a9d2d08963fa0643f',
  lightning: 'f5f88cd5d9e8fb9a8d7bbbfaaca2fdaf5d9ef2108abe80706baed5c46fc8a86c',
  matrix: 'c606f6e8c2552c436329a69a9e978700c687391751a9c7da58c75b319af4c6b8',
  quantum: '72fbf6a48db73e8d0d0cc2459446348b90385b2859f7fb265991df64fe2a58d3',
  star: 'fe736c2bc7e1b815f1c70cca69c57f46cfc4d6f68e3e4ef542d296f2fd887f33',
  time: '440d87c5017604d493abbd1b85fab0b8dbe35560eaac1efb0af88595e96bf921',
};
const totem = (name) => 'public/assets/skills/skill-' + name + '.webp';
const modernFiles = ['public/css/collection.css', 'public/css/skill-card.css',
  'public/js/ui/skill-motion.js', ...Object.keys(assets).map(totem)];
const rootPath = (path) => resolve(root, path);
const text = (path) => readFileSync(rootPath(path), 'utf8');
const importUi = (name) => import(pathToFileURL(rootPath('public/js/ui/' + name + '.js')).href);

function record(status, name, detail = '') {
  totals[status] += 1;
  console.log('[' + status + '] ' + name + (detail ? '｜' + detail : ''));
}

async function check(name, validate) {
  try {
    record('PASS', name, await validate());
  } catch (error) {
    record('FAIL', name, (error.message || String(error)).replaceAll(root, './'));
  }
}

function requirePaths(paths) {
  const missing = paths.filter((path) => !existsSync(rootPath(path)));
  assert.equal(missing.length, 0, '缺少 ' + missing.join('、'));
}

function webpHeader(file) {
  assert(file.length >= 30 && file.toString('ascii', 0, 4) === 'RIFF' &&
    file.toString('ascii', 8, 16) === 'WEBPVP8X', '透明 WebP 應具 RIFF／WEBP／VP8X 標頭');
  assert.equal(file.readUInt32LE(4) + 8, file.length, 'RIFF 長度與檔案不符');
  assert.equal(file.readUInt32LE(16), 10, 'VP8X 長度異常');
  return [file.readUIntLE(24, 3) + 1, file.readUIntLE(27, 3) + 1, Boolean(file[20] & 0x10)];
}

await check('三份 Skill 文件', () => requirePaths(docs.map((p) => relative(root, resolve(skill, p)))));
await check('YAML frontmatter、描述、名稱', () => {
  const md = readFileSync(resolve(skill, 'SKILL.md'), 'utf8').replaceAll('\r\n', '\n');
  const found = md.match(/^---\nname: ([a-z0-9]+(?:-[a-z0-9]+)*)\ndescription: >-\n((?:  [^\n]+\n)+)---\n/);
  assert(found, '預期 name 及折疊區塊 description 的 YAML frontmatter');
  assert.equal(found[1], SKILL_NAME);
  assert(found[1].length < 64 && found[2].trim(), '名稱或描述無效');
});
await check('相對連結可讀', () => {
  let count = 0;
  for (const path of docs) {
    const doc = resolve(skill, path);
    for (const match of readFileSync(doc, 'utf8').matchAll(/\]\(([^)]+)\)/g)) {
      const [target] = match[1].split('#');
      if (!target || /^[a-z]+:/i.test(target)) continue;
      const link = resolve(dirname(doc), decodeURIComponent(target));
      assert(link.startsWith(resolve(root) + sep) && existsSync(link), path + ' 失效連結 ' + target);
      count++;
    }
  }
  assert(count > 0, '沒有可檢查的相對連結');
  return count + ' 個檔案連結，未檢查章節錨點';
});
await check('Skill 文件敏感字串掃描', () => {
  const restricted = /[A-Z]:[/\\]|\/(?:Users|home)\/[\w.-]+\/|\\\\[A-Za-z0-9_.-]+\\[A-Za-z0-9_.-]+|BEGIN (?:RSA |EC )?PRIVATE KEY|AIza[\w-]{33}|gh[pousr]_[\w]{20,}|eyJ[\w-]{12,}\.[\w-]{10,}\.[\w-]{10,}/i;
  for (const path of docs) assert(!restricted.test(readFileSync(resolve(skill, path), 'utf8')), path + ' 有疑似本機路徑或憑證');
});
await check('核心 UI、API 邊界位置與樣式存在', () => {
  requirePaths(['public/index.html', 'public/css/variables.css', 'public/css/ui.css',
    'public/css/scenes.css', 'public/js/battle.js', 'public/js/api.js', 'public/js/battle-rules.js',
    ...ui.map((name) => 'public/js/ui/' + name + '.js')]);
});
await check('設計變數載入與代表樣式引用', () => {
  assert.match(text('public/index.html'), /href=["']\/css\/variables\.css["']/);
  const variables = text('public/css/variables.css');
  assert.match(variables, /--touch\s*:/);
  for (const path of ['ui', 'game', 'battle', 'scenes']) {
    assert.match(text('public/css/' + path + '.css'), /var\(--[\w-]+/, path + ' 未發現設計變數引用');
  }
  return '確認載入和引用，未判定所有宣告或實際畫面';
});
await check('已核准套件範圍與 Three.js 靜態掃描', () => {
  const pkg = JSON.parse(text('package.json'));
  for (const group of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
    for (const name of Object.keys(pkg[group] ?? {})) assert.equal(name, 'firebase-admin', '待確認依賴 ' + name);
  }
  assert.doesNotMatch(text('public/index.html'), /(?:three(?:\.min)?\.js|three@)/i);
  for (const path of ['public/js/battle.js', ...ui.map((name) => 'public/js/ui/' + name + '.js')]) {
    assert.doesNotMatch(text(path), /\b(?:import\s*\(\s*|from\s*)["'](?:three(?:\/|["'])|[^"']*(?:three\.module\.js|three@))/i, path);
  }
});
await check('角色目錄與十種實體素材', async () => {
  const { ROBOT_CATALOG } = await importUi('robot-catalog');
  assert.deepEqual(ROBOT_CATALOG.map(({ id }) => id).sort(), [...idList].sort());
  assert.equal(ROBOT_CATALOG.flatMap(({ variants }) => variants).length, 10);
  for (const { id, variants } of ROBOT_CATALOG) {
    assert.deepEqual(variants.map(({ skin }) => skin).sort(), id === 'classic' ? ['blue', 'green', 'red'] : ['original'], id);
    for (const { src } of variants) {
      assert.match(src, /^\/assets\/[\w/-]+\.webp$/, id);
      requirePaths(['public' + src]);
    }
  }
});
await check('不合法角色、造型與舊版資料的 fallback', async () => {
  const { resolveRobotArt } = await importUi('robot-catalog');
  assert.equal(resolveRobotArt({ robotId: 'invalid', robotSkin: 'invalid' }).id, 'classic');
  assert.equal(resolveRobotArt({ robotId: 'invalid', robotSkin: 'invalid' }).skin, 'blue');
  assert.equal(resolveRobotArt({ robotId: 'dragon', robotSkin: 'invalid' }).skin, 'original');
  for (const skin of ['blue', 'red', 'green']) {
    assert.equal(resolveRobotArt({ robotSkin: skin }).skin, skin);
    assert.equal(resolveRobotArt(skin).skin, skin);
  }
});
await check('三組安全詞庫及 64,000 種唯一組合', async () => {
  const { NICKNAME_PARTS, getNickname } = await importUi('nickname-catalog');
  assert.deepEqual(NICKNAME_PARTS.map(({ words }) => words.length), [40, 40, 40]);
  const names = new Set();
  for (let a = 0; a < 40; a++) for (let b = 0; b < 40; b++) for (let c = 0; c < 40; c++) {
    const name = getNickname({ indices: [a, b, c] });
    assert.match(name, /^\p{Script=Han}+$/u, '詞庫輸出含不允許的符號');
    names.add(name);
  }
  assert.equal(names.size, 64_000);
  return '40 × 40 × 40，呼叫正式 getNickname()';
});
await check('舊暱稱格式及鎖定行為', async () => {
  const { getNickname, createNicknameDraft, formatRobotNickname, toggleNicknameLock, shuffleNickname } = await importUi('nickname-catalog');
  const { ROBOT_NAMES } = await import(pathToFileURL(rootPath('public/js/mock-data.js')).href);
  assert(ROBOT_NAMES.length > 0, '舊版預設名稱不可為空');
  for (const name of ROBOT_NAMES) assert.equal(getNickname(createNicknameDraft(name)), name);
  assert.equal(formatRobotNickname('閃亮・星光・隊長'), '閃亮星光隊長');
  const draft = toggleNicknameLock(createNicknameDraft('閃亮星光隊長'), 1);
  const shuffled = shuffleNickname(draft, () => .58);
  assert.equal(shuffled.indices[1], draft.indices[1]);
  assert.notDeepEqual(shuffled.indices, draft.indices);
});

const modern = modernFiles.some((p) => existsSync(rootPath(p))) ||
  ['public/js/ui/skill-card.js', 'public/js/ui/robot-catalog.js', 'public/index.html'].some((p) =>
    existsSync(rootPath(p)) && /classifySkillUnit|englishName|\/css\/skill-card\.css/.test(text(p)));
if (modern || requiredModern) {
  await check('新版必要檔案完整', () => requirePaths(modernFiles));
  await check('正式中英文名與玩家暱稱分離', async () => {
    const { ROBOT_CATALOG, getRobotCharacter } = await importUi('robot-catalog');
    for (const { id, label, englishName } of ROBOT_CATALOG) {
      assert.match(label, /\p{Script=Han}/u, id);
      assert.match(englishName, /^[A-Za-z][A-Za-z ]+$/, id);
      assert.notEqual(getRobotCharacter(id).label, '閃亮星光隊長');
    }
    assert.equal(new Set(ROBOT_CATALOG.map((r) => r.label)).size, 8);
    const home = text('public/js/ui/home.js');
    assert.match(home, /robot-formal-name/);
    assert.match(home, /formatRobotNickname\(robot\.robotName\)/);
    return '目錄不以玩家暱稱取名，首頁使用不同欄位';
  });
  for (const [name, sha] of Object.entries(assets)) {
    await check('圖騰 ' + name + ' 格式、尺寸、容量與 SHA-256', () => {
      const data = readFileSync(rootPath(totem(name)));
      assert.deepEqual(webpHeader(data), [384, 384, true]);
      assert(data.length < 100_000, '超過單張容量規範');
      assert.equal(createHash('sha256').update(data).digest('hex'), sha, '與已驗證原素材雜湊不符');
      return data.length + ' bytes，WebP 標頭透明旗標，未執行完整解碼';
    });
  }
  await check('八圖騰來源與條款紀錄', () => {
    const credits = text('public/assets/CREDITS.md');
    assert.match(credits, /skills\/skill-\*\.webp/);
    assert.match(credits, /ChatGPT 圖像生成/);
    assert.match(credits, /https:\/\/openai\.com\/policies\/terms-of-use\//);
  });
  await check('八分類與二十四種星級資料組合', async () => {
    const { SKILL_VISUALS, applySkillFrame } = await importUi('skill-card');
    assert.deepEqual(Object.keys(SKILL_VISUALS).sort(), Object.keys(assets).sort());
    const css = text('public/css/skill-card.css');
    const combos = new Set();
    for (const kind of Object.keys(SKILL_VISUALS)) for (const tier of [1, 2, 3]) {
      const classes = new Set();
      const element = { dataset: {}, classList: classes };
      applySkillFrame(element, tier);
      assert(classes.has('skill-frame'));
      assert.equal(element.dataset.difficulty, String(tier));
      assert(css.includes('[data-difficulty="' + tier + '"]'), '缺少星級 CSS 選擇器');
      combos.add(kind + ':' + element.dataset.difficulty);
      applySkillFrame(element, undefined);
      assert(!('difficulty' in element.dataset), '無效難度殘留');
    }
    assert.equal(combos.size, 24);
    return '檢查資料組合與星級標記，畫面外觀另驗';
  });
  await check('分類優先、混合及未知單元 fallback', async () => {
    const { classifySkillUnit } = await importUi('skill-card');
    const cases = [
      ['加減法', 'lightning'], ['乘法', 'fire'], ['除法', 'ice'], ['分數除法', 'dimension'],
      ['小數乘法', 'quantum'], ['三角形面積', 'matrix'], ['單位換算', 'time'], ['百分率與分數', 'star'],
      ['植樹問題', 'star'], ['整數四則混合運算', 'star'], ['整數加法和乘法', 'star'],
      ['陌生單元', 'star'], ['', 'star'], [null, 'star'], [undefined, 'star'],
    ];
    for (const [unit, expected] of cases) assert.equal(classifySkillUnit(unit), expected, '單元 ' + String(unit));
    return cases.length + ' 組資料，呼叫正式分類函式';
  });
  record('MANUAL', '收藏室日期及異常列行為', '以瀏覽器測合法日期、非閏年 2 月 29 日、閏日、無效日期置後與穩定排序、null、undefined 及異常列；日期函式未公開，需經 createCollection() 驗證');
} else {
  record('SKIP', '新版正式名、圖騰、星級與分類', '已明確使用 --allow-legacy，且此版本無新版入口、資料或資產');
  record('SKIP', '新版收藏室日期及異常列', '此版本無新版收藏室');
}

await check('前端呼叫 API 及對戰裁決邊界靜態掃描', () => {
  const home = text('public/js/ui/home.js');
  const battle = text('public/js/battle.js');
  assert.match(home, /from ['"]\.\.\/api\.js['"]/);
  assert.match(battle, /from ['"]\.\/api\.js['"]/);
  assert.match(battle, /from ['"]\.\/battle-rules\.js['"]/);
  assert.match(battle, /\brules\.applyResult\(/);
  for (const path of ['public/js/battle.js', ...ui.map((name) => 'public/js/ui/' + name + '.js')]) {
    const source = text(path);
    assert.doesNotMatch(source, /\b(?:fetch|XMLHttpRequest)\s*\(|firebase\/firestore|\/api\//, '有直接請求的線索：' + path);
    assert.doesNotMatch(source, /\b(?:innerHTML|outerHTML)\s*[:=]|\binsertAdjacentHTML\s*\(|\beval\s*\(/, '有 HTML／程式注入入口的線索：' + path);
    assert.doesNotMatch(source, /BEGIN (?:RSA |EC )?PRIVATE KEY|AIza[\w-]{33}|gh[pousr]_[\w]{20,}|\/answers\/|(?:question|draft)\??\.answer\b/, '有私有資料引用的線索：' + path);
  }
  return '只核對靜態線索，不能證明完全無資料洩漏';
});
if (existsSync(rootPath('public/js/battle-rules.js')) && /questionIds|OUT_OF_QUESTIONS/.test(text('public/js/battle-rules.js'))) {
  await check('對戰規則層：題號格式、雙方出題紀錄及耗盡結算', async () => {
    const rules = await import(pathToFileURL(rootPath('public/js/battle-rules.js')).href);
    const uid = 'student-test';
    const ids = ['q_a', 'q_b', 'q_c'];
    const start = (questionIds) => rules.createBattle(uid, { questionIds, now: 0 });
    assert.throws(() => start(['q_a', 'q_b', 'cpu_c']));
    assert.throws(() => start(['q_a', 'q_b', 3]));
    assert.throws(() => start(['q_a', 'q_b', 'q_b']));
    let state = start([...ids, 'q_c']);
    assert.deepEqual(state.playerQuestionIds, ids);
    const question = (questionId) => ({ questionId, text: '測試', difficulty: 1 });
    const play = (id, correct) => {
      state = rules.applyResult(rules.chooseQuestion(state, question(id), { now: 0 }), correct, { now: 1 });
    };
    play('q_a', false);
    play('q_b', true);
    assert.deepEqual(state.usedQuestionIdsBy, { [uid]: ['q_a'], [rules.COMPUTER]: ['q_b'] });
    assert.deepEqual(rules.unusedQuestions(state, ids.map(question)).map((q) => q.questionId), ['q_b', 'q_c']);
    play('q_b', true);
    play('cpu_2', true);
    play('q_c', true);
    assert.equal(state.endReason, undefined);
    play('cpu_3', true);
    assert.equal(state.phase, rules.PHASE.FINISHED);
    assert.equal(state.endReason, rules.END_REASON.OUT_OF_QUESTIONS);
    assert.equal(state.winner, uid);
    return '直接呼叫規則模組，使用離線測試資料';
  });
} else {
  record('SKIP', '對戰規則層：題庫耗盡契約', '此舊版規則尚無 questionIds 契約');
}
const battleSource = existsSync(rootPath('public/js/battle.js')) ? text('public/js/battle.js') : '';
if (/\bcreateBattle\(\s*player\s*\)/.test(battleSource) && !/\bquestionIds\b/.test(battleSource)) {
  record('SKIP', '前端整合：題庫耗盡至結算', '已知呼叫點仍只傳 player，尚未傳入學生題庫');
} else {
  record('MANUAL', '前端整合：題庫耗盡至結算', '以瀏覽器驗證三題用完、比血量、結算呈現和再戰重置');
}

record('MANUAL', '動態模式、目標缺失與安靜清理', '完整／輕量／減少動態；目標為 null、undefined 或無 animate；同模式勝負、倒數與操作一致');
record('MANUAL', '鍵盤、焦點、觸控及五種視窗', '1440×1000、1024×768、768×1024、390×844、360×640；主要操作區至少 48×48 CSS px');
record('MANUAL', '場景及音效生命週期', '競技場與收藏室各十次進出；動畫、timer、RAF、監聽器、粒子、單一 AudioContext、排程、靜音及音量');
record('MANUAL', '資料隔離與無障礙實機', '離場、登出、換帳號、API／私有答案隔離、實體裝置與螢幕閱讀器；正式 API 另安排受控驗收');
record('MANUAL', '實際渲染、WebP 解碼與效能', '目視檢查 24 種與長題；Edge 解碼、取樣排版及影格，另記樣本數及環境');
console.log('\n總計 ' + Object.entries(totals).map(([key, value]) => key + '=' + value).join('　'));
process.exitCode = totals.FAIL ? 1 : 0;
