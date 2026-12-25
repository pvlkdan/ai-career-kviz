'use strict';

/**
 * Независимый набор QA: границы, жизненный цикл, иммутабельность,
 * согласованность данных и статический разбор интерфейса без браузера.
 * Не повторяет tests/logic.test.js — проверяет то, чего там нет.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const logic = require('../js/logic.js');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

const HTML = read('index.html');
const CSS = read('css/styles.css');
const UI = read('js/ui.js');
const LOGIC = read('js/logic.js');
const DATA = read('js/data.js');
const METRIKA = read('js/metrika.js');
const CHECK_SH = read('scripts/check.sh');

/* ---------- Границы и мусорные входы ---------- */

test('QA: clamp устойчив к мусорным типам', () => {
  const junk = [
    { input: true, expected: 0 },
    { input: false, expected: 0 },
    { input: [7], expected: 0 },
    { input: {}, expected: 0 },
    { input: '', expected: 0 },
    { input: '7', expected: 0 },
    { input: '7.6', expected: 0 },
    { input: Infinity, expected: 0 },
    { input: -Infinity, expected: 0 },
    { input: NaN, expected: 0 },
    { input: -1, expected: 0 },
    { input: -0.4, expected: 0 },
    { input: 11, expected: 11 },
    { input: 15, expected: 15 },
    { input: 16, expected: 15 },
    { input: 100, expected: 15 },
    { input: 9.5, expected: 10 },
    { input: 14.5, expected: 15 },
    { input: 4.4, expected: 4 },
    { input: 4.5, expected: 5 }
  ];
  junk.forEach(({ input, expected }) => {
    assert.equal(logic.clamp(input), expected, `clamp(${String(input)})`);
  });
  assert.equal(logic.MAX_STAT, 15, 'MAX_STAT должен быть 15');
  assert.equal(logic.MAX_RNT, 10, 'MAX_RNT должен быть 10');
  assert.equal(logic.clamp(11, logic.MAX_RNT), 10, 'clamp(11, MAX_RNT)');
  assert.equal(logic.clamp(100, logic.MAX_RNT), 10, 'clamp(100, MAX_RNT)');
  assert.equal(logic.clamp(-1, logic.MAX_RNT), 0, 'clamp(-1, MAX_RNT)');
});

test('QA: clamp идемпотентен и не даёт -0', () => {
  [0, 1, 5, 9, 10, 12, 15, -3, 12].forEach((value) => {
    const once = logic.clamp(value);
    assert.equal(logic.clamp(once), once);
    assert.ok(!Object.is(once, -0), `clamp(${value}) вернул -0`);
  });
});

test('QA: verdictOf согласован с clamp на дробных', () => {
  assert.equal(logic.verdictOf(3.5), logic.verdictOf(4));
  assert.equal(logic.verdictOf(7.5), logic.verdictOf(8));
  assert.equal(logic.verdictOf(-1), logic.verdictOf(0));
});

/* ---------- Жизненный цикл ---------- */

test('QA: ход после завершения игры невозможен и состояние не меняется', () => {
  let state = logic.createGame('analyst');
  for (let i = 0; i < logic.ROUNDS.length; i += 1) {
    state = logic.applyChoice(state, 0);
  }
  const frozen = JSON.parse(JSON.stringify(state));
  assert.throws(() => logic.applyChoice(state, 0), TypeError);
  assert.deepEqual(state, frozen, 'после исключения состояние изменилось');
});

test('QA: состояние с несуществующим раундом отвергается', () => {
  [99, -1, logic.ROUNDS.length].forEach((round) => {
    const state = { ...logic.createGame('smm'), round, finished: false };
    assert.throws(() => logic.applyChoice(state, 0), TypeError, `round=${round}`);
  });
});

test('QA: applyChoice детерминирован при повторном вызове', () => {
  const state = { ...logic.createGame('designer'), round: 2 };
  const a = logic.applyChoice(state, 1);
  const b = logic.applyChoice(state, 1);
  assert.deepEqual(a, b);
});

test('QA: дельта в getResults считается от старта роли, а не от нуля', () => {
  logic.ROLES.forEach((role) => {
    const state = logic.createGame(role.id);
    logic.getResults(state).forEach((item) => {
      assert.equal(item.delta, 0, `${role.id}/${item.key}: дельта на старте не ноль`);
      assert.equal(item.value, role.start[item.key]);
    });
  });
});

/* ---------- Иммутабельность ---------- */

test('QA: данные глубоко заморожены', () => {
  assert.throws(() => {
    logic.ROLES[0].start.exp = 10;
  }, TypeError);
  assert.throws(() => {
    logic.ROUNDS[0].options[0].effect.exp = 10;
  }, TypeError);
  assert.throws(() => {
    logic.VERDICTS.push({ upTo: 10, text: 'x' });
  }, TypeError);
});

test('QA: getResults не мутирует состояние и возвращает новый массив', () => {
  const state = { ...logic.createGame('strategist'), round: 3, finished: true };
  const snapshot = JSON.parse(JSON.stringify(state));
  const first = logic.getResults(state);
  const second = logic.getResults(state);
  assert.deepEqual(state, snapshot);
  assert.notEqual(first, second);
  assert.notEqual(first[0], second[0]);
});

/* ---------- maxReachable против полного перебора ---------- */

test('QA: maxReachable совпадает с агрегатом visitReachableStates и кэшируется', () => {
  const roleId = 'copywriter';
  const aggregateMax = { exp: -1, adap: -1, res: -1 };
  let terminals = 0;
  logic.visitReachableStates(roleId, (state) => {
    if (!state.finished) {
      return;
    }
    terminals += 1;
    logic.KEYS.forEach((key) => {
      if (state[key] > aggregateMax[key]) {
        aggregateMax[key] = state[key];
      }
    });
  });
  assert.ok(terminals > 0, 'у роли не найдено терминальных состояний');

  let checks = 0;
  logic.KEYS.forEach((key) => {
    const first = logic.maxReachable(roleId, key);
    const second = logic.maxReachable(roleId, key);
    assert.equal(first, aggregateMax[key], `${roleId}/${key}`);
    assert.equal(second, first, `кэш ${roleId}/${key} изменил результат`);
    checks += 1;
  });
  assert.equal(checks, 3);
});

/* ---------- Целостность данных ---------- */

test('QA: структура данных соответствует схеме', () => {
  assert.equal(logic.ROLES.length, 10);
  assert.equal(logic.ROUNDS.length, 10, 'в версии 2.0 должно быть 10 раундов');
  assert.deepEqual(
    logic.ROUNDS.map((round) => round.id),
    [
      'ai-arrived', 'budget-cut', 'new-demands',
      'team-sabotage', 'unknown-project', 'new-leadership', 'infonoise-fatigue',
      'stay-or-leave', 'project-failure', 'horizon-2-3-years'
    ],
    'идентификаторы и порядок раундов'
  );
  assert.equal(
    new Set(logic.ROUNDS.map((round) => round.id)).size,
    10,
    'id раундов должны быть уникальны'
  );
  const optionCounts = [4, 4, 5, 4, 4, 4, 4, 4, 4, 5];

  logic.ROUNDS.forEach((round, index) => {
    assert.ok(round.id, `раунд ${index}: нет id`);
    assert.ok(round.title.trim(), `раунд ${index}: пустой title`);
    assert.ok(round.desc.trim(), `раунд ${index}: пустой desc`);
    assert.equal(round.options.length, optionCounts[index], `раунд ${index}: вариантов не ${optionCounts[index]}`);

    round.options.forEach((option, optionIndex) => {
      const where = `раунд ${index}, вариант ${optionIndex}`;
      assert.ok(option.text.trim(), `${where}: пустой текст`);
      assert.ok(option.quote.trim(), `${where}: пустая реплика`);
      assert.deepEqual(
        Object.keys(option.effect).sort(),
        ['adap', 'exp', 'res'],
        `${where}: состав эффекта`
      );
      const values = Object.values(option.effect);
      values.forEach((value) => {
        assert.ok(Number.isInteger(value), `${where}: нецелая дельта ${value}`);
        assert.ok(Math.abs(value) <= 3, `${where}: дельта ${value} выходит за ±3`);
      });
      assert.ok(values.some((value) => value > 0), `${where}: нет ни одного плюса`);
    });
  });
});

test('QA: у ролей заполнены все текстовые поля', () => {
  logic.ROLES.forEach((role) => {
    ['id', 'name', 'desc', 'strength'].forEach((field) => {
      assert.equal(typeof role[field], 'string', `${role.id}: ${field} не строка`);
      assert.ok(role[field].trim().length > 0, `${role.id}: пустое поле ${field}`);
    });
  });
});

test('QA: кластеры ролей полные и согласованы с раундами', () => {
  const roleIds = logic.ROLES.map((role) => role.id).sort();
  const mappedIds = Object.keys(logic.ROLE_CLUSTERS).sort();
  assert.deepEqual(mappedIds, roleIds, 'не все роли привязаны к кластерам');

  const clusterIds = Object.keys(logic.CLUSTERS).sort();
  assert.deepEqual(clusterIds, ['content', 'data', 'product']);

  Object.entries(logic.CLUSTERS).forEach(([clusterId, cluster]) => {
    assert.equal(cluster.id, clusterId, `${clusterId}: id кластера не совпадает с ключом`);
    assert.ok(cluster.label.trim(), `${clusterId}: пустая подпись`);
    assert.deepEqual(
      Object.keys(cluster.rounds).sort(),
      logic.ROUNDS.slice(0, 3).map((round) => round.id).sort(),
      `${clusterId}: кластерные тексты заданы только для раундов 1–3 (ADR-005)`
    );
    Object.entries(cluster.rounds).forEach(([roundId, text]) => {
      assert.equal(typeof text, 'string', `${clusterId}/${roundId}: текст не строка`);
      assert.ok(text.trim().length > 0, `${clusterId}/${roundId}: пустой текст`);
      assert.equal(/RNT|undefined|NaN/.test(text), false, `${clusterId}/${roundId}: мусор в тексте`);
    });
  });

  logic.ROLES.forEach((role) => {
    assert.ok(
      Object.prototype.hasOwnProperty.call(logic.CLUSTERS, logic.ROLE_CLUSTERS[role.id]),
      `${role.id}: неизвестный кластер`
    );
  });
});

test('QA: UI берёт описание раунда через getRoundDesc, а не напрямую из round.desc', () => {
  assert.ok(/logic\.getRoundDesc\(/.test(UI), 'ui.js не вызывает logic.getRoundDesc');
  assert.equal(/round\.desc\b/.test(UI), false, 'ui.js читает round.desc напрямую');
});

/* ---------- Статический разбор интерфейса ---------- */

test('QA: в ui.js нет innerHTML, eval и document.write', () => {
  assert.equal(/\.innerHTML\s*=/.test(UI), false, 'найден innerHTML');
  assert.equal(/insertAdjacentHTML|document\.write|eval\s*\(|new\s+Function/.test(UI), false);
});

test('QA: все статические id из ui.js есть в разметке', () => {
  const ids = new Set();
  const regex = /byId\('([^']+)'\)/g;
  let match = regex.exec(UI);
  while (match) {
    ids.add(match[1]);
    match = regex.exec(UI);
  }
  ['start-exp', 'start-adap', 'start-res', 'current-exp', 'current-adap', 'current-res'].forEach((id) => ids.add(id));

  assert.ok(ids.size >= 10, `найдено подозрительно мало id: ${ids.size}`);
  ids.forEach((id) => {
    assert.ok(HTML.includes('id="' + id + '"'), `id ${id} используется в ui.js, но отсутствует в index.html`);
  });
});

test('QA: порядок скриптов data → logic → ui', () => {
  const data = HTML.indexOf('js/data.js');
  const logicIndex = HTML.indexOf('js/logic.js');
  const ui = HTML.indexOf('js/ui.js');
  assert.ok(data > -1 && logicIndex > -1 && ui > -1);
  assert.ok(data < logicIndex && logicIndex < ui, 'нарушен порядок подключения');
});

test('QA: интерактив только кнопками, без inline-обработчиков', () => {
  assert.equal(/\sonclick=|\sonchange=/.test(HTML), false, 'найден inline-обработчик');
  const buttons = HTML.match(/<button\b[^>]*>/g) || [];
  assert.ok(buttons.length >= 4);
  buttons.forEach((tag) => {
    assert.ok(/type="button"/.test(tag), `кнопка без type: ${tag}`);
  });
});

test('QA: разметка содержит живые области и скрытие экранов', () => {
  const liveAreas = HTML.match(/aria-live="polite"/g) || [];
  assert.ok(liveAreas.length >= 2, 'меньше двух aria-live');
  assert.ok(/aria-pressed/.test(UI), 'aria-pressed не выставляется');
  assert.ok(/\.hidden\s*=/.test(UI), 'экраны не скрываются через hidden');
  assert.ok(/:focus-visible/.test(CSS), 'нет стиля фокуса');
  assert.ok(/prefers-reduced-motion/.test(CSS), 'не учтён prefers-reduced-motion');
});

/* ---------- Новые элементы версии 1.1 ---------- */

test('QA: дельты скрыты с карточек, эффект рендерится только после выбора', () => {
  assert.equal(/option-card__effect/.test(UI), false, 'в UI остался рендер дельты на карточке');
  assert.equal(/option-card__effect/.test(HTML), false, 'в разметке остался класс дельты');
  assert.equal(/describeEffect/.test(UI), false, 'старый describeEffect не удалён');
  assert.ok(/logic\.diffStates/.test(UI), 'UI не использует фактические дельты');
});

test('QA: прогресс раунда и шкалы сделаны нативным progress', () => {
  assert.ok(/<progress[^>]*id="round-progress"/.test(HTML), 'нет progress раунда');
  assert.ok(/aria-label="Прогресс игры"/.test(HTML), 'у прогресса нет доступного имени');
  assert.ok(/id="reveal"/.test(HTML), 'нет блока раскрытия');
  assert.ok(/id="reveal-title"[^>]*tabindex="-1"/.test(HTML), 'заголовок раскрытия не принимает фокус');

  const nextTag = HTML.match(/<button[^>]*id="btn-next"[^>]*>/);
  assert.ok(nextTag, 'нет кнопки перехода к следующему раунду');
  assert.ok(/type="button"/.test(nextTag[0]), 'кнопка перехода без type="button"');

  assert.ok(/bar\.setAttribute\('aria-label'/.test(UI), 'шкала итогов без aria-label');
  assert.ok(/bar\.max = logic\.MAX_STAT/.test(UI), 'шкала не ограничена MAX_STAT');
});

test('QA: анимация уважает prefers-reduced-motion', () => {
  assert.ok(/requestAnimationFrame/.test(UI), 'нет анимации через requestAnimationFrame');
  assert.ok(/prefers-reduced-motion: reduce/.test(UI), 'UI не проверяет reduced motion');
  assert.ok(/prefers-reduced-motion: reduce/.test(CSS), 'CSS не отключает анимацию');
  assert.ok(/card\.disabled = true/.test(UI), 'карточки не блокируются после выбора');
  assert.ok(/reveal-title'\)\.focus\(\)/.test(UI), 'фокус не переходит на раскрытие');
});

test('QA: CSP-совместимость — без inline-стилей', () => {
  assert.equal(/\sstyle=/.test(HTML), false, 'в разметке появился inline style');
  assert.equal(/setAttribute\(\s*['"]style/.test(UI), false, 'UI ставит style через setAttribute');
  assert.equal(/\.style\./.test(UI), false, 'UI пишет в element.style');
});

/* ---------- Контент версии 1.2 ---------- */

test('QA: выводы и материалы покрывают все роли и навыки', () => {
  logic.ROLES.forEach((role) => {
    logic.KEYS.forEach((key) => {
      const text = logic.CONCLUSIONS[role.id][key];
      assert.equal(typeof text, 'string', `${role.id}/${key}: нет текста`);
      assert.ok(text.trim().length > 20, `${role.id}/${key}: короткий текст`);
      assert.ok(text.includes(role.name), `${role.id}/${key}: нет роли`);
    });
  });

  const supportKeys = ['exp', 'adap', 'res', 'general'];
  assert.deepEqual(Object.keys(logic.SUPPORT_LINKS).sort(), supportKeys.slice().sort());
  supportKeys.forEach((key) => {
    const link = logic.SUPPORT_LINKS[key];
    assert.equal(link.url, 'https://netology.ru/navigation?price=free', `${key}: не каталог`);
    assert.ok(link.id && link.title && link.note, `${key}: неполная запись`);
  });
  assert.ok(logic.MEMES.length >= 8);
});

test('QA: данные выводов, ссылок и мемов заморожены', () => {
  assert.throws(() => {
    logic.CONCLUSIONS.marketer.exp = 'x';
  }, TypeError);
  assert.throws(() => {
    logic.SUPPORT_LINKS.exp.title = 'x';
  }, TypeError);
  assert.throws(() => {
    logic.MEMES.push('x');
  }, TypeError);
});

test('QA: итоги содержат персональный вывод, ссылку и мем', () => {
  assert.ok(/id="outcome-container"/.test(HTML), 'нет контейнера выводов');
  assert.ok(/logic\.getConclusion\(/.test(UI), 'UI не вызывает getConclusion');
  assert.ok(/logic\.getMeme\(/.test(UI), 'UI не вызывает getMeme');
  assert.ok(/link\.target = '_blank'/.test(UI), 'ссылка не открывается в новой вкладке');
  assert.ok(/link\.rel = 'noopener noreferrer'/.test(UI), 'у ссылки нет rel="noopener noreferrer"');
  assert.ok(/outcome\.links\[i\]\.url/.test(UI), 'ссылка не берёт URL из данных');
  assert.ok(/outcome\.links\.length/.test(UI), 'UI не проверяет наличие ссылок');
  assert.ok(/outcome\.links\.forEach\(/.test(UI), 'UI не рендерит все ссылки');
  assert.equal(/outcome\.links\[0\]/.test(UI), false, 'UI хардкодит первую ссылку');
  assert.ok(/outcome\.support/.test(UI), 'UI не проверяет порог поддержки');
});

/* ---------- Контраст ---------- */

function luminance(hex) {
  const clean = hex.replace('#', '');
  const channels = [0, 2, 4].map((i) => parseInt(clean.slice(i, i + 2), 16) / 255);
  const linear = channels.map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrast(a, b) {
  const l1 = luminance(a);
  const l2 = luminance(b);
  const light = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return (light + 0.05) / (dark + 0.05);
}

function token(name) {
  const match = CSS.match(new RegExp('--' + name + ':\\s*(#[0-9a-fA-F]{6})'));
  assert.ok(match, `токен --${name} не найден в css/styles.css`);
  return match[1];
}

test('QA: контраст текста не ниже WCAG AA 4.5:1', () => {
  const pairs = [
    ['#ffffff', token('accent-strong'), 'белый текст на кнопках и сводке'],
    ['#ffffff', token('gray'), 'белый текст на серой карточке'],
    [token('muted'), '#ffffff', 'приглушённый текст на белом'],
    [token('accent-strong'), '#ffffff', 'текст ghost-кнопки на белом'],
    [token('text'), '#ffffff', 'основной текст на белом'],
    [token('accent-strong'), '#eef7f3', 'ссылка поддержки на светлом фоне'],
    [token('muted'), '#eef7f3', 'примечание поддержки на светлом фоне'],
    [token('text'), '#fff8e6', 'текст мема на светлом фоне']
  ];

  pairs.forEach(([fg, bg, label]) => {
    const ratio = contrast(fg, bg);
    assert.ok(ratio >= 4.5, `${label}: ${ratio.toFixed(2)}:1 < 4.5:1`);
  });
});

/* ---------- Версия 1.3.0: целостность данных условий, флагов и реакций ---------- */

function allOptionEntries() {
  return logic.ROUNDS.flatMap((round, roundIndex) =>
    round.options.map((option, optionIndex) => ({ roundIndex, optionIndex, option }))
  );
}

test('QA 1.3.0: у всех 42 вариантов reaction — ключ REACTIONS, rnt целые', () => {
  const entries = allOptionEntries();
  assert.equal(entries.length, 42, 'вариантов должно быть 42 (10 раундов)');
  assert.deepEqual(
    Object.keys(logic.REACTIONS).sort(),
    ['action', 'avoidance', 'reappraisal'],
    'REACTIONS должен содержать ровно avoidance/reappraisal/action'
  );
  assert.deepEqual(
    Object.fromEntries(Object.entries(logic.REACTIONS).map(([name, reaction]) => [name, reaction.rnt])),
    { action: 0, avoidance: 2, reappraisal: -2 },
    'дельты rnt по реакциям'
  );
  Object.entries(logic.REACTIONS).forEach(([name, reaction]) => {
    assert.equal(typeof reaction, 'object', `REACTIONS.${name} не объект`);
    assert.ok(Number.isInteger(reaction.rnt), `REACTIONS.${name}.rnt не целое`);
  });
  entries.forEach(({ roundIndex, optionIndex, option }) => {
    const where = `раунд ${roundIndex + 1}, вариант ${optionIndex}`;
    assert.equal(typeof option.reaction, 'string', `${where}: reaction не строка`);
    assert.ok(
      Object.prototype.hasOwnProperty.call(logic.REACTIONS, option.reaction),
      `${where}: реакция ${option.reaction} отсутствует в REACTIONS`
    );
  });
});

test('QA 1.3.0: RNT_BANDS монотонны, покрывают 0…10, подписи непустые', () => {
  const bands = logic.RNT_BANDS;
  assert.ok(Array.isArray(bands) && bands.length >= 2, 'RNT_BANDS должен быть массивом полос');
  let previous = -1;
  bands.forEach((band, index) => {
    assert.equal(typeof band.id, 'string', `полоса ${index}: id не строка`);
    assert.ok(band.id.trim().length > 0, `полоса ${index}: пустой id`);
    assert.ok(Number.isInteger(band.upTo), `полоса ${index}: upTo не целое`);
    assert.ok(band.upTo > previous, `полоса ${index}: upTo не возрастает (${band.upTo} <= ${previous})`);
    assert.ok(band.upTo >= 0 && band.upTo <= 10, `полоса ${index}: upTo вне 0…10`);
    assert.equal(typeof band.label, 'string', `полоса ${index}: label не строка`);
    assert.ok(band.label.trim().length > 0, `полоса ${index}: пустая подпись`);
    previous = band.upTo;
  });
  assert.equal(bands[0].upTo >= 0, true, 'первая полоса должна начинаться с 0');
  assert.equal(bands[bands.length - 1].upTo, 10, 'последняя полоса должна покрывать 10');
  assert.equal(bands[bands.length - 1].upTo, logic.MAX_RNT, 'MAX_RNT берётся из RNT_BANDS');
  assert.deepEqual(
    bands.map((band) => ({ id: band.id, upTo: band.upTo, label: band.label })),
    [
      { id: 'calm', upTo: 1, label: 'Спокойствие' },
      { id: 'tension', upTo: 3, label: 'Напряжение' },
      { id: 'overload', upTo: 10, label: 'Перегруз' }
    ],
    'полосы напряжения 2.0: 1/3/10'
  );
  bands.forEach((band, index) => {
    assert.equal(typeof band.requirementText, 'string', `полоса ${index}: requirementText не строка`);
    assert.ok(band.requirementText.trim().length > 0, `полоса ${index}: пустой requirementText`);
    assert.equal(/RNT/i.test(band.requirementText), false, `полоса ${index}: RNT в requirementText`);
    assert.equal(/\d/.test(band.requirementText), false, `полоса ${index}: цифра в requirementText`);
  });

  for (let value = 0; value <= 10; value += 1) {
    const expected = bands.find((band) => value <= band.upTo);
    assert.ok(expected, `значение ${value} не попало ни в одну полосу`);
    assert.equal(logic.rntBand({ rnt: value }), expected.id, `rntBand(${value})`);
    assert.equal(logic.rntLabel({ rnt: value }), expected.label, `rntLabel(${value})`);
  }

  assert.ok(Number.isInteger(logic.RNT_BARRIER_AT), 'RNT_BARRIER_AT не целое');
  assert.ok(logic.RNT_BARRIER_AT >= 0 && logic.RNT_BARRIER_AT <= 10, 'RNT_BARRIER_AT вне 0…10');
});

test('QA 1.3.0: FLAGS заполнены, CONDITION_TEXTS без термина RNT и цифр', () => {
  assert.deepEqual(
    Object.keys(logic.FLAGS).sort(),
    ['ai_tools', 'leader_aligned', 'market_leap', 'team_ally'],
    'в версии 2.0 должно быть 4 флага'
  );
  assert.ok(logic.FLAGS.ai_tools, 'нет FLAGS.ai_tools');
  Object.entries(logic.FLAGS).forEach(([id, flag]) => {
    ['label', 'lockText', 'requirementText'].forEach((field) => {
      assert.equal(typeof flag[field], 'string', `флаг ${id}: ${field} не строка`);
      assert.ok(flag[field].trim().length > 0, `флаг ${id}: пустой ${field}`);
      assert.equal(/RNT/i.test(flag[field]), false, `флаг ${id}: термин RNT в ${field}`);
      assert.equal(/undefined|NaN/.test(flag[field]), false, `флаг ${id}: мусор в ${field}`);
    });
  });

  const textKeys = ['barrierLock', 'requirementPrefix', 'conjunction', 'listSeparator', 'degradedHint', 'degradedApplied'];
  textKeys.forEach((key) => {
    const value = logic.CONDITION_TEXTS[key];
    assert.equal(typeof value, 'string', `CONDITION_TEXTS.${key} не строка`);
    assert.ok(value.trim().length > 0, `CONDITION_TEXTS.${key} пустая строка`);
    assert.equal(/RNT/i.test(value), false, `CONDITION_TEXTS.${key}: утечка термина RNT`);
    assert.equal(/\d/.test(value), false, `CONDITION_TEXTS.${key}: цифра в тексте`);
  });
  Object.values(logic.CONDITION_TEXTS).forEach((value) => {
    assert.equal(typeof value, 'string', 'CONDITION_TEXTS: значение не строка');
    assert.equal(/RNT/i.test(value), false, 'CONDITION_TEXTS: термин RNT');
  });
});

test('QA 1.3.0: requires/fallback, ссылки на FLAGS и раунды 4/4/5/4/4/4/4/4/4/5', () => {
  assert.deepEqual(
    logic.ROUNDS.map((round) => round.options.length),
    [4, 4, 5, 4, 4, 4, 4, 4, 4, 5],
    'раунды 4/4/5/4/4/4/4/4/4/5'
  );
  const entries = allOptionEntries();
  assert.equal(entries.length, 42, 'всего вариантов 42');

  let barrierCount = 0;
  let requiresCount = 0;
  let requiresFlagCount = 0;
  let setFlagCount = 0;
  let fallbackCount = 0;

  entries.forEach(({ roundIndex, optionIndex, option }) => {
    const where = `раунд ${roundIndex + 1}, вариант ${optionIndex}`;
    if (option.barrier !== undefined) {
      barrierCount += 1;
      assert.equal(option.barrier, true, `${where}: barrier должен быть true`);
    }
    if (option.setsFlag !== undefined) {
      setFlagCount += 1;
      assert.equal(typeof option.setsFlag, 'string', `${where}: setsFlag не строка`);
      assert.ok(
        Object.prototype.hasOwnProperty.call(logic.FLAGS, option.setsFlag),
        `${where}: setsFlag ${option.setsFlag} отсутствует в FLAGS`
      );
    }
    if (option.requiresFlag !== undefined) {
      requiresFlagCount += 1;
      assert.equal(typeof option.requiresFlag, 'string', `${where}: requiresFlag не строка`);
      assert.ok(
        Object.prototype.hasOwnProperty.call(logic.FLAGS, option.requiresFlag),
        `${where}: requiresFlag ${option.requiresFlag} отсутствует в FLAGS`
      );
    }
    if (option.requires === undefined) {
      return;
    }
    requiresCount += 1;
    assert.equal(typeof option.requires, 'object', `${where}: requires не объект`);
    assert.equal(Array.isArray(option.requires), false, `${where}: requires — массив`);
    assert.ok(Object.keys(option.requires).length > 0, `${where}: пустой requires`);
    Object.keys(option.requires).forEach((key) => {
      assert.ok(
        ['exp', 'adap', 'res', 'maxRnt', 'flag'].includes(key),
        `${where}: лишнее поле requires.${key}`
      );
    });
    ['exp', 'adap', 'res', 'maxRnt'].forEach((key) => {
      if (option.requires[key] !== undefined) {
        assert.ok(Number.isInteger(option.requires[key]), `${where}: requires.${key} не целое`);
      }
    });
    if (option.requires.flag !== undefined) {
      assert.ok(
        Object.prototype.hasOwnProperty.call(logic.FLAGS, option.requires.flag),
        `${where}: requires.flag ${option.requires.flag} отсутствует в FLAGS`
      );
    }
    assert.ok(
      option.fallback && typeof option.fallback === 'object' && !Array.isArray(option.fallback),
      `${where}: при requires отсутствует fallback`
    );
    fallbackCount += 1;
    const fallbackEffect = option.fallback.effect;
    assert.ok(
      fallbackEffect && typeof fallbackEffect === 'object' && !Array.isArray(fallbackEffect),
      `${where}: в fallback нет effect`
    );
    assert.deepEqual(Object.keys(fallbackEffect).sort(), ['adap', 'exp', 'res'], `${where}: состав fallback.effect`);
    const fbValues = Object.values(fallbackEffect);
    fbValues.forEach((value) => {
      assert.ok(Number.isInteger(value), `${where}: fallback.effect не целое (${value})`);
      assert.ok(value >= -3 && value <= 3, `${where}: fallback.effect ${value} вне −3…+3`);
    });
    assert.ok(fbValues.some((value) => value > 0), `${where}: в fallback.effect нет положительной дельты`);
    assert.equal(
      option.fallback.rntDelta,
      1,
      `${where}: fallback.rntDelta должен быть +1 (docs/02-architecture.md §6.2)`
    );
    assert.ok(Number.isInteger(option.fallback.rntDelta), `${where}: fallback.rntDelta не целое`);
  });

  assert.equal(barrierCount, 5, 'барьерных вариантов должно быть 5 (2.1.0)');
  assert.equal(requiresFlagCount, 3, 'замков по флагу должно быть 3 (2.1.0: R3 v5, R5 v4, R10 v5)');
  assert.equal(requiresCount, 14, 'мягких условий с fallback должно быть 14 (2.1.0)');
  assert.equal(setFlagCount, 4, 'флаги должны ставиться в 4 вариантах');
  assert.equal(fallbackCount, 14, 'fallback должен быть у всех 14 мягких условий (2.1.0)');

  const barrierPlaces = entries
    .filter(({ option }) => option.barrier === true)
    .map(({ roundIndex, optionIndex }) => `r${roundIndex + 1}o${optionIndex}`)
    .sort();
  assert.deepEqual(
    barrierPlaces,
    ['r10o2', 'r10o4', 'r3o0', 'r6o3', 'r8o3'],
    'барьеры 2.0'
  );
  const flagLockPlaces = entries
    .filter(({ option }) => option.requiresFlag !== undefined)
    .map(({ roundIndex, optionIndex }) => `r${roundIndex + 1}o${optionIndex}`)
    .sort();
  assert.deepEqual(
    flagLockPlaces,
    ['r10o4', 'r3o4', 'r5o3'],
    'замки по флагу 2.1.0: R3 v5, R5 v4, R10 v5'
  );
  const setFlagMap = {};
  entries.forEach(({ roundIndex, optionIndex, option }) => {
    if (option.setsFlag !== undefined) {
      setFlagMap[option.setsFlag] = `r${roundIndex + 1}o${optionIndex}`;
    }
  });
  assert.deepEqual(
    setFlagMap,
    {
      ai_tools: 'r1o1',
      team_ally: 'r4o3',
      leader_aligned: 'r6o1',
      market_leap: 'r8o3'
    },
    'где ставятся флаги 2.0'
  );

  assert.ok(logic.ROUNDS[2].options[4].requiresFlag, 'пятый вариант раунда 3 без requiresFlag');
  assert.equal(logic.ROUNDS[9].options[4].barrier, true, 'R10 v5 (options[4]) должен иметь barrier');
  assert.equal(logic.ROUNDS[9].options[4].requiresFlag, 'market_leap', 'R10 v5 (options[4]) должен требовать market_leap');

  // Версия 2.1.0: R3 v3 — мягкое adap >= 6, R7 v4 — составное, R9 v4 больше не замок.
  assert.equal(logic.ROUNDS[2].options[2].requiresFlag, undefined, 'R3 v3 (options[2]) не должен быть замком');
  assert.deepEqual(
    logic.ROUNDS[2].options[2].requires,
    { adap: 6 },
    'R3 v3 (options[2]): мягкое условие adap >= 6'
  );
  assert.deepEqual(
    logic.ROUNDS[2].options[2].fallback,
    { effect: { exp: -1, adap: 0, res: 1 }, rntDelta: 1 },
    'R3 v3 (options[2]): fallback −1/0/+1 и rnt +1'
  );
  assert.deepEqual(
    logic.ROUNDS[2].options[2].effect,
    { exp: -1, adap: 0, res: 2 },
    'R3 v3 (options[2]): полный эффект остался −1/0/+2'
  );
  assert.deepEqual(
    logic.ROUNDS[6].options[3].requires,
    { flag: 'ai_tools', maxRnt: 3, adap: 7 },
    'R7 v4 (options[3]): ai_tools, maxRnt <= 3 и adap >= 7'
  );
  assert.equal(logic.ROUNDS[6].options[3].rntCost, 1, 'R7 v4 (options[3]): rntCost 1');
  assert.equal(logic.ROUNDS[8].options[3].requiresFlag, undefined, 'R9 v4 (options[3]) больше не замок');
  assert.deepEqual(
    logic.ROUNDS[8].options[3].requires,
    { adap: 7 },
    'R9 v4 (options[3]): мягкое условие adap >= 7'
  );
  assert.equal(logic.ROUNDS[8].options[3].barrier, undefined, 'R9 v4 (options[3]) не барьер');
  assert.equal(logic.ROUNDS[8].options[3].rntCost, 1, 'R9 v4 (options[3]): rntCost 1');
  assert.deepEqual(
    logic.ROUNDS[8].options[3].fallback,
    { effect: { exp: 1, adap: 0, res: 0 }, rntDelta: 1 },
    'R9 v4 (options[3]): fallback +1/0/0 и rnt +1'
  );
  assert.deepEqual(
    logic.ROUNDS[8].options[3].effect,
    { exp: 1, adap: 1, res: 0 },
    'R9 v4 (options[3]): полный эффект остался +1/+1/0'
  );
  logic.ROUNDS[0].options.forEach((option, index) => {
    assert.equal(option.barrier, undefined, `раунд 1, вариант ${index}: barrier в раунде 1`);
    assert.equal(option.requiresFlag, undefined, `раунд 1, вариант ${index}: requiresFlag в раунде 1`);
  });
});

test('QA 1.3.0: новые константы данных заморожены', () => {
  assert.throws(() => { logic.REACTIONS.action.rnt = 5; }, TypeError, 'REACTIONS.action.rnt мутируется');
  assert.throws(() => { logic.FLAGS.ai_tools.label = 'x'; }, TypeError, 'FLAGS.ai_tools.label мутируется');
  assert.throws(() => { logic.RNT_BANDS[0].upTo = 9; }, TypeError, 'RNT_BANDS[0].upTo мутируется');
  assert.throws(() => { logic.CONDITION_TEXTS.barrierLock = 'x'; }, TypeError, 'CONDITION_TEXTS.barrierLock мутируется');
  assert.throws(() => { logic.ROUNDS[2].options[4].text = 'x'; }, TypeError, 'ROUNDS[2].options[4].text мутируется');
});

/* ---------- Версия 1.3.0: отсутствие утечки скрытой механики (AC-28) ---------- */

function visibleHtmlText(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
}

function jsStringLiterals(source) {
  const withoutComments = source
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1 ');
  const literals = [];
  const regex = /'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`/g;
  let match = regex.exec(withoutComments);
  while (match) {
    literals.push(match[0]);
    match = regex.exec(withoutComments);
  }
  return literals;
}

test('QA 1.3.0: в UI нет термина RNT и числа rnt (AC-28)', () => {
  const visible = visibleHtmlText(HTML);
  assert.equal(/RNT/i.test(visible), false, 'в видимом тексте index.html есть RNT');

  const badgeBlock = HTML.match(/<p\b[^>]*id="tension-badge"[^>]*>[\s\S]*?<\/p>/);
  assert.ok(badgeBlock, 'блок tension-badge не найден');
  const badgeVisible = visibleHtmlText(badgeBlock[0]).trim();
  assert.equal(/RNT/i.test(badgeVisible), false, 'в бейдже есть RNT');
  assert.equal(/\d/.test(badgeVisible), false, `в бейдже есть цифра: ${badgeVisible}`);

  (HTML.match(/\b(?:aria-label|title)="[^"]*"/g) || []).forEach((attr) => {
    assert.equal(/RNT/i.test(attr), false, `атрибут с термином RNT: ${attr}`);
    assert.equal(/\brnt\b/i.test(attr), false, `атрибут с rnt: ${attr}`);
  });

  jsStringLiterals(UI).forEach((literal) => {
    assert.equal(/RNT/i.test(literal), false, `строковый литерал с RNT в ui.js: ${literal}`);
  });

  assert.equal(/state\.(?:rnt|flags)\b/.test(UI), false, 'ui.js читает state.rnt или state.flags');
  assert.equal(/state\s*\[\s*['"](?:rnt|flags)['"]\s*\]/.test(UI), false, 'ui.js читает state["rnt"]/state["flags"]');
  assert.ok(/logic\.rntBand\(/.test(UI), 'ui.js не вызывает logic.rntBand');
  assert.ok(/logic\.rntLabel\(/.test(UI), 'ui.js не вызывает logic.rntLabel');
});

test('QA 1.3.0: бейдж напряжения — разметка, позиция вне mini-stats, CSS и подписи', () => {
  const badgeTag = HTML.match(/<p\b[^>]*id="tension-badge"[^>]*>/);
  assert.ok(badgeTag, 'нет элемента <p id="tension-badge">');
  assert.ok(/class="[^"]*tension-badge[^"]*"/.test(badgeTag[0]), 'у бейджа нет класса tension-badge');
  assert.ok(/data-band="calm"/.test(badgeTag[0]), 'начальный data-band бейджа не calm');
  assert.equal(/\sstyle=/.test(badgeTag[0]), false, 'inline-стиль на бейдже');
  const badgeBlock = HTML.match(/<p\b[^>]*id="tension-badge"[^>]*>[\s\S]*?<\/p>/);
  assert.ok(badgeBlock, 'блок бейджа не найден');
  assert.ok(/id="tension-level"/.test(badgeBlock[0]), 'id="tension-level" не внутри бейджа');

  const dlMatch = HTML.match(/<dl[^>]*class="[^"]*mini-stats[^"]*"[^>]*>[\s\S]*?<\/dl>/);
  assert.ok(dlMatch, 'нет dl.mini-stats');
  assert.equal(/tension-badge/.test(dlMatch[0]), false, 'бейдж остался внутри mini-stats');
  const dlEnd = dlMatch.index + dlMatch[0].length;
  assert.ok(HTML.indexOf('id="tension-badge"') > dlEnd, 'бейдж должен быть после закрывающего </dl>');

  ['calm', 'tension', 'overload'].forEach((band) => {
    assert.ok(
      CSS.includes('.tension-badge[data-band="' + band + '"]'),
      `нет CSS-правила для data-band="${band}"`
    );
  });
  assert.equal(/\sstyle=/.test(HTML), false, 'в разметке есть inline style');
  assert.equal(/setAttribute\(\s*['"]style/.test(UI), false, 'UI ставит style через setAttribute');
  assert.equal(/\.style\./.test(UI), false, 'UI пишет в element.style');

  const labels = Object.fromEntries(logic.RNT_BANDS.map((band) => [band.id, band.label]));
  assert.deepEqual(labels, {
    calm: 'Спокойствие',
    tension: 'Напряжение',
    overload: 'Перегруз'
  });
});

/* ---------- Версия 1.3.0: замки, доступность и деградация (AC-29, AC-30, AC-14) ---------- */

function sliceBetween(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  assert.ok(start > -1, `не найден маркер: ${startMarker}`);
  const end = source.indexOf(endMarker, start);
  assert.ok(end > start, `не найден конечный маркер: ${endMarker}`);
  return source.slice(start, end);
}

test('QA 1.3.0: замок — aria-disabled без нативного disabled, aria-describedby, guard до makeChoice', () => {
  assert.ok(/setAttribute\('aria-disabled',\s*'true'\)/.test(UI), 'нет aria-disabled="true"');

  const render = sliceBetween(UI, 'function renderRound()', 'function describeApplied(');
  const click = render.match(/card\.addEventListener\('click'[\s\S]*?\}\);/);
  assert.ok(click, 'не найден обработчик click карточки');
  const guard = click[0].search(/if\s*\(locked\)\s*\{/);
  const makeChoiceCall = click[0].indexOf('makeChoice(index)');
  assert.ok(guard > -1, 'в обработчике click нет guard if (locked)');
  assert.ok(makeChoiceCall > -1, 'обработчик не вызывает makeChoice(index)');
  assert.ok(guard < makeChoiceCall, 'guard locked должен стоять до makeChoice');

  assert.ok(/setAttribute\('aria-describedby'/.test(render), 'нет aria-describedby');
  assert.ok(/describedBy\.push\(requirement\.id\)/.test(render), 'requirement не попадает в aria-describedby');
  assert.ok(/describedBy\.push\(hint\.id\)/.test(render), 'hint не попадает в aria-describedby');
  assert.ok(/describedBy\.push\(lock\.id\)/.test(render), 'lockReason не попадает в aria-describedby');

  const disabledMatches = UI.match(/card\.disabled\s*=\s*true/g) || [];
  assert.equal(disabledMatches.length, 1, 'card.disabled = true должно встречаться ровно один раз');
  const disabledPos = UI.indexOf('card.disabled = true');
  const makeChoiceStart = UI.indexOf('function makeChoice(');
  const makeChoiceEnd = UI.indexOf('function nextStep(');
  assert.ok(
    disabledPos > makeChoiceStart && disabledPos < makeChoiceEnd,
    'card.disabled = true должно быть только в makeChoice после выбора'
  );
  assert.equal(/disabled\s*=/.test(render), false, 'renderRound выставляет нативный disabled до выбора');
});

test('QA 1.3.0: карточки не показывают дельты, тексты из info, вызовы API без дублей', () => {
  const render = sliceBetween(UI, 'function renderRound()', 'function describeApplied(');
  assert.equal(/\beffect\b/i.test(render), false, 'в renderRound упомянут effect (дельта)');
  assert.equal(/\bfallback\b/i.test(render), false, 'в renderRound упомянут fallback');
  assert.equal(/innerHTML/.test(render), false, 'innerHTML в renderRound');
  assert.equal(/\sstyle=|setAttribute\(\s*['"]style|\.style\./.test(render), false, 'inline-стиль в renderRound');

  assert.ok(/requirement\.textContent\s*=\s*info\.requirement/.test(render), 'requirement не из info.requirement');
  assert.ok(
    /hint\.textContent\s*=\s*logic\.CONDITION_TEXTS\.degradedHint/.test(render),
    'hint не из CONDITION_TEXTS.degradedHint'
  );
  assert.ok(/lock\.textContent\s*=\s*info\.lockReason/.test(render), 'lock не из info.lockReason');

  assert.equal((UI.match(/logic\.getAvailableOptions\(/g) || []).length, 1, 'getAvailableOptions должен вызываться один раз');
  assert.equal(
    (render.match(/logic\.getAvailableOptions\(/g) || []).length,
    1,
    'getAvailableOptions не в renderRound или вызван больше одного раза'
  );

  const makeChoice = sliceBetween(UI, 'function makeChoice(', 'function nextStep(');
  assert.equal((UI.match(/logic\.getCheckInfo\(/g) || []).length, 1, 'getCheckInfo должен вызываться один раз');
  assert.equal(
    (makeChoice.match(/logic\.getCheckInfo\(/g) || []).length,
    1,
    'getCheckInfo не в makeChoice'
  );
});

test('QA 1.3.0: мягкая деградация — тексты из CONDITION_TEXTS, reveal-note и fallback.effect', () => {
  const render = sliceBetween(UI, 'function renderRound()', 'function describeApplied(');
  const makeChoice = sliceBetween(UI, 'function makeChoice(', 'function nextStep(');

  assert.ok(/logic\.CONDITION_TEXTS\.degradedHint/.test(render), 'renderRound не использует degradedHint');
  assert.ok(/logic\.CONDITION_TEXTS\.degradedApplied/.test(makeChoice), 'makeChoice не использует degradedApplied');
  assert.ok(/id="reveal-note"/.test(HTML), 'нет элемента reveal-note');
  assert.ok(/id="reveal-note"[^>]*hidden/.test(HTML), 'reveal-note не скрыт в разметке изначально');
  assert.ok(
    /byId\('reveal-note'\)[\s\S]*?hidden\s*=\s*true/.test(render),
    'reveal-note не скрывается при новом раунде'
  );
  assert.ok(
    /revealNote\.textContent\s*=\s*logic\.CONDITION_TEXTS\.degradedApplied/.test(makeChoice),
    'makeChoice не пишет degradedApplied в reveal-note'
  );
  assert.ok(/revealNote\.hidden\s*=\s*false/.test(makeChoice), 'reveal-note не показывается при деградации');

  assert.ok(
    /degraded\s*&&\s*option\.fallback\s*&&\s*option\.fallback\.effect\s*\?\s*option\.fallback\.effect\s*:\s*option\.effect/.test(makeChoice),
    'при деградации describeApplied не получает fallback.effect'
  );
  assert.ok(
    /describeApplied\(applied,\s*rawEffect\)/.test(makeChoice),
    'describeApplied не получает фактически применённый эффект'
  );

  [
    logic.CONDITION_TEXTS.degradedHint,
    logic.CONDITION_TEXTS.degradedApplied,
    logic.CONDITION_TEXTS.barrierLock,
    'Навыка не хватило',
    'ослабленный эффект',
    'Условие пока не выполнено',
    'эффект будет слабее'
  ].forEach((phrase) => {
    assert.equal(UI.includes(phrase), false, `фраза захардкожена в ui.js: ${phrase}`);
  });
});

/* ---------- Версия 1.3.0: контраст новых классов и бейджа ---------- */

function stripAtRuleBlocks(css) {
  let result = '';
  let i = 0;
  while (i < css.length) {
    if (css[i] === '@') {
      const open = css.indexOf('{', i);
      if (open === -1) {
        break;
      }
      let depth = 1;
      let j = open + 1;
      while (j < css.length && depth > 0) {
        if (css[j] === '{') depth += 1;
        else if (css[j] === '}') depth -= 1;
        j += 1;
      }
      i = j;
    } else {
      result += css[i];
      i += 1;
    }
  }
  return result;
}

function parseCssRules(css) {
  const source = stripAtRuleBlocks(css.replace(/\/\*[\s\S]*?\*\//g, ' '));
  const map = new Map();
  const regex = /([^{}]+)\{([^{}]*)\}/g;
  let match = regex.exec(source);
  while (match) {
    const declarations = {};
    match[2].split(';').forEach((chunk) => {
      const colon = chunk.indexOf(':');
      if (colon === -1) return;
      const rawProp = chunk.slice(0, colon).trim();
      const prop = rawProp.startsWith('--') ? rawProp : rawProp.toLowerCase();
      const value = chunk.slice(colon + 1).replace(/!important/gi, '').trim();
      if (prop) declarations[prop] = value;
    });
    match[1].split(',').forEach((rawSelector) => {
      const selector = rawSelector.trim().replace(/\s+/g, ' ');
      if (!selector) return;
      const existing = map.get(selector) || {};
      map.set(selector, Object.assign({}, existing, declarations));
    });
    match = regex.exec(source);
  }
  return map;
}

const CSS_RULES = parseCssRules(CSS);
const ROOT_VARS = CSS_RULES.get(':root') || {};

function resolveCssValue(value, depth = 0) {
  if (depth > 10) {
    throw new Error('слишком глубокая подстановка var(): ' + value);
  }
  const text = String(value).trim();
  const match = text.match(/^var\(\s*(--[\w-]+)\s*(?:,\s*([\s\S]+))?\)$/);
  if (!match) {
    return text;
  }
  const name = match[1];
  if (Object.prototype.hasOwnProperty.call(ROOT_VARS, name)) {
    return resolveCssValue(ROOT_VARS[name], depth + 1);
  }
  if (match[2] !== undefined) {
    return resolveCssValue(match[2], depth + 1);
  }
  throw new Error('не найдена переменная ' + name);
}

function cssColor(selector, property, fallbackSelector) {
  const own = CSS_RULES.get(selector) || {};
  let raw = own[property];
  if (raw === undefined && fallbackSelector) {
    const fallback = CSS_RULES.get(fallbackSelector) || {};
    raw = fallback[property];
  }
  assert.ok(raw !== undefined, `не найдено свойство ${property} у ${selector}`);
  const resolved = resolveCssValue(raw);
  const hex = resolved.match(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/);
  assert.ok(hex, `не удалось разобрать цвет ${property} у ${selector}: ${resolved}`);
  let value = hex[0].toLowerCase();
  if (value.length === 4) {
    value = '#' + value[1] + value[1] + value[2] + value[2] + value[3] + value[3];
  }
  return value;
}

test('QA 1.3.0: контраст новых классов и бейджа не ниже WCAG AA 4.5:1', () => {
  const bands = ['calm', 'tension', 'overload'];
  const labelColor = cssColor('.tension-badge__label', 'color');
  const checks = [];

  bands.forEach((band) => {
    const selector = `.tension-badge[data-band="${band}"]`;
    const bg = cssColor(selector, 'background');
    const fg = cssColor(selector, 'color');
    checks.push([fg, bg, `бейдж ${band}: подпись уровня на плашке`]);
    checks.push([labelColor, bg, `бейдж ${band}: подпись «Состояние:» на плашке`]);
  });

  checks.push([
    cssColor('.reveal__note', 'color'),
    cssColor('.reveal__note', 'background'),
    'пометка о деградации reveal__note'
  ]);
  checks.push([
    cssColor('.option-card__lock', 'color'),
    cssColor('.option-card__lock', 'background'),
    'причина замка option-card__lock'
  ]);
  checks.push([
    cssColor('.option-card__requirement', 'color'),
    cssColor('.option-card__requirement', 'background'),
    'требование option-card__requirement'
  ]);
  checks.push([
    cssColor('.option-card__hint', 'color'),
    cssColor('.option-card__hint', 'background'),
    'подсказка option-card__hint'
  ]);
  checks.push([
    cssColor('.option-card__tag', 'color'),
    cssColor('.option-card__tag', 'background'),
    'метка «Особый шаг» option-card__tag'
  ]);
  checks.push([
    cssColor('.c-sand', 'color'),
    cssColor('.c-sand', 'background'),
    'пятый вариант c-sand: текст на плашке'
  ]);
  checks.push([
    cssColor('.option-card.is-locked', 'color'),
    cssColor('.option-card.is-locked', 'background'),
    'заблокированная карточка: текст на фоне'
  ]);
  checks.push([
    cssColor('.option-card--pilot', 'color', '.c-sand'),
    cssColor('.option-card--pilot', 'background', '.c-sand'),
    'карточка пилота option-card--pilot'
  ]);

  checks.forEach(([fg, bg, label]) => {
    const ratio = contrast(fg, bg);
    assert.ok(ratio >= 4.5, `${label} (${fg} на ${bg}): ${ratio.toFixed(2)}:1 < 4.5:1`);
  });
});

/* ---------- Версия 1.3.0: клавиатура, фокус и разметка карточек ---------- */

test('QA 1.3.0: фокус на заголовках, aria-live раунда и карточки-кнопки', () => {
  assert.ok(/showScreen\('screen-round',\s*'round-title'\)/.test(UI), 'фокус не ставится на round-title');
  assert.ok(/byId\('reveal-title'\)\.focus\(\)/.test(UI), 'фокус не ставится на reveal-title');
  assert.ok(/id="round-title"[^>]*tabindex="-1"/.test(HTML), 'round-title без tabindex="-1"');
  assert.ok(/id="reveal-title"[^>]*tabindex="-1"/.test(HTML), 'reveal-title без tabindex="-1"');
  assert.ok(
    /<div class="live" aria-live="polite">\s*<h2 id="round-title"[^>]*>/.test(HTML),
    'aria-live раунда потерян или round-title вне него'
  );

  const render = sliceBetween(UI, 'function renderRound()', 'function describeApplied(');
  assert.ok(/var card = document\.createElement\('button'\)/.test(render), 'карточка создаётся не как button');
  assert.ok(/card\.type = 'button'/.test(render), 'карточке не задан type="button"');
  assert.equal(/role="button"/.test(HTML), false, 'в разметке есть role="button"');
  assert.equal(/<(?:div|span)\b[^>]*\brole="button"/i.test(HTML), false, 'role="button" на div/span');
});

/* ---------- Версия 1.3.0: негативные и граничные сценарии ---------- */

test('QA 1.3.0: мусорные поля состояния не мутируют вход и не ломают функции', () => {
  const junkStates = [
    { roleId: 'analyst', exp: 5, adap: 2, res: 4, rnt: 'abc', flags: 'ai_tools', round: 0, finished: false },
    { roleId: 'analyst', exp: 5, adap: 2, res: 4, rnt: NaN, flags: null, round: 2, finished: false },
    { roleId: 'analyst', exp: 5, adap: 2, res: 4, rnt: -3, flags: [], round: 2, finished: false },
    { roleId: 'analyst', exp: 5, adap: 2, res: 4, rnt: 99, flags: ['ai_tools', 'ai_tools'], round: 2, finished: false }
  ];

  junkStates.forEach((state) => {
    const snapshot = Object.assign({}, state);
    if (Array.isArray(state.flags)) {
      snapshot.flags = state.flags.slice();
    }
    const keysBefore = Object.keys(state).slice();

    const options = logic.getAvailableOptions(state);
    assert.ok(Array.isArray(options), 'getAvailableOptions не вернул массив');
    assert.equal(options.length, logic.ROUNDS[state.round].options.length, 'неверное число статусов вариантов');

    const info = logic.getCheckInfo(logic.ROUNDS[state.round].options[0], state);
    assert.equal(typeof info.locked, 'boolean');
    assert.equal(typeof info.degraded, 'boolean');

    const band = logic.rntBand(state);
    assert.ok(['calm', 'tension', 'overload'].includes(band), `неожиданный band: ${band}`);
    const label = logic.rntLabel(state);
    assert.ok(typeof label === 'string' && label.trim().length > 0, 'rntLabel вернул пустую строку');

    assert.deepEqual(state, snapshot, 'входное состояние мутировано');
    assert.deepEqual(Object.keys(state), keysBefore, 'набор ключей состояния изменился');
  });
});

test('QA 1.3.0: getAvailableOptions идемпотентен и не меняет состояние', () => {
  const state = Object.assign({}, logic.createGame('strategist'), {
    round: 2,
    rnt: 2,
    flags: ['ai_tools']
  });
  const snapshot = Object.assign({}, state, { flags: state.flags.slice() });

  const first = logic.getAvailableOptions(state);
  const second = logic.getAvailableOptions(state);

  assert.deepEqual(first, second, 'повторный вызов дал другой результат');
  assert.notEqual(first, second, 'getAvailableOptions переиспользует массив');
  assert.notEqual(first[0], second[0], 'getAvailableOptions переиспользует элементы');
  assert.deepEqual(state, snapshot, 'состояние изменилось');
});

test('QA 1.3.0: applyChoice на заблокированный вариант не меняет состояние', () => {
  const barrier = Object.assign({}, logic.createGame('copywriter'), {
    round: 2,
    rnt: 4,
    flags: ['ai_tools']
  });
  const barrierSnapshot = Object.assign({}, barrier, { flags: barrier.flags.slice() });
  assert.throws(
    () => logic.applyChoice(barrier, 0),
    (error) => error instanceof Error && error.name === 'Error' && /заблокирован/i.test(error.message),
    'ожидалась ошибка Error о блокировке'
  );
  assert.deepEqual(barrier, barrierSnapshot, 'состояние изменилось после заблокированного выбора');

  const noFlag = Object.assign({}, logic.createGame('copywriter'), {
    round: 2,
    rnt: 0,
    flags: []
  });
  const noFlagSnapshot = Object.assign({}, noFlag, { flags: [] });
  assert.throws(
    () => logic.applyChoice(noFlag, 4),
    (error) => error instanceof Error && error.name === 'Error' && error.message.includes(logic.FLAGS.ai_tools.lockText),
    'ожидалась ошибка с причиной замка по флагу'
  );
  assert.deepEqual(noFlag, noFlagSnapshot, 'состояние изменилось после выбора без флага');
});

test('QA 1.3.0: createGame и applyChoice не делят массивы flags', () => {
  const first = logic.createGame('smm');
  const second = logic.createGame('smm');
  assert.notEqual(first.flags, second.flags, 'две игры делят массив flags');
  assert.deepEqual(first.flags, []);
  assert.deepEqual(second.flags, []);
  first.flags.push('ai_tools');
  assert.deepEqual(second.flags, [], 'мутация flags одной игры затронула другую');
  assert.deepEqual(logic.createGame('smm').flags, [], 'мутация flags затронула новую игру');

  const before = Object.assign({}, logic.createGame('copywriter'), { round: 0 });
  const after = logic.applyChoice(before, 1);
  assert.notEqual(after.flags, before.flags, 'новое состояние делит массив flags со старым');
  assert.deepEqual(before.flags, [], 'applyChoice мутировал flags входа');
  assert.deepEqual(after.flags, ['ai_tools']);

  const next = logic.applyChoice(after, 0);
  assert.notEqual(next.flags, after.flags, 'applyChoice переиспользует массив flags');
  assert.deepEqual(next.flags, ['ai_tools']);
});

test('QA 1.3.0: состояние с rnt 10 и дублями flags не ломает функции', () => {
  const state = Object.assign({}, logic.createGame('analyst'), {
    round: 2,
    rnt: 10,
    flags: ['ai_tools', 'ai_tools']
  });

  assert.equal(logic.rntBand(state), 'overload');
  assert.equal(logic.rntLabel(state), 'Перегруз');

  const options = logic.getAvailableOptions(state);
  assert.equal(options.length, 5);
  assert.equal(options[0].locked, true, 'барьер при rnt 10 должен блокировать T-shaped');
  assert.equal(options[0].lockReason, logic.CONDITION_TEXTS.barrierLock);
  assert.equal(options[4].locked, false, 'флаг ai_tools (даже с дублем) должен открывать пилот');

  const info = logic.getCheckInfo(logic.ROUNDS[2].options[3], state);
  assert.equal(info.locked, false);
  assert.equal(info.degraded, true, 'при rnt 10 условие maxRnt:1 не выполнено');

  const next = logic.applyChoice(state, 4);
  assert.equal(next.round, 3, 'после раунда 3 идёт раунд 4 (индекс 3)');
  assert.equal(next.finished, false, 'игра из 10 раундов не завершается на 3-м раунде');
  assert.ok(Number.isInteger(next.rnt) && next.rnt >= 0 && next.rnt <= logic.MAX_RNT, `rnt вне 0…10: ${next.rnt}`);
  assert.ok(Array.isArray(next.flags), 'flags не массив');
  assert.ok(
    next.flags.every((flag) => Object.prototype.hasOwnProperty.call(logic.FLAGS, flag)),
    'в flags попал неизвестный идентификатор'
  );
  assert.equal(next.exp, 6);
  assert.equal(next.adap, 3);
  assert.equal(next.res, 5);

  const lastRound = Object.assign({}, logic.createGame('analyst'), {
    round: logic.ROUNDS.length - 1,
    rnt: 10,
    flags: []
  });
  const finalState = logic.applyChoice(lastRound, 0);
  assert.equal(finalState.finished, true, 'после 10-го выбора игра должна завершиться');
  assert.equal(finalState.round, logic.ROUNDS.length);
  assert.ok(Number.isInteger(finalState.rnt) && finalState.rnt >= 0 && finalState.rnt <= logic.MAX_RNT);
});

test('QA 1.3.0: составное условие flag + maxRnt невырождено', () => {
  const statesByRound = new Map();
  const visited = new Set();
  const stack = logic.ROLES.map((role) => logic.createGame(role.id));

  while (stack.length > 0) {
    const state = stack.pop();
    const key = [
      state.roleId,
      state.round,
      state.exp,
      state.adap,
      state.res,
      state.rnt,
      state.flags.slice().sort().join(',')
    ].join('|');
    if (visited.has(key)) {
      continue;
    }
    visited.add(key);

    if (state.finished) {
      continue;
    }
    if (!statesByRound.has(state.round)) {
      statesByRound.set(state.round, []);
    }
    statesByRound.get(state.round).push(state);

    const round = logic.ROUNDS[state.round];
    const statuses = logic.getAvailableOptions(state);
    statuses.forEach((entry) => {
      const option = round.options[entry.index];
      const info = logic.getCheckInfo(option, state);
      if (entry.locked || info.locked) {
        return;
      }
      stack.push(logic.applyChoice(state, entry.index));
    });
  }

  const targets = [];
  logic.ROUNDS.forEach((round, roundIndex) => {
    round.options.forEach((option, optionIndex) => {
      if (option.requires && Object.prototype.hasOwnProperty.call(option.requires, 'maxRnt')) {
        targets.push({ roundIndex, optionIndex, option });
      }
    });
  });
  assert.ok(targets.length > 0, 'нет условий с maxRnt: проверка невырожденности не должна быть вакуумной');

  targets.forEach(({ roundIndex, optionIndex, option }) => {
    const requires = option.requires;
    const where = `раунд ${roundIndex + 1}, вариант ${optionIndex} («${option.text}»)`;
    const states = statesByRound.get(roundIndex) || [];
    const withFlag = requires.flag === undefined
      ? states
      : states.filter((state) => state.flags.includes(requires.flag));

    assert.ok(
      withFlag.length > 0,
      `${where}: нет достижимых состояний раунда ${roundIndex + 1} с выполненной flag-частью (${requires.flag})`
    );

    const metRnt = withFlag
      .filter((state) => state.rnt <= requires.maxRnt)
      .map((state) => state.rnt);
    const unmetRnt = withFlag
      .filter((state) => state.rnt > requires.maxRnt)
      .map((state) => state.rnt);

    assert.ok(
      metRnt.length > 0,
      `${where}: часть maxRnt <= ${requires.maxRnt} никогда не выполняется при выполненной flag-части; достижимые rnt: ${withFlag.map((state) => state.rnt).join(', ') || 'нет'}`
    );
    assert.ok(
      unmetRnt.length > 0,
      `${where}: часть maxRnt <= ${requires.maxRnt} никогда не нарушается при выполненной flag-части; достижимые rnt: ${withFlag.map((state) => state.rnt).join(', ') || 'нет'}`
    );
  });
});

/* ---------- Версия 1.3.1: уточнения текстов и озвучивание состояния ---------- */

test('QA 1.3.1: degradedApplied нейтрален и не упоминает навык', () => {
  const text = logic.CONDITION_TEXTS.degradedApplied;
  assert.equal(/навык/i.test(text), false, 'degradedApplied говорит о навыке, хотя условие может быть про флаг и напряжение');
  assert.match(text, /Условие/i, 'degradedApplied не говорит об условии');
  assert.match(text, /ослабленный эффект/i, 'degradedApplied не говорит об ослабленном эффекте');
  assert.equal(/RNT/i.test(text), false, 'degradedApplied: утечка термина RNT');
  assert.equal(/\d/.test(text), false, 'degradedApplied: цифра в тексте');
});

test('QA 1.3.1: формы слов в итогах согласованы с числом навыков', () => {
  const renderOutcome = sliceBetween(UI, 'function renderOutcome(', 'function showResults(');

  assert.ok(
    /strongLabels\.length\s*>\s*1\s*\?\s*'Сильные стороны'\s*:\s*'Сильная сторона'/.test(renderOutcome),
    'заголовок сильной стороны не склоняется по числу навыков'
  );
  assert.ok(
    /weakLabels\.length\s*>\s*1\s*\?\s*'Зоны роста'\s*:\s*'Зона роста'/.test(renderOutcome),
    'заголовок зоны роста не склоняется по числу навыков'
  );
  assert.ok(
    /weakLabels\.length\s*>\s*1\s*\?\s*'Слабые навыки — '\s*:\s*'Слабый навык — '/.test(renderOutcome),
    'строка «Что подтянуть» не склоняется по числу слабых навыков'
  );

  const unguarded = renderOutcome.replace(
    /weakLabels\.length\s*>\s*1\s*\?\s*'Слабые навыки — '\s*:\s*'Слабый навык — '/g,
    ''
  );
  assert.equal(
    unguarded.includes("'Слабые навыки — ' +"),
    false,
    'осталась безусловная форма «Слабые навыки —»'
  );
  assert.equal(
    unguarded.includes("'Сильная сторона: '"),
    false,
    'осталась безусловная форма «Сильная сторона:»'
  );
  assert.equal(
    unguarded.includes("'Зона роста: '"),
    false,
    'осталась безусловная форма «Зона роста:»'
  );
});

test('QA 1.3.1: смена уровня напряжения объявляется в choice-status качественно', () => {
  const makeChoice = sliceBetween(UI, 'function makeChoice(', 'function nextStep(');

  assert.ok(
    /logic\.rntBand\(before\)\s*!==\s*logic\.rntBand\(after\)/.test(makeChoice),
    'makeChoice не сравнивает уровень напряжения до и после выбора'
  );
  assert.ok(
    /statusText\s*\+=\s*' Состояние: '\s*\+\s*logic\.rntLabel\(after\)\s*\+\s*'\.'/.test(makeChoice),
    'смена уровня не добавляется к тексту choice-status'
  );
  assert.ok(
    /byId\('choice-status'\)\.textContent\s*=\s*statusText/.test(makeChoice),
    'choice-status не получает собранный текст статуса'
  );
  assert.equal(
    /choice-status[\s\S]{0,80}(after\.rnt|rntDelta|\bmaxRnt\b)/.test(makeChoice),
    false,
    'числовое значение rnt попадает в текст choice-status'
  );
  assert.equal(
    /choice-status[\s\S]{0,80}RNT/.test(makeChoice),
    false,
    'термин RNT попадает в текст choice-status'
  );
});

/* ---------- Версия 1.4.0: когнитивный вывод и объяснение состояния ---------- */

test('QA 1.4.0: RNT_CONCLUSIONS заполнены, заморожены и без термина RNT/чисел', () => {
  const keys = ['calm', 'tension', 'overload', 'barrierNote'];
  keys.forEach((key) => {
    const text = logic.RNT_CONCLUSIONS[key];
    assert.equal(typeof text, 'string', `RNT_CONCLUSIONS.${key} не строка`);
    assert.ok(text.trim().length > 40, `RNT_CONCLUSIONS.${key}: короткий текст`);
    assert.equal(/RNT/i.test(text), false, `RNT_CONCLUSIONS.${key}: термин RNT`);
    assert.equal(/\brnt\b/i.test(text), false, `RNT_CONCLUSIONS.${key}: термин rnt`);
    assert.equal(/\d/.test(text), false, `RNT_CONCLUSIONS.${key}: цифра в тексте`);
  });
  assert.equal(
    logic.RNT_CONCLUSIONS.barrierNote,
    'В одном из раундов напряжение дошло до «Перегруза», и проактивный ход оказался закрыт. ' +
      'Высокое напряжение сужает пространство решений: в таком состоянии сложнее пойти на расширение роли.',
    'barrierNote должен быть дословно вариант А (ADR-005)'
  );
  assert.equal(/T-shaped/i.test(logic.RNT_CONCLUSIONS.barrierNote), false, 'barrierNote не должен упоминать T-shaped');
  assert.equal(/финальн/i.test(logic.RNT_CONCLUSIONS.barrierNote), false, 'barrierNote не должен говорить о финальном раунде');
  assert.throws(() => { logic.RNT_CONCLUSIONS.calm = 'x'; }, TypeError);
});

test('QA 1.4.0: экран старта показывает состояние и объясняет правило', () => {
  const intro = sliceBetween(HTML, 'id="screen-intro"', 'id="screen-round"');
  assert.ok(/id="intro-tension"/.test(intro), 'на интро нет бейджа состояния');
  assert.ok(/class="[^"]*tension-badge[^"]*"/.test(intro), 'бейдж интро без класса tension-badge');
  assert.ok(/data-band="calm"/.test(intro), 'начальный data-band интро не calm');
  assert.ok(/id="intro-tension-level"/.test(intro), 'нет id="intro-tension-level"');
  assert.ok(/id="intro-tension-level">Спокойствие</.test(intro), 'стартовая подпись не «Спокойствие»');
  assert.ok(/class="[^"]*intro-note[^"]*"/.test(intro), 'нет пояснения intro-note');
  const introPhrases = [
    'Вас ждут 10 раундов карьерного пути.',
    'Ваши решения влияют не только на навыки, но и на внутреннее состояние. Избегание и самые смелые шаги повышают напряжение, а переосмысление ситуации помогает его снизить. При «Перегрузе» один из вариантов действий становится недоступен.',
    'Последствия каждого решения вы узнаете после выбора.'
  ];
  introPhrases.forEach((phrase, index) => {
    assert.ok(intro.includes(phrase), `на интро нет согласованной фразы ${index + 1}`);
  });
  const introOffsets = introPhrases.map((phrase) => intro.indexOf(phrase));
  assert.ok(
    introOffsets[0] < introOffsets[1] && introOffsets[1] < introOffsets[2],
    'согласованные фразы интро идут не в том порядке'
  );
  assert.ok(
    intro.includes(`class="hint intro-note">${introPhrases[1]}</p>`),
    'пояснение intro-note не совпадает с согласованной фразой 2'
  );
  assert.equal(
    intro.includes('Избегание копит напряжение'),
    false,
    'старая фраза интро 2.0 вернулась'
  );
  assert.equal(
    intro.includes('Избегание и самые смелые ходы копят напряжение, переосмысление ситуации его снижает.'),
    false,
    'старая фраза интро 2.1.0 вернулась'
  );
  assert.equal(
    intro.includes('При «Перегрузе» один из проактивных ходов становится недоступен.'),
    false,
    'старая фраза 2.1.0 про проактивный ход вернулась'
  );
  const visibleIntro = visibleHtmlText(intro);
  assert.equal(/RNT/i.test(visibleIntro), false, 'в интро есть термин RNT');
  assert.equal(/\d/.test(visibleIntro.replace(/10 раундов/g, '')), false, 'в интро есть лишние цифры');
});

test('QA 1.4.0: состояние на интро обновляется через logic и не дублирует бейдж раунда', () => {
  const showIntroFn = sliceBetween(UI, 'function showIntro(', '/* Экран 3');
  assert.ok(/updateTensionBadge\(preview\)/.test(showIntroFn), 'showIntro не обновляет бейдж состояния');
  assert.ok(/paintTensionBadge\('intro-tension', 'intro-tension-level'/.test(UI), 'бейдж интро не обновляется');
  assert.ok(/paintTensionBadge\('tension-badge', 'tension-level'/.test(UI), 'бейдж раунда не обновляется');
  assert.equal(/byId\('intro-tension'\)/.test(UI), false, 'лишняя привязка к id вне paintTensionBadge');
});

test('QA 1.4.0: раскрытие выбора показывает смену уровня состояния качественно', () => {
  const makeChoice = sliceBetween(UI, 'function makeChoice(', 'function nextStep(');
  assert.ok(/revealParts\.push\('состояние: '\s*\+\s*logic\.rntLabel\(after\)\.toLowerCase\(\)\)/.test(makeChoice),
    'reveal-deltas не получает смену уровня состояния');
  assert.ok(/byId\('reveal-deltas'\)\.textContent\s*=\s*revealParts\.length/.test(makeChoice),
    'reveal-deltas не рендерит объединённые части');
  const revealBlock = makeChoice.slice(makeChoice.indexOf("byId('reveal-deltas')"));
  assert.equal(/after\.rnt|rntDelta|maxRnt/.test(revealBlock.slice(0, 200)), false,
    'числовое значение rnt попадает в reveal-deltas');
  assert.equal(/RNT/.test(revealBlock.slice(0, 200)), false, 'термин RNT попадает в reveal-deltas');
});

test('QA 1.4.0: экран итогов рендерит блок «Когнитивное состояние»', () => {
  const renderOutcomeFn = sliceBetween(UI, 'function renderOutcome(', 'function showResults(');
  assert.ok(renderOutcomeFn.includes("'Когнитивное состояние'"), 'нет заголовка когнитивного блока');
  assert.ok(/outcome\.cognitive/.test(renderOutcomeFn), 'UI не использует outcome.cognitive');
  assert.ok(/cognitive\.band/.test(renderOutcomeFn), 'UI не берёт полосу из cognitive');
  assert.ok(/cognitive\.label/.test(renderOutcomeFn), 'UI не берёт подпись из cognitive');
  assert.ok(/cognitive\.text/.test(renderOutcomeFn), 'UI не берёт текст из cognitive');
  assert.ok(/cognitive\.barrierHit/.test(renderOutcomeFn), 'UI не проверяет barrierHit');
  assert.ok(/cognitive\.barrierNote/.test(renderOutcomeFn), 'UI не выводит barrierNote');
  assert.ok(
    renderOutcomeFn.indexOf("'Когнитивное состояние'") > renderOutcomeFn.indexOf("'Ваш вывод'"),
    'когнитивный блок должен идти после блока «Ваш вывод»'
  );
  assert.ok(
    renderOutcomeFn.indexOf("'Что подтянуть'") > renderOutcomeFn.indexOf("'Когнитивное состояние'"),
    'когнитивный блок должен идти до блока «Что подтянуть»'
  );
});

test('QA 1.4.0: cognitive устойчив к отсутствующим и мусорным полям состояния', () => {
  const legacy = {
    roleId: 'analyst', exp: 5, adap: 2, res: 4, round: 3, finished: true
  };
  const outcome = logic.getConclusion(legacy);
  assert.deepEqual(outcome.cognitive, {
    band: 'calm',
    label: 'Спокойствие',
    barrierHit: false,
    text: logic.RNT_CONCLUSIONS.calm,
    barrierNote: null
  });

  const junk = logic.getConclusion({
    roleId: 'analyst', exp: 5, adap: 2, res: 4, rnt: 99, barrierHit: 'yes', round: 3, finished: true
  });
  assert.equal(junk.cognitive.band, 'overload');
  assert.equal(junk.cognitive.barrierHit, false, 'небулево barrierHit трактуется как false');
  assert.equal(junk.cognitive.barrierNote, null);
});

/* ---------- Версия 2.0: DP/BFS, 10 раундов, шкала 0…15 ---------- */

test('QA 2.0: stateKey — формат, сортировка флагов, независимость от barrierHit и round', () => {
  assert.equal(logic.stateKey(logic.createGame('copywriter')), '6|3|2|0|');
  assert.equal(
    logic.stateKey({
      exp: 10,
      adap: 4,
      res: 3,
      rnt: 4,
      flags: ['team_ally', 'ai_tools'],
      barrierHit: true,
      round: 7
    }),
    '10|4|3|4|ai_tools,team_ally',
    'флаги сортируются, barrierHit и round не входят'
  );
  const base = { exp: 5, adap: 6, res: 7, rnt: 2, flags: ['ai_tools'] };
  assert.equal(logic.stateKey(base), logic.stateKey({ ...base, barrierHit: true, round: 9 }));
  assert.equal(logic.stateKey(base), logic.stateKey({ ...base, barrierHit: false, round: 0 }));
  assert.equal(
    logic.stateKey({ exp: 99, adap: -5, res: 'x', rnt: 99, flags: null }),
    `15|0|0|${logic.MAX_RNT}|`,
    'мусорные значения клампятся в ключе'
  );
});

test('QA 2.0: visitReachableStates — счётчики для роли, visitor, ошибки', () => {
  const firstVisited = [];
  const counts = { visits: 0, terminals: 0 };
  const result = logic.visitReachableStates('copywriter', (state) => {
    if (firstVisited.length === 0) {
      firstVisited.push(state);
    }
    counts.visits += 1;
    if (state.finished) {
      counts.terminals += 1;
    }
  });
  assert.deepEqual(Object.keys(result).sort(), ['terminalCount', 'visitedCount']);
  assert.ok(result.visitedCount > 0 && result.terminalCount > 0);
  assert.equal(result.visitedCount, counts.visits, 'visitor вызван для каждого уникального состояния');
  assert.equal(result.terminalCount, counts.terminals, 'терминалов в visitor равно terminalCount');
  assert.ok(result.visitedCount > result.terminalCount, 'должны быть промежуточные слои');
  assert.deepEqual(firstVisited[0], logic.createGame('copywriter'), 'обход начинается со старта');

  assert.throws(
    () => logic.visitReachableStates('unknown-role', () => {}),
    TypeError,
    'неизвестная роль'
  );
  assert.throws(
    () => logic.visitReachableStates('copywriter', () => {
      throw new Error('стоп-визитор');
    }),
    /стоп-визитор/,
    'исключение visitor должно пробрасываться'
  );
  assert.equal(logic.MAX_PATHS, undefined, 'MAX_PATHS удалён из экспорта');
  assert.equal(/MAX_PATHS/.test(read('js/logic.js')), false, 'MAX_PATHS не должен встречаться в logic.js');
});

test('QA 2.0: isBarrierBlocked — синтетический раунд и реальные R3/R6/R8/R10', () => {
  const synthetic = { options: [{ barrier: true, requiresFlag: 'market_leap' }] };
  assert.equal(
    logic.isBarrierBlocked(synthetic, { rnt: 3, flags: ['market_leap'] }),
    false,
    'при rnt 3 барьера нет'
  );
  assert.equal(
    logic.isBarrierBlocked(synthetic, { rnt: 4, flags: [] }),
    false,
    'замок по отсутствующему флагу не считается барьером'
  );
  assert.equal(
    logic.isBarrierBlocked(synthetic, { rnt: 4, flags: ['market_leap'] }),
    true,
    'с флагом при rnt 4 срабатывает барьер'
  );
  assert.equal(
    logic.isBarrierBlocked(
      { options: [{ barrier: false, requiresFlag: 'ai_tools' }] },
      { rnt: 4, flags: [] }
    ),
    false,
    'вариант без barrier не блокируется напряжением'
  );

  [
    { index: 2, name: 'R3' },
    { index: 5, name: 'R6' },
    { index: 7, name: 'R8' },
    { index: 9, name: 'R10' }
  ].forEach(({ index, name }) => {
    const round = logic.ROUNDS[index];
    assert.equal(
      logic.isBarrierBlocked(round, { rnt: 3, flags: [] }),
      false,
      `${name}: при rnt 3 барьера нет`
    );
    assert.equal(
      logic.isBarrierBlocked(round, { rnt: 4, flags: [] }),
      true,
      `${name}: при rnt 4 барьер срабатывает`
    );
  });
  assert.equal(
    logic.isBarrierBlocked(logic.ROUNDS[9], { rnt: 4, flags: ['market_leap'] }),
    true,
    'R10: барьер из-за v3 независимо от market_leap'
  );
  assert.equal(logic.RNT_BARRIER_AT, 4, 'RNT_BARRIER_AT равен 4');
});

test('QA 2.0: getRoundDesc — R1–R3 кластерные тексты, R4–R10 общий desc', () => {
  logic.ROLES.forEach((role) => {
    const clusterId = logic.ROLE_CLUSTERS[role.id];
    logic.ROUNDS.slice(0, 3).forEach((round) => {
      const expected = logic.CLUSTERS[clusterId].rounds[round.id];
      assert.equal(
        logic.getRoundDesc(round.id, role.id),
        expected,
        `${role.id}/${round.id}: кластерный текст`
      );
      assert.ok(logic.getRoundDesc(round.id, role.id).trim().length > 0);
    });
    logic.ROUNDS.slice(3).forEach((round) => {
      assert.equal(
        logic.getRoundDesc(round.id, role.id),
        round.desc,
        `${role.id}/${round.id}: для R4–R10 используется общий desc`
      );
    });
  });
  assert.throws(() => logic.getRoundDesc('horizon-2-3-years', 'unknown-role'), TypeError);
  assert.throws(() => logic.getRoundDesc('unknown-round', 'analyst'), TypeError);
});

test('QA 2.0: cognitive возвращается в обеих ветках getConclusion', () => {
  const balancedState = {
    roleId: 'analyst',
    exp: 5,
    adap: 5,
    res: 5,
    rnt: 3,
    flags: ['ai_tools'],
    barrierHit: true,
    round: logic.ROUNDS.length,
    finished: true
  };
  const balanced = logic.getConclusion(balancedState);
  assert.equal(balanced.balanced, true, 'должна сработать ветка ровного профиля');
  assert.deepEqual(balanced.cognitive, {
    band: 'tension',
    label: 'Напряжение',
    barrierHit: true,
    text: logic.RNT_CONCLUSIONS.tension,
    barrierNote: logic.RNT_CONCLUSIONS.barrierNote
  });

  const normalState = {
    roleId: 'copywriter',
    exp: 12,
    adap: 4,
    res: 3,
    rnt: 10,
    flags: [],
    barrierHit: true,
    round: logic.ROUNDS.length,
    finished: true
  };
  const normal = logic.getConclusion(normalState);
  assert.equal(normal.balanced, false, 'должна сработать обычная ветка');
  assert.equal(normal.cognitive.band, 'overload');
  assert.equal(normal.cognitive.label, 'Перегруз');
  assert.equal(normal.cognitive.barrierHit, true);
  assert.equal(normal.cognitive.text, logic.RNT_CONCLUSIONS.overload);
  assert.equal(normal.cognitive.barrierNote, logic.RNT_CONCLUSIONS.barrierNote);
});

test('QA 2.0: тексты требований всех мягких условий непустые и без RNT', () => {
  let count = 0;
  allOptionEntries().forEach(({ roundIndex, optionIndex, option }) => {
    if (option.requires === undefined) {
      return;
    }
    count += 1;
    const where = `раунд ${roundIndex + 1}, вариант ${optionIndex}`;
    const state = { ...logic.createGame('copywriter'), round: roundIndex, rnt: 0, flags: [] };
    const info = logic.getCheckInfo(option, state);
    assert.equal(typeof info.requirement, 'string', `${where}: requirement не строка`);
    assert.ok(info.requirement.startsWith('Нужно: '), `${where}: префикс требования`);
    assert.equal(/RNT/i.test(info.requirement), false, `${where}: RNT в требовании`);
    assert.equal(/undefined|NaN/.test(info.requirement), false, `${where}: мусор в требовании`);
  });
  assert.equal(count, 14, 'мягких условий должно быть 14 (2.1.0)');

  const r3v3State = { ...logic.createGame('copywriter'), round: 2 };
  const r3v3Req = logic.getCheckInfo(logic.ROUNDS[2].options[2], r3v3State).requirement;
  assert.equal(r3v3Req, 'Нужно: Адаптивность 6+', 'R3 v3 (options[2]): текст условия 2.1.0');

  const r3v4State = { ...logic.createGame('copywriter'), round: 2 };
  const r3v4Req = logic.getCheckInfo(logic.ROUNDS[2].options[3], r3v4State).requirement;
  assert.equal(
    r3v4Req,
    'Нужно: состояние «Спокойствие» и освоить AI-инструменты в раунде 1',
    'R3 v4 (options[3]): текст условия'
  );
  assert.ok(r3v4Req.includes('состояние «Спокойствие»'), `R3 v4: нет текста полосы Спокойствие: ${r3v4Req}`);
  assert.ok(
    r3v4Req.includes(logic.FLAGS.ai_tools.requirementText),
    `R3 v4: нет текста флага ai_tools: ${r3v4Req}`
  );

  const r7v4State = { ...logic.createGame('copywriter'), round: 6 };
  const r7v4Req = logic.getCheckInfo(logic.ROUNDS[6].options[3], r7v4State).requirement;
  assert.equal(
    r7v4Req,
    'Нужно: Адаптивность 7+, отсутствие «Перегруза» и освоить AI-инструменты в раунде 1',
    'R7 v4 (options[3]): текст условия 2.1.0'
  );
  assert.ok(r7v4Req.includes('отсутствие «Перегруза»'), `R7 v4: нет текста полосы maxRnt 3: ${r7v4Req}`);

  const r9v4State = { ...logic.createGame('copywriter'), round: 8 };
  const r9v4Req = logic.getCheckInfo(logic.ROUNDS[8].options[3], r9v4State).requirement;
  assert.equal(r9v4Req, 'Нужно: Адаптивность 7+', 'R9 v4 (options[3]): текст условия 2.1.0');
});

test('QA 2.0: UI и разметка показывают 10 раундов и шкалу 0…15', () => {
  assert.equal(logic.ROUNDS.length, 10);
  assert.deepEqual(
    logic.ROUNDS.map((round) => round.options.length),
    [4, 4, 5, 4, 4, 4, 4, 4, 4, 5]
  );
  assert.equal(allOptionEntries().length, 42);

  ['3 раунда', 'из 3', 'max="3"', '0…10', '800', '670', '13 вариант'].forEach((forbidden) => {
    assert.equal(HTML.includes(forbidden), false, `index.html содержит устаревшее «${forbidden}»`);
    assert.equal(UI.includes(forbidden), false, `ui.js содержит устаревшее «${forbidden}»`);
  });

  assert.ok(HTML.includes('10 раундов'), 'в index.html нет «10 раундов»');
  assert.ok(HTML.includes('Раунд 1 из 10'), 'в index.html нет «Раунд 1 из 10»');
  assert.ok(/<progress[^>]*id="round-progress"[^>]*max="10"/.test(HTML), 'прогресс без max="10"');
  assert.ok(
    /id="end-desc"[^>]*>Вы прошли все 10 раундов/.test(HTML),
    'end-desc должен содержать «Вы прошли все 10 раундов»'
  );

  const showResultsFn = sliceBetween(UI, 'function showResults(', '/* Сценарии */');
  assert.ok(/logic\.ROUNDS\.length/.test(showResultsFn), 'showResults не берёт число раундов из logic.ROUNDS.length');
  assert.ok(/function roundsWord\(count\)/.test(UI), 'в ui.js нет roundsWord');
  assert.ok(
    /logic\.ROUNDS\.length \+ ' ' \+ roundsWord\(logic\.ROUNDS\.length\)/.test(UI),
    'end-desc должен склонять число раундов через roundsWord'
  );
  const roundsWordSource = UI.match(/function roundsWord\(count\) \{[\s\S]*?\n {4}\}/);
  assert.ok(roundsWordSource, 'не удалось извлечь roundsWord из ui.js');
  const roundsWord = new Function(`${roundsWordSource[0]}; return roundsWord;`)();
  [
    [1, 'раунд'],
    [2, 'раунда'],
    [3, 'раунда'],
    [4, 'раунда'],
    [5, 'раундов'],
    [10, 'раундов'],
    [11, 'раундов'],
    [21, 'раунд'],
    [22, 'раунда']
  ].forEach(([value, expected]) => {
    assert.equal(roundsWord(value), expected, `roundsWord(${value})`);
  });

  assert.ok(/bar\.max = logic\.MAX_STAT/.test(UI), 'шкала итогов не привязана к MAX_STAT');
  assert.ok(
    /result\.label \+ ': ' \+ result\.value \+ ' из ' \+ logic\.MAX_STAT/.test(UI),
    'aria-label итогов должен говорить «из 15»'
  );
  assert.ok(
    /result\.value \+ ' \/ ' \+ logic\.MAX_STAT/.test(UI),
    'число итогов должно показываться «x / 15»'
  );
  assert.ok(
    /outcome\.strong\.value \+ ' \/ ' \+ logic\.MAX_STAT/.test(UI),
    'строка сильной стороны должна использовать MAX_STAT'
  );
  assert.ok(/logic\.getRoundDesc\(/.test(UI), 'UI не использует getRoundDesc');
  assert.ok(/logic\.rntBand\(/.test(UI), 'UI не использует rntBand');
  assert.ok(/logic\.rntLabel\(/.test(UI), 'UI не использует rntLabel');
  assert.equal(/state\.(?:rnt|flags)\b/.test(UI), false, 'ui.js читает state.rnt/state.flags');
  assert.equal(/\.innerHTML\s*=/.test(UI), false, 'innerHTML в ui.js');
  assert.equal(/\.style\./.test(UI), false, 'inline-стили в ui.js');
});

/* ---------- Версия 2.0.1: AC-47…AC-50 (кнопки, поддержка, флаги, шкала) ---------- */

function makeFinalState(roleId, values) {
  return {
    roleId: roleId,
    exp: values.exp,
    adap: values.adap,
    res: values.res,
    rnt: 0,
    flags: [],
    barrierHit: false,
    round: logic.ROUNDS.length,
    finished: true
  };
}

test('QA 2.0.1 (AC-47): btn-restart запускает новую игру, btn-other-role сбрасывает выбор', () => {
  const bindFn = sliceBetween(UI, 'function bind()', 'function init()');

  assert.ok(
    /byId\('btn-restart'\)\.addEventListener\('click',\s*startGame\)/.test(bindFn),
    'btn-restart должен вызывать startGame'
  );
  assert.ok(
    /byId\('btn-other-role'\)\.addEventListener\('click',\s*restart\)/.test(bindFn),
    'btn-other-role должен вызывать restart'
  );
  assert.equal(
    /byId\('btn-restart'\)\.addEventListener\('click',\s*restart\)/.test(bindFn),
    false,
    'btn-restart всё ещё привязан к restart'
  );
  assert.equal(
    /byId\('btn-other-role'\)\.addEventListener\('click',\s*startGame\)/.test(bindFn),
    false,
    'btn-other-role привязан к startGame'
  );
  assert.equal(
    (bindFn.match(/byId\('btn-restart'\)\.addEventListener/g) || []).length,
    1,
    'btn-restart привязан не один раз'
  );
  assert.equal(
    (bindFn.match(/byId\('btn-other-role'\)\.addEventListener/g) || []).length,
    1,
    'btn-other-role привязан не один раз'
  );

  const startGameFn = sliceBetween(UI, 'function startGame()', 'function restart()');
  assert.ok(/if \(!selectedRoleId\) \{\s*return;\s*\}/.test(startGameFn), 'startGame без проверки выбранной роли');
  assert.ok(
    /state = logic\.createGame\(selectedRoleId\)/.test(startGameFn),
    'startGame не создаёт состояние заново через logic.createGame(selectedRoleId)'
  );
  assert.ok(/revealing = false/.test(startGameFn), 'startGame не сбрасывает revealing');
  assert.ok(/stopAnimation\(\)/.test(startGameFn), 'startGame не останавливает анимацию');
  assert.ok(/renderRound\(\)/.test(startGameFn), 'startGame не перерисовывает раунд');
  assert.equal(
    /resetRoleSelection|screen-start|state = null/.test(startGameFn),
    false,
    'startGame не должен сбрасывать роль или возвращать на стартовый экран'
  );

  const restartFn = sliceBetween(UI, 'function restart()', 'function bind()');
  assert.ok(/state = null/.test(restartFn), 'restart не сбрасывает состояние');
  assert.ok(/resetRoleSelection\(\)/.test(restartFn), 'restart не сбрасывает выбор роли');
  assert.ok(/showScreen\('screen-start'/.test(restartFn), 'restart не возвращает на стартовый экран');
});

test('QA 2.0.1 (AC-48): данные поддержки заморожены, цели и шаблон на месте', () => {
  const data = require('../js/data.js');

  assert.equal(typeof data.SUPPORT_NOTE_TEMPLATE, 'string', 'SUPPORT_NOTE_TEMPLATE не строка');
  assert.ok(data.SUPPORT_NOTE_TEMPLATE.includes('{goals}'), 'в шаблоне нет {goals}');
  assert.ok(/var SUPPORT_NOTE_TEMPLATE = '[^']*\{goals\}[^']*';/.test(DATA), 'шаблон не объявлен в data.js');
  assert.equal(
    (LOGIC.match(/SUPPORT_NOTE_TEMPLATE\s*=(?!=)/g) || []).length,
    1,
    'SUPPORT_NOTE_TEMPLATE переприсваивается в logic.js'
  );

  assert.deepEqual(Object.keys(logic.SUPPORT_LINKS).sort(), ['adap', 'exp', 'general', 'res']);
  assert.equal(logic.SUPPORT_LINKS.general.id, 'netology-free', 'общая ссылка изменила id');
  assert.equal(logic.SUPPORT_LINKS.general.url, 'https://netology.ru/navigation?price=free');

  ['exp', 'adap', 'res'].forEach((key) => {
    const link = logic.SUPPORT_LINKS[key];
    assert.equal(link.id, 'netology-free-' + key, `${key}: id ссылки изменился`);
    assert.equal(link.url, 'https://netology.ru/navigation?price=free', `${key}: url изменился`);
    assert.equal(link.title, 'Бесплатные курсы Нетологии', `${key}: заголовок ссылки изменился`);
    assert.equal(typeof link.goal, 'string', `${key}: goal не строка`);
    assert.ok(link.goal.trim().length > 0, `${key}: пустой goal`);
    assert.ok(link.note.includes(link.goal), `${key}: note не содержит свою цель`);
  });

  assert.deepEqual(
    {
      exp: logic.SUPPORT_LINKS.exp.goal,
      adap: logic.SUPPORT_LINKS.adap.goal,
      res: logic.SUPPORT_LINKS.res.goal
    },
    { exp: 'экспертизу', adap: 'адаптивность', res: 'ресурс' },
    'цели поддержки изменились'
  );

  assert.ok(Object.isFrozen(logic.SUPPORT_LINKS), 'SUPPORT_LINKS не заморожен');
  ['exp', 'adap', 'res', 'general'].forEach((key) => {
    assert.ok(Object.isFrozen(logic.SUPPORT_LINKS[key]), `${key}: запись SUPPORT_LINKS не заморожена`);
    assert.throws(() => {
      logic.SUPPORT_LINKS[key].goal = 'x';
    }, TypeError, `${key}: goal мутируется`);
    assert.throws(() => {
      logic.SUPPORT_LINKS[key].note = 'x';
    }, TypeError, `${key}: note мутируется`);
  });
  assert.throws(() => {
    logic.SUPPORT_LINKS.exp = null;
  }, TypeError, 'SUPPORT_LINKS заменяется целиком');
});

test('QA 2.0.1 (AC-48): два слабых навыка — одна ссылка с обеими целями, данные не мутируются', () => {
  const data = require('../js/data.js');
  const templateBefore = data.SUPPORT_NOTE_TEMPLATE;
  const linksSnapshot = JSON.parse(JSON.stringify(logic.SUPPORT_LINKS));
  const conjunction = logic.CONDITION_TEXTS.conjunction;
  assert.equal(conjunction, ' и ', 'союз conjunction изменился');

  assert.equal(
    data.SUPPORT_NOTE_TEMPLATE.replace('{goals}', 'экспертизу' + conjunction + 'адаптивность'),
    'Каталог бесплатных курсов: выберите направление, чтобы подтянуть экспертизу и адаптивность.',
    'шаблон с двумя целями даёт неожиданный текст'
  );

  const pairs = [[0, 1], [0, 2], [1, 2]];
  logic.ROLES.forEach((role) => {
    pairs.forEach(([first, second]) => {
      const values = { exp: 9, adap: 9, res: 9 };
      values[logic.KEYS[first]] = 2;
      values[logic.KEYS[second]] = 2;
      const where = `${role.id}/${logic.KEYS[first]}+${logic.KEYS[second]}`;
      const outcome = logic.getConclusion(makeFinalState(role.id, values));

      assert.equal(outcome.support, true, `${where}: поддержка пропала`);
      assert.equal(outcome.weakKeys.length, 2, `${where}: слабых навыков должно быть два`);
      assert.equal(outcome.links.length, 1, `${where}: ссылка должна быть одна`);
      const link = outcome.links[0];
      assert.equal(link.id, 'netology-free', `${where}: id объединённой ссылки`);
      assert.equal(link.url, logic.SUPPORT_LINKS.general.url, `${where}: url объединённой ссылки`);
      assert.equal(
        link.title,
        logic.SUPPORT_LINKS[outcome.weakKeys[0]].title,
        `${where}: заголовок ссылки`
      );

      const goals = outcome.weakKeys.map((key) => logic.SUPPORT_LINKS[key].goal);
      const expectedNote = data.SUPPORT_NOTE_TEMPLATE.replace('{goals}', goals.join(conjunction));
      assert.equal(link.note, expectedNote, `${where}: note не совпадает с шаблоном`);
      goals.forEach((goal) => {
        assert.ok(link.note.includes(goal), `${where}: note потерял цель «${goal}»`);
      });
      assert.equal(link.note.includes('{goals}'), false, `${where}: незаполненный {goals}`);
      assert.equal(/undefined|NaN/.test(link.note), false, `${where}: мусор в note`);

      assert.notEqual(link, logic.SUPPORT_LINKS.exp, `${where}: ссылка совпала с исходной exp`);
      assert.notEqual(link, logic.SUPPORT_LINKS.adap, `${where}: ссылка совпала с исходной adap`);
      assert.notEqual(link, logic.SUPPORT_LINKS.general, `${where}: ссылка совпала с general`);

      const again = logic.getConclusion(makeFinalState(role.id, values));
      assert.notEqual(again.links[0], link, `${where}: повторный вызов вернул тот же объект ссылки`);
      assert.deepEqual(again.links[0], link, `${where}: повторный вызов дал другой текст ссылки`);
    });
  });

  assert.equal(data.SUPPORT_NOTE_TEMPLATE, templateBefore, 'SUPPORT_NOTE_TEMPLATE изменился');
  assert.deepEqual(
    JSON.parse(JSON.stringify(logic.SUPPORT_LINKS)),
    linksSnapshot,
    'SUPPORT_LINKS изменились после getConclusion'
  );
});

test('QA 2.0.1 (AC-48): один слабый навык — прежняя ссылка, границы 5 и 6', () => {
  logic.KEYS.forEach((key) => {
    const values = { exp: 9, adap: 9, res: 9 };
    values[key] = 2;
    const outcome = logic.getConclusion(makeFinalState('analyst', values));
    assert.equal(outcome.support, true, `${key}: поддержка пропала`);
    assert.equal(outcome.links.length, 1, `${key}: ссылка должна быть одна`);
    assert.equal(outcome.links[0], logic.SUPPORT_LINKS[key], `${key}: ссылка не исходная запись`);
    assert.equal(outcome.links[0].id, 'netology-free-' + key, `${key}: id одиночной ссылки`);
    assert.equal(outcome.links[0].note, logic.SUPPORT_LINKS[key].note, `${key}: note одиночной ссылки`);
  });

  const lowBoundary = logic.VERDICTS[0].upTo;
  const midStart = lowBoundary + 1;
  assert.equal(lowBoundary, 5, 'нижняя полоса должна заканчиваться на 5');
  assert.equal(midStart, 6, 'средняя полоса должна начинаться с 6');

  const lowPair = logic.getConclusion(makeFinalState('analyst', { exp: 10, adap: lowBoundary, res: lowBoundary }));
  assert.equal(lowPair.support, true, 'два слабых на границе 5: поддержка должна быть');
  assert.equal(lowPair.links.length, 1);
  assert.equal(lowPair.links[0].id, 'netology-free');
  assert.ok(lowPair.links[0].note.includes('адаптивность') && lowPair.links[0].note.includes('ресурс'));

  const midPair = logic.getConclusion(makeFinalState('analyst', { exp: 10, adap: midStart, res: midStart }));
  assert.equal(midPair.support, false, 'на 6 поддержки быть не должно');
  assert.deepEqual(midPair.links, []);

  const lowSingle = logic.getConclusion(makeFinalState('analyst', { exp: 10, adap: 10, res: lowBoundary }));
  assert.equal(lowSingle.support, true);
  assert.equal(lowSingle.links[0].id, 'netology-free-res');

  const midSingle = logic.getConclusion(makeFinalState('analyst', { exp: 10, adap: 10, res: midStart }));
  assert.equal(midSingle.support, false);
  assert.deepEqual(midSingle.links, []);
});

test('QA 2.0.1 (AC-48): перебор нижней полосы — слабых не бывает ровно три разных', () => {
  const conjunction = logic.CONDITION_TEXTS.conjunction;
  const lowBoundary = logic.VERDICTS[0].upTo;

  for (let exp = 0; exp <= lowBoundary; exp += 1) {
    for (let adap = 0; adap <= lowBoundary; adap += 1) {
      for (let res = 0; res <= lowBoundary; res += 1) {
        const where = `${exp}/${adap}/${res}`;
        const outcome = logic.getConclusion(makeFinalState('analyst', { exp, adap, res }));
        assert.equal(outcome.support, true, `${where}: в нижней полосе не должно быть без поддержки`);

        if (outcome.balanced) {
          assert.equal(outcome.weakKeys.length, 0, `${where}: у ровного профиля нет слабых`);
          assert.equal(outcome.links.length, 1, `${where}: одна общая ссылка`);
          assert.equal(outcome.links[0], logic.SUPPORT_LINKS.general, `${where}: общая ссылка`);
          continue;
        }

        assert.ok(
          outcome.weakKeys.length === 1 || outcome.weakKeys.length === 2,
          `${where}: слабых навыков ${outcome.weakKeys.length}, ожидалось 1 или 2`
        );
        assert.equal(outcome.links.length, 1, `${where}: ссылка должна быть одна`);

        if (outcome.weakKeys.length === 1) {
          const key = outcome.weakKeys[0];
          assert.equal(outcome.links[0].id, 'netology-free-' + key, `${where}: id одиночной ссылки`);
          assert.equal(outcome.links[0], logic.SUPPORT_LINKS[key], `${where}: не исходная ссылка`);
        } else {
          const goals = outcome.weakKeys.map((key) => logic.SUPPORT_LINKS[key].goal);
          assert.equal(outcome.links[0].id, 'netology-free', `${where}: id объединённой ссылки`);
          assert.ok(
            outcome.links[0].note.includes(goals[0]) && outcome.links[0].note.includes(goals[1]),
            `${where}: в note нет обеих целей`
          );
          assert.ok(
            outcome.links[0].note.includes(goals[0] + conjunction + goals[1]),
            `${where}: цели не соединены conjunction`
          );
          assert.equal(outcome.links[0].note.includes('{goals}'), false, `${where}: незаполненный {goals}`);
        }
      }
    }
  }
});

test('QA 2.0.1/2.2.1 (AC-49): makeChoice выводит открытое преимущество в reveal-deltas и choice-status', () => {
  const makeChoice = sliceBetween(UI, 'function makeChoice(', 'function nextStep(');

  assert.ok(
    /var prevFlags = Array\.isArray\(before\.flags\) \? before\.flags : \[\]/.test(makeChoice),
    'makeChoice не читает before.flags с защитой от старого состояния'
  );
  assert.ok(
    /var nextFlags = Array\.isArray\(after\.flags\) \? after\.flags : \[\]/.test(makeChoice),
    'makeChoice не читает after.flags с защитой от старого состояния'
  );
  assert.ok(/var newFlagLabels = \[\]/.test(makeChoice), 'нет списка подписей новых флагов');
  assert.ok(
    /prevFlags\.indexOf\(flagId\) !== -1/.test(makeChoice),
    'makeChoice не отсеивает уже имевшиеся флаги'
  );
  assert.ok(
    /logic\.FLAGS && logic\.FLAGS\[flagId\]/.test(makeChoice),
    'подпись флага не берётся из logic.FLAGS'
  );
  assert.ok(/flag\.label/.test(makeChoice), 'makeChoice не использует FLAGS[].label');
  assert.ok(/newFlagLabels\.push\(flag\.label\)/.test(makeChoice), 'подпись флага не попадает в newFlagLabels');
  assert.ok(/newFlagLabels\.push\(flagId\)/.test(makeChoice), 'нет fallback на id флага');

  assert.ok(
    /newFlagLabels\.forEach\(function \(label\) \{\s*revealParts\.push\('открыто преимущество: ' \+ label\);\s*\}\)/.test(makeChoice),
    'reveal-deltas не получает «открыто преимущество: <label>» условно по newFlagLabels'
  );
  assert.ok(
    /newFlagLabels\.forEach\(function \(label\) \{\s*statusText \+= ' Открыто преимущество: ' \+ label \+ '\.';\s*\}\)/.test(makeChoice),
    'choice-status не получает «Открыто преимущество: <label>.» условно по newFlagLabels'
  );
  assert.equal(
    (makeChoice.match(/открыто преимущество:/gi) || []).length,
    2,
    'фразы про открытое преимущество должны быть только в двух условных циклах'
  );
  assert.ok(
    makeChoice.indexOf('newFlagLabels') < makeChoice.indexOf("byId('reveal-deltas')"),
    'новые флаги вычисляются уже после записи reveal-deltas'
  );

  const tail = makeChoice.slice(makeChoice.indexOf("byId('reveal-deltas')"));
  assert.ok(tail.includes("byId('choice-status')"), 'в хвосте makeChoice нет записи choice-status');
  assert.equal(
    /after\.rnt|rntDelta|maxRnt|\brnt\b|\bRNT\b/.test(tail),
    false,
    'числовое значение rnt или термин RNT попадает в текст после выбора'
  );
});

test('QA 2.0.1 (AC-49): applyChoice добавляет флаг только у опции с setsFlag, подпись есть в FLAGS', () => {
  const flagOptions = allOptionEntries().filter(({ option }) => option.setsFlag);
  assert.equal(flagOptions.length, 4, 'опций с setsFlag должно быть 4');

  flagOptions.forEach(({ roundIndex, optionIndex, option }) => {
    const state = {
      roleId: 'copywriter',
      exp: 5,
      adap: 5,
      res: 5,
      rnt: 0,
      flags: [],
      barrierHit: false,
      round: roundIndex,
      finished: false
    };
    const info = logic.getCheckInfo(option, state);
    assert.equal(info.locked, false, `${option.setsFlag}: опция неожиданно заблокирована на старте раунда`);
    const after = logic.applyChoice(state, optionIndex);
    const newFlags = after.flags.filter((id) => state.flags.indexOf(id) === -1);
    assert.deepEqual(newFlags, [option.setsFlag], `${option.setsFlag}: новый флаг не совпал`);
    const label = logic.FLAGS[option.setsFlag].label;
    assert.equal(typeof label, 'string', `${option.setsFlag}: label не строка`);
    assert.ok(label.trim().length > 0, `${option.setsFlag}: пустой label`);
    assert.equal(/RNT/i.test(label), false, `${option.setsFlag}: RNT в label`);
    assert.equal(/\d/.test(label), false, `${option.setsFlag}: цифра в label`);
  });

  const plainState = {
    roleId: 'copywriter',
    exp: 5,
    adap: 5,
    res: 5,
    rnt: 0,
    flags: [],
    barrierHit: false,
    round: 0,
    finished: false
  };
  const plainOption = logic.ROUNDS[0].options[0];
  assert.equal(plainOption.setsFlag, undefined, 'у опции 0 первого раунда появился setsFlag');
  const plainAfter = logic.applyChoice(plainState, 0);
  assert.deepEqual(plainAfter.flags, plainState.flags, 'флаги изменились у опции без setsFlag');
  assert.equal(
    plainAfter.flags.filter((id) => plainState.flags.indexOf(id) === -1).length,
    0,
    'у опции без setsFlag не должно быть новых флагов'
  );

  const repeatState = {
    roleId: 'copywriter',
    exp: 5,
    adap: 5,
    res: 5,
    rnt: 0,
    flags: ['team_ally'],
    barrierHit: false,
    round: 3,
    finished: false
  };
  const teamOptionIndex = logic.ROUNDS[3].options.findIndex((option) => option.setsFlag === 'team_ally');
  assert.ok(teamOptionIndex > -1, 'в раунде 4 нет опции с setsFlag team_ally');
  const repeatAfter = logic.applyChoice(repeatState, teamOptionIndex);
  assert.deepEqual(repeatAfter.flags, ['team_ally'], 'повторный setsFlag продублировал флаг');
  assert.equal(
    repeatAfter.flags.filter((id) => repeatState.flags.indexOf(id) === -1).length,
    0,
    'уже имеющийся флаг не должен считаться новым'
  );
});

test('QA 2.0.1 (AC-50): комментарий diffStates про 15, совет ровного профиля про 10–11', () => {
  const diffComment = sliceBetween(LOGIC, 'Фактические изменения статов', 'function diffStates(');
  assert.ok(diffComment.includes('15'), 'комментарий к diffStates не упоминает предел 15');
  assert.ok(
    /при упоре в 15 или 0/.test(diffComment),
    'комментарий к diffStates должен говорить «при упоре в 15 или 0»'
  );
  assert.equal(diffComment.includes('10 или 0'), false, 'в комментарии к diffStates осталась шкала 10/0');
  assert.equal(LOGIC.includes('10 или 0'), false, 'в logic.js остался след «10 или 0»');
  assert.equal(LOGIC.includes('до 7–8'), false, 'в logic.js остался старый совет «до 7–8»');
  assert.equal(DATA.includes('до 7–8'), false, 'в data.js остался старый совет «до 7–8»');
  assert.equal(UI.includes('до 7–8'), false, 'в ui.js остался старый совет «до 7–8»');

  const lowBoundary = logic.VERDICTS[0].upTo;
  logic.ROLES.forEach((role) => {
    [0, 3, lowBoundary].forEach((value) => {
      const outcome = logic.getConclusion(makeFinalState(role.id, { exp: value, adap: value, res: value }));
      const where = `${role.id}/${value}`;
      assert.equal(outcome.balanced, true, `${where}: профиль должен быть ровным`);
      assert.equal(outcome.support, true, `${where}: поддержка для базовой полосы`);
      assert.ok(outcome.text.includes('до 10–11'), `${where}: нет совета «до 10–11»`);
      assert.equal(outcome.text.includes('до 7–8'), false, `${where}: остался совет «до 7–8»`);
      assert.equal(outcome.texts.length, 1, `${where}: текст должен быть один`);
      assert.equal(outcome.texts[0], outcome.text, `${where}: texts[0] != text`);
    });

    [lowBoundary + 1, 10, 11, logic.MAX_STAT].forEach((value) => {
      const outcome = logic.getConclusion(makeFinalState(role.id, { exp: value, adap: value, res: value }));
      const where = `${role.id}/${value}`;
      assert.equal(outcome.balanced, true, `${where}: профиль должен быть ровным`);
      assert.equal(outcome.text.includes('до 10–11'), false, `${where}: совет для базовой полосы в средней/высокой`);
      assert.equal(outcome.text.includes('до 7–8'), false, `${where}: остался совет «до 7–8»`);
    });
  });
});

/* ---------- Версия 2.1.0: AC-51…AC-56 (rntCost, avoidance, adap, путь) ---------- */

const R210_RNT_COST_PLACES = [
  { round: 4, index: 2, title: 'Продавить регламент' },
  { round: 5, index: 2, title: 'Затащить в одиночку' },
  { round: 6, index: 3, title: 'Питч за 2 недели' },
  { round: 7, index: 3, title: 'Автоматизировать рутину' },
  { round: 8, index: 1, title: 'Просить больше денег в своей компании' },
  { round: 8, index: 3, title: 'Уйти в другую компанию' },
  { round: 9, index: 2, title: 'Решить проблему вручную' },
  { round: 9, index: 3, title: 'Перенастроить AI-инструменты' },
  { round: 10, index: 2, title: 'Выйти в лиды' },
  { round: 10, index: 3, title: 'Внутренний консультант-эксперт' },
  { round: 10, index: 4, title: 'Запустить свой продукт' }
];

test('QA 2.1.0 (AC-51): rntCost: 1 ровно у 11 action-вариантов Актов 2–3, у остальных отсутствует или 0', () => {
  const expected = R210_RNT_COST_PLACES.map(({ round, index, title }) => {
    const option = logic.ROUNDS[round - 1].options[index];
    assert.ok(option, `R${round} v${index + 1}: вариант не найден`);
    assert.equal(option.text, title, `R${round} v${index + 1}: текст варианта`);
    return `r${round}o${index}`;
  });

  const entries = allOptionEntries();
  assert.equal(entries.length, 42, 'всего вариантов 42');
  const actual = [];
  entries.forEach(({ roundIndex, optionIndex, option }) => {
    const where = `раунд ${roundIndex + 1}, вариант ${optionIndex + 1}`;
    if (option.rntCost === undefined) {
      return;
    }
    actual.push(`r${roundIndex + 1}o${optionIndex}`);
    assert.equal(option.rntCost, 1, `${where}: rntCost должен быть 1 (2.1.0)`);
    assert.equal(option.reaction, 'action', `${where}: rntCost только у action`);
    assert.ok(roundIndex >= 3, `${where}: rntCost только в Актах 2–3 (R4–R10)`);
  });
  assert.equal(actual.length, 11, 'rntCost: 1 должно быть ровно у 11 вариантов');
  assert.deepEqual(
    actual.slice().sort(),
    expected.slice().sort(),
    'состав 11 вариантов с rntCost: 1 (1-based номера из спеки)'
  );
  entries.forEach(({ roundIndex, optionIndex, option }) => {
    const cost = option.rntCost === undefined ? 0 : option.rntCost;
    assert.ok(
      cost === 0 || cost === 1,
      `раунд ${roundIndex + 1}, вариант ${optionIndex + 1}: rntCost ${String(option.rntCost)} вне 0/1`
    );
  });

  const place = R210_RNT_COST_PLACES[0];
  assert.throws(
    () => { logic.ROUNDS[place.round - 1].options[place.index].rntCost = 0; },
    TypeError,
    'rntCost у данных мутируется (нет заморозки)'
  );
});

test('QA 2.1.0 (AC-52): 9 avoidance с суммой +1, R1 v1 и R2 v4 не изменились, REACTIONS прежние', () => {
  assert.deepEqual(
    JSON.parse(JSON.stringify(logic.REACTIONS)),
    { avoidance: { rnt: 2 }, reappraisal: { rnt: -2 }, action: { rnt: 0 } },
    'дельты REACTIONS 2.1.0 не менялись'
  );

  const expectedEffects = {
    'R1 v1': { exp: 2, adap: -1, res: 0 },
    'R2 v4': { exp: 2, adap: -1, res: 0 },
    'R4 v1': { exp: 2, adap: -1, res: 0 },
    'R5 v1': { exp: 1, adap: -1, res: 1 },
    'R6 v1': { exp: 0, adap: -1, res: 2 },
    'R7 v1': { exp: 2, adap: 1, res: -2 },
    'R8 v1': { exp: 1, adap: -1, res: 1 },
    'R9 v1': { exp: 0, adap: -1, res: 2 },
    'R10 v1': { exp: 2, adap: -1, res: 0 }
  };

  const avoidance = allOptionEntries()
    .filter(({ option }) => option.reaction === 'avoidance')
    .map(({ roundIndex, optionIndex, option }) => ({
      id: `R${roundIndex + 1} v${optionIndex + 1}`,
      option
    }));
  assert.equal(avoidance.length, 9, 'в игре должно быть 9 avoidance (по одному в R1–R10, кроме R3)');
  assert.deepEqual(
    avoidance.map((item) => item.id),
    Object.keys(expectedEffects),
    'состав avoidance'
  );
  avoidance.forEach(({ id, option }) => {
    assert.deepEqual(option.effect, expectedEffects[id], `${id}: эффект avoidance 2.1.0`);
    const sum = option.effect.exp + option.effect.adap + option.effect.res;
    assert.equal(sum, 1, `${id}: сумма эффектов avoidance должна быть +1`);
    assert.equal(option.rntCost, undefined, `${id}: у avoidance нет rntCost`);
  });

  assert.deepEqual(logic.ROUNDS[0].options[0].effect, { exp: 2, adap: -1, res: 0 }, 'R1 v1 не изменился');
  assert.deepEqual(logic.ROUNDS[1].options[3].effect, { exp: 2, adap: -1, res: 0 }, 'R2 v4 не изменился');

  const before = { ...logic.createGame('ux-researcher'), round: 3 };
  const afterAvoid = logic.applyChoice(before, 0);
  assert.equal(afterAvoid.rnt, 2, 'R4 v1 avoidance: rnt +2 без rntCost');
  assert.deepEqual(
    { exp: afterAvoid.exp, adap: afterAvoid.adap, res: afterAvoid.res },
    { exp: 5, adap: 5, res: 2 },
    'R4 v1 avoidance: эффект +2/−1/0 от 3/6/2'
  );
});

test('QA 2.1.0 (AC-53): 14 мягких условий, 17 составляющих (exp 5, adap 4, res 3, flag 3, maxRnt 2), 3 замка, 5 барьеров', () => {
  const fieldPlaces = { exp: [], adap: [], res: [], flag: [], maxRnt: [] };
  let soft = 0;
  let components = 0;
  allOptionEntries().forEach(({ roundIndex, optionIndex, option }) => {
    if (option.requires === undefined) {
      return;
    }
    soft += 1;
    Object.keys(option.requires).forEach((field) => {
      assert.ok(
        Object.prototype.hasOwnProperty.call(fieldPlaces, field),
        `R${roundIndex + 1} v${optionIndex + 1}: лишнее поле requires.${field}`
      );
      fieldPlaces[field].push(`R${roundIndex + 1} v${optionIndex + 1}`);
      components += 1;
    });
  });
  assert.equal(soft, 14, 'мягких условий должно быть 14');
  assert.equal(components, 17, 'составляющих requires должно быть 17 (5+4+3+3+2)');
  assert.deepEqual(fieldPlaces.exp, ['R2 v2', 'R3 v2', 'R6 v3', 'R8 v2', 'R10 v4'], 'проверки exp');
  assert.deepEqual(fieldPlaces.adap, ['R3 v3', 'R5 v3', 'R7 v4', 'R9 v4'], 'проверки adap');
  assert.deepEqual(fieldPlaces.res, ['R4 v3', 'R7 v3', 'R10 v3'], 'проверки res');
  assert.deepEqual(fieldPlaces.flag, ['R3 v4', 'R7 v4', 'R8 v3'], 'проверки flag');
  assert.deepEqual(fieldPlaces.maxRnt, ['R3 v4', 'R7 v4'], 'проверки maxRnt');
  assert.deepEqual(
    Object.fromEntries(Object.entries(fieldPlaces).map(([field, places]) => [field, places.length])),
    { exp: 5, adap: 4, res: 3, flag: 3, maxRnt: 2 },
    'составляющие по полям'
  );

  const locks = allOptionEntries()
    .filter(({ option }) => option.requiresFlag !== undefined)
    .map(({ roundIndex, optionIndex }) => `R${roundIndex + 1} v${optionIndex + 1}`);
  assert.deepEqual(locks, ['R3 v5', 'R5 v4', 'R10 v5'], '3 замка по флагу (2.1.0)');

  const barriers = allOptionEntries()
    .filter(({ option }) => option.barrier === true)
    .map(({ roundIndex, optionIndex }) => `R${roundIndex + 1} v${optionIndex + 1}`);
  assert.deepEqual(barriers, ['R3 v1', 'R6 v4', 'R8 v4', 'R10 v3', 'R10 v5'], '5 барьеров (2.1.0)');

  const flagUsage = allOptionEntries()
    .filter(({ option }) =>
      option.requiresFlag === 'ai_tools' ||
      (option.requires !== undefined && option.requires.flag === 'ai_tools'))
    .map(({ roundIndex, optionIndex }) => `R${roundIndex + 1} v${optionIndex + 1}`);
  assert.deepEqual(flagUsage, ['R3 v4', 'R3 v5', 'R7 v4'], 'ai_tools требуется в 3 вариантах');
  const aiToolsSetter = allOptionEntries()
    .filter(({ option }) => option.setsFlag === 'ai_tools')
    .map(({ roundIndex, optionIndex }) => `R${roundIndex + 1} v${optionIndex + 1}`);
  assert.deepEqual(aiToolsSetter, ['R1 v2'], 'ai_tools ставится в R1 v2');

  assert.equal(logic.ROUNDS[8].options[3].requiresFlag, undefined, 'R9 v4 не замок');
  assert.deepEqual(logic.ROUNDS[8].options[3].requires, { adap: 7 }, 'R9 v4 — мягкое adap >= 7');
});

test('QA 2.1.0 (AC-51): applyChoice — rntCost при выполнении и деградации, кламп 10, без мутации входа', () => {
  const base = logic.createGame('copywriter');

  const r4v3 = logic.ROUNDS[3].options[2];
  assert.equal(r4v3.text, 'Продавить регламент');

  const degradedState = { ...base, round: 3 };
  const degradedInfo = logic.getCheckInfo(r4v3, degradedState);
  assert.equal(degradedInfo.locked, false, 'R4 v3 доступен при деградации');
  assert.equal(degradedInfo.degraded, true, 'R4 v3 при res < 6 деградирует');
  const afterDegraded = logic.applyChoice(degradedState, 2);
  assert.equal(afterDegraded.rnt, 2, 'R4 v3 деградация: action 0 + rntCost 1 + fallback 1 = +2');
  assert.deepEqual(
    { exp: afterDegraded.exp, adap: afterDegraded.adap, res: afterDegraded.res },
    { exp: 7, adap: 2, res: 2 },
    'R4 v3 деградация: ослабленный эффект 6/3/2 + 1/−1/0'
  );

  const metState = { ...base, round: 3, res: 6 };
  const metInfo = logic.getCheckInfo(r4v3, metState);
  assert.equal(metInfo.locked, false, 'R4 v3 доступен при выполнении');
  assert.equal(metInfo.degraded, false, 'R4 v3 при res >= 6 выполнен');
  const afterMet = logic.applyChoice(metState, 2);
  assert.equal(afterMet.rnt, 1, 'R4 v3 выполнение: action 0 + rntCost 1 = +1');
  assert.deepEqual(
    { exp: afterMet.exp, adap: afterMet.adap, res: afterMet.res },
    { exp: 7, adap: 2, res: 7 },
    'R4 v3 выполнение: полный эффект 6/3/6 + 1/−1/+1'
  );

  const r6v4 = logic.ROUNDS[5].options[3];
  assert.equal(r6v4.text, 'Питч за 2 недели');
  assert.equal(r6v4.barrier, true, 'R6 v4 — барьер');
  const r6State = { ...base, round: 5 };
  assert.equal(logic.getCheckInfo(r6v4, r6State).locked, false, 'при rnt 0 барьер R6 v4 открыт');
  const afterR6 = logic.applyChoice(r6State, 3);
  assert.equal(afterR6.rnt, 1, 'R6 v4: action 0 + rntCost 1 (без fallback)');
  assert.deepEqual(
    { exp: afterR6.exp, adap: afterR6.adap, res: afterR6.res },
    { exp: 7, adap: 4, res: 2 },
    'R6 v4: эффект 6/3/2 + 1/+1/0'
  );

  const snapshot = JSON.stringify(degradedState);
  assert.deepEqual(
    logic.applyChoice(degradedState, 2),
    afterDegraded,
    'повторный applyChoice даёт то же состояние'
  );
  assert.equal(JSON.stringify(degradedState), snapshot, 'входное состояние не мутировано');

  const r9v3 = logic.ROUNDS[8].options[2];
  assert.equal(r9v3.text, 'Решить проблему вручную');
  const highState = { ...base, round: 8, rnt: logic.MAX_RNT };
  const afterClamp = logic.applyChoice(highState, 2);
  assert.equal(afterClamp.rnt, logic.MAX_RNT, 'rnt с rntCost клампится на 10');
});

test('QA 2.1.0 (AC-51, AC-53): R9 v4 доступен без ai_tools; adap >= 7 — полный эффект, иначе fallback и rnt +2', () => {
  const option = logic.ROUNDS[8].options[3];
  assert.equal(option.text, 'Перенастроить AI-инструменты');
  assert.equal(option.reaction, 'action');
  assert.equal(option.rntCost, 1);
  assert.equal(option.requiresFlag, undefined, 'R9 v4 больше не замок по ai_tools');
  assert.equal(option.barrier, undefined, 'R9 v4 не барьер');
  const base = logic.createGame('copywriter');

  const lowState = { ...base, round: 8, adap: 6, flags: [] };
  const lowInfo = logic.getCheckInfo(option, lowState);
  assert.equal(lowInfo.locked, false, 'R9 v4 без ai_tools не заблокирован (adap 6)');
  assert.equal(lowInfo.degraded, true, 'R9 v4 при adap 6 деградирует');
  assert.equal(lowInfo.requirement, 'Нужно: Адаптивность 7+');
  assert.equal(logic.getAvailableOptions(lowState)[3].locked, false, 'R9 v4 есть среди доступных');
  const afterLow = logic.applyChoice(lowState, 3);
  assert.equal(afterLow.rnt, 2, 'R9 v4 деградация: fallback 1 + rntCost 1 = +2');
  assert.deepEqual(
    { exp: afterLow.exp, adap: afterLow.adap, res: afterLow.res },
    { exp: base.exp + 1, adap: 6, res: base.res },
    'R9 v4 fallback: +1/0/0'
  );

  const highState = { ...base, round: 8, adap: 7, flags: [] };
  const highInfo = logic.getCheckInfo(option, highState);
  assert.equal(highInfo.locked, false, 'R9 v4 без ai_tools не заблокирован (adap 7)');
  assert.equal(highInfo.degraded, false, 'R9 v4 при adap 7 выполнен');
  const afterHigh = logic.applyChoice(highState, 3);
  assert.equal(afterHigh.rnt, 1, 'R9 v4 выполнение: action 0 + rntCost 1 = +1');
  assert.deepEqual(
    { exp: afterHigh.exp, adap: afterHigh.adap, res: afterHigh.res },
    { exp: base.exp + 1, adap: 8, res: base.res },
    'R9 v4 полный эффект: +1/+1/0'
  );

  const flagged = { ...base, round: 8, adap: 3, flags: ['ai_tools'] };
  assert.equal(
    logic.getCheckInfo(option, flagged).degraded,
    true,
    'флаг ai_tools не заменяет adap >= 7'
  );
});

function r210PlayPath(roleId, moves) {
  let state = logic.createGame(roleId);
  const trail = [];
  moves.forEach((optionIndex, step) => {
    const status = logic.getAvailableOptions(state)[optionIndex];
    assert.ok(status, `шаг ${step + 1}: нет варианта ${optionIndex}`);
    assert.equal(
      status.locked,
      false,
      `шаг ${step + 1} (R${state.round + 1}, вариант ${optionIndex + 1}): вариант заблокирован`
    );
    trail.push(logic.getCheckInfo(logic.ROUNDS[state.round].options[optionIndex], state));
    state = logic.applyChoice(state, optionIndex);
  });
  return { state, trail };
}

test('QA 2.1.0 (AC-56): 4 дорогих хода без переосмысления закрывают барьер R8, переосмысление его открывает', () => {
  const roleId = 'ux-researcher';
  const prefix = [1, 2, 2, 2, 2, 3]; // R1 v2, R2 v3, R3 v3, R4 v3, R5 v3, R6 v4
  const pathA = prefix.concat([3, 0, 1, 1]); // R7 v4, R8 v1, R9 v2, R10 v2
  const resultA = r210PlayPath(roleId, pathA);

  [3, 4, 5, 6].forEach((step) => {
    const option = logic.ROUNDS[step].options[pathA[step]];
    assert.equal(option.rntCost, 1, `шаг ${step + 1} (R${step + 1}): rntCost 1`);
    assert.equal(
      resultA.trail[step].degraded,
      false,
      `шаг ${step + 1} (R${step + 1}): дорогой ход не должен деградировать`
    );
  });

  let state = logic.createGame(roleId);
  prefix.concat([3]).forEach((optionIndex) => {
    state = logic.applyChoice(state, optionIndex);
  });
  assert.equal(state.round, 7, 'после R7 должны быть на входе в R8');
  assert.equal(state.rnt, 4, 'после 4 дорогих ходов напряжение 4');
  assert.deepEqual(state.flags, ['ai_tools'], 'флаг ai_tools получен в R1 v2');
  const r8v4 = logic.ROUNDS[7].options[3];
  assert.equal(r8v4.text, 'Уйти в другую компанию');
  assert.equal(r8v4.barrier, true, 'R8 v4 — барьерный вариант');
  const r8Avail = logic.getAvailableOptions(state);
  assert.equal(r8Avail[3].locked, true, 'барьер R8 v4 закрыт при rnt 4');
  assert.equal(r8Avail[3].lockReason, logic.CONDITION_TEXTS.barrierLock, 'причина — высокое напряжение');
  assert.equal(r8Avail[0].locked, false, 'R8 v1 остаётся доступным');
  assert.throws(
    () => logic.applyChoice(state, 3),
    /Вариант заблокирован/,
    'применить закрытый барьер R8 v4 нельзя'
  );

  assert.equal(resultA.state.finished, true, 'путь A завершён за 10 раундов');
  assert.equal(resultA.state.barrierHit, true, 'barrierHit на итогах пути A');
  assert.equal(resultA.state.rnt, 2, 'путь A: после переосмыслений R9/R10 напряжение 2');
  assert.deepEqual(
    logic.getResults(resultA.state).map((item) => item.value),
    [6, 11, 8],
    'итоговые навыки пути A (ux-researcher)'
  );
  const cognitiveA = logic.getConclusion(resultA.state).cognitive;
  assert.equal(cognitiveA.barrierHit, true, 'cognitive.barrierHit пути A');
  assert.equal(cognitiveA.barrierNote, logic.RNT_CONCLUSIONS.barrierNote, 'barrierNote пути A');
  assert.equal(cognitiveA.band, 'tension', 'полоса пути A');

  const pathB = prefix.concat([1, 3, 1, 1]); // R7 v2 (переосмысление), R8 v4, R9 v2, R10 v2
  const resultB = r210PlayPath(roleId, pathB);
  let stateB = logic.createGame(roleId);
  prefix.forEach((optionIndex) => {
    stateB = logic.applyChoice(stateB, optionIndex);
  });
  assert.equal(stateB.rnt, 3, 'перед R7 напряжение 3');
  const r7v2 = logic.ROUNDS[6].options[1];
  assert.equal(r7v2.text, 'Выбрать 2 фокуса');
  assert.equal(r7v2.reaction, 'reappraisal', 'R7 v2 — переосмысление');
  stateB = logic.applyChoice(stateB, 1);
  assert.equal(stateB.round, 7, 'после R7 v2 на входе в R8');
  assert.equal(stateB.rnt, 1, 'переосмысление снижает напряжение 3 → 1');
  const r8AvailB = logic.getAvailableOptions(stateB);
  assert.equal(r8AvailB[3].locked, false, 'при rnt 1 барьер R8 v4 открыт');
  assert.equal(r8AvailB[3].degraded, false, 'у R8 v4 нет мягкого условия');
  assert.equal(resultB.state.finished, true, 'путь B завершён');
  assert.ok(resultB.state.flags.includes('market_leap'), 'путь B получает флаг market_leap в R8 v4');
  assert.equal(resultB.state.barrierHit, false, 'путь B без барьера');
  assert.equal(resultB.state.rnt, 0, 'к финалу пути B напряжение 0');
  assert.deepEqual(
    logic.getResults(resultB.state).map((item) => item.value),
    [4, 12, 9],
    'итоговые навыки пути B (ux-researcher)'
  );
  const cognitiveB = logic.getConclusion(resultB.state).cognitive;
  assert.equal(cognitiveB.barrierHit, false, 'cognitive.barrierHit пути B');
  assert.equal(cognitiveB.barrierNote, null, 'barrierNote пути B отсутствует');
  assert.equal(cognitiveB.band, 'calm', 'полоса пути B');
});

test('QA 2.1.0 (AC-54, S36): тексты об избегании и смелых ходах; старые формулировки не вернулись', () => {
  const overload = logic.RNT_CONCLUSIONS.overload;
  assert.match(overload, /избегание/i, 'overload должен упоминать избегание');
  assert.match(overload, /смелые ходы/i, 'overload должен упоминать смелые ходы');
  assert.equal(/RNT/i.test(overload), false, 'overload: термин RNT');
  assert.equal(/\brnt\b/i.test(overload), false, 'overload: термин rnt');
  assert.equal(/\d/.test(overload), false, 'overload: цифра в тексте');

  const intro = sliceBetween(HTML, 'id="screen-intro"', 'id="screen-round"');
  assert.ok(
    intro.includes('Избегание и самые смелые шаги повышают напряжение, а переосмысление ситуации помогает его снизить.'),
    'интро без согласованной фразы про избегание и смелые шаги'
  );
  assert.ok(
    intro.includes('При «Перегрузе» один из вариантов действий становится недоступен.'),
    'интро без согласованной фразы про «Перегруз»'
  );
  [
    'Избегание копит напряжение',
    'Избегание и самые смелые ходы копят напряжение, переосмысление ситуации его снижает.',
    'При «Перегрузе» один из проактивных ходов становится недоступен.'
  ].forEach((legacy) => {
    assert.equal(intro.includes(legacy), false, `старая фраза интро вернулась: ${legacy}`);
  });

  ['до 7–8', '10 или 0'].forEach((legacy) => {
    assert.equal(HTML.includes(legacy), false, `index.html содержит старое «${legacy}»`);
    assert.equal(LOGIC.includes(legacy), false, `logic.js содержит старое «${legacy}»`);
    assert.equal(DATA.includes(legacy), false, `data.js содержит старое «${legacy}»`);
    assert.equal(UI.includes(legacy), false, `ui.js содержит старое «${legacy}»`);
  });
});

/* ---------- Версия 2.2.0: дизайн (HUD, нативные шкалы, атмосфера) ---------- */

const HUD_STAT_LABELS = {
  exp: { abbr: 'Экспертиза', title: 'Экспертиза' },
  adap: { abbr: 'Адаптивность', title: 'Адаптивность' },
  res: { abbr: 'Ресурс', title: 'Ресурс' }
};

function miniStatBlock(html, key) {
  return sliceBetween(html, '<div class="mini-stat" id="stat-' + key + '">', '</div>');
}

function parseProgressTag(tag) {
  const attrs = {};
  const regex = /([a-z][a-z-]*)="([^"]*)"/g;
  let match = regex.exec(tag);
  while (match) {
    attrs[match[1]] = match[2];
    match = regex.exec(tag);
  }
  return attrs;
}

function progressTagsIn(html, key) {
  const block = miniStatBlock(html, key);
  return { block, tags: block.match(/<progress\b[^>]*>/g) || [] };
}

function statBarsReady(html, key) {
  const { tags } = progressTagsIn(html, key);
  if (tags.length !== 1) {
    return false;
  }
  const attrs = parseProgressTag(tags[0]);
  return attrs.class === 'mini-stat__bar' &&
    attrs.id === 'bar-' + key &&
    attrs.max === String(logic.MAX_STAT) &&
    attrs.value === '0' &&
    attrs['aria-hidden'] === 'true';
}

function hudBlock(html) {
  return sliceBetween(html, '<div class="round-hud">', '<p class="status" id="choice-status"');
}

test('QA 2.2.0: разметка HUD — .round-hud, три нативных progress и полные подписи', () => {
  assert.equal((HTML.match(/class="round-hud"/g) || []).length, 1, 'должен быть ровно один .round-hud');
  const hud = hudBlock(HTML);
  assert.ok(/<dl class="mini-stats"/.test(hud), 'в .round-hud нет dl.mini-stats');
  assert.ok(/id="tension-badge"/.test(hud), 'в .round-hud нет бейджа состояния');
  assert.equal(/\sstyle=/.test(hud), false, 'в .round-hud появился inline style');
  assert.equal((hud.match(/<progress\b/g) || []).length, 3, 'в HUD должно быть три progress');
  assert.equal(
    /<progress(?![^>]*aria-hidden="true")/.test(hud),
    false,
    'у каждой шкалы HUD должен быть aria-hidden="true"'
  );

  logic.KEYS.forEach((key) => {
    const expected = HUD_STAT_LABELS[key];
    const { block, tags } = progressTagsIn(HTML, key);
    assert.equal(tags.length, 1, `stat-${key}: должен быть ровно один progress`);

    const attrs = parseProgressTag(tags[0]);
    assert.equal(attrs.class, 'mini-stat__bar', `stat-${key}: класс шкалы`);
    assert.equal(attrs.id, 'bar-' + key, `stat-${key}: id шкалы`);
    assert.equal(attrs.max, '15', `stat-${key}: max шкалы`);
    assert.equal(attrs.max, String(logic.MAX_STAT), `stat-${key}: max должен совпадать с MAX_STAT`);
    assert.equal(attrs.value, '0', `stat-${key}: начальное value шкалы`);
    assert.equal(attrs['aria-hidden'], 'true', `stat-${key}: шкала должна быть скрыта от скринридера`);
    assert.equal(/\sstyle=/.test(tags[0]), false, `stat-${key}: inline style на progress`);

    assert.ok(block.includes('<dd id="current-' + key + '">'), `stat-${key}: нет dd значения`);
    assert.ok(
      block.indexOf('</dd>') < block.indexOf('<progress'),
      `stat-${key}: шкала должна идти после значения`
    );
    assert.ok(
      /<dd[^>]*>\s*<progress\b/.test(block),
      `stat-${key}: шкала должна лежать внутри <dd> (валидный content model dl)`
    );

    const abbr = block.match(/<abbr title="([^"]*)">([^<]*)<\/abbr>/);
    assert.ok(abbr, `stat-${key}: нет abbr с title`);
    assert.equal(abbr[1], expected.title, `stat-${key}: title у abbr`);
    assert.equal(abbr[2], expected.abbr, `stat-${key}: текст abbr`);
    assert.equal(/\./.test(abbr[2]), false, `stat-${key}: сокращение с точкой в подписи (${abbr[2]})`);
    assert.equal(
      abbr[2].replace(expected.abbr, '').length,
      0,
      `stat-${key}: лишние символы в подписи (${abbr[2]})`
    );
  });
});

test('QA 2.2.0: бейдж состояния внутри .round-hud, но вне <dl> и после него', () => {
  const hud = hudBlock(HTML);
  const dlMatch = hud.match(/<dl[^>]*class="[^"]*mini-stats[^"]*"[^>]*>[\s\S]*?<\/dl>/);
  assert.ok(dlMatch, 'в .round-hud нет dl.mini-stats');
  assert.equal(/tension-badge/.test(dlMatch[0]), false, 'бейдж остался внутри dl.mini-stats');

  const dlEnd = dlMatch.index + dlMatch[0].length;
  const badgeTag = hud.match(/<p\b[^>]*id="tension-badge"[^>]*>/);
  assert.ok(badgeTag, 'нет тега бейджа');
  const badgeStart = badgeTag.index;
  const badgeIndex = hud.indexOf('id="tension-badge"');
  assert.ok(badgeStart > dlEnd, 'бейдж должен быть после закрывающего </dl>');
  assert.equal(
    /[^\s]/.test(hud.slice(dlEnd, badgeStart)),
    false,
    'между </dl> и бейджем есть посторонний контент'
  );
  assert.ok(/data-band="calm"/.test(badgeTag[0]), 'начальный data-band бейджа не calm');
  assert.equal(/\sstyle=/.test(badgeTag[0]), false, 'inline style на бейдже');
  assert.ok(/id="tension-level"/.test(hud.slice(badgeIndex)), 'подпись уровня не в блоке бейджа');

  const beforeDl = hud.slice(0, dlMatch.index).replace('<div class="round-hud">', '');
  assert.equal(/[^\s]/.test(beforeDl), false, 'dl.mini-stats должна быть первым элементом .round-hud');
});

test('QA 2.2.0: updateTensionBadge ставит data-band на body, updateStatBars — нативные шкалы', () => {
  const tensionFn = sliceBetween(UI, 'function updateTensionBadge(', 'function updateStatBars(');
  assert.ok(
    /function updateTensionBadge\(currentState\) \{\s*document\.body\.dataset\.band = logic\.rntBand\(currentState\);/.test(tensionFn),
    'updateTensionBadge не первой строкой ставит document.body.dataset.band = logic.rntBand(currentState)'
  );
  assert.ok(
    /paintTensionBadge\('tension-badge', 'tension-level', currentState\)/.test(tensionFn),
    'updateTensionBadge не обновляет бейдж раунда'
  );
  assert.ok(
    /paintTensionBadge\('intro-tension', 'intro-tension-level', currentState\)/.test(tensionFn),
    'updateTensionBadge не обновляет бейдж интро'
  );

  const barsFn = sliceBetween(UI, 'function updateStatBars(', 'function renderRound(');
  assert.ok(
    /function updateStatBars\(currentState\) \{\s*KEYS\.forEach\(function \(key\) \{/.test(barsFn),
    'updateStatBars не обходит KEYS'
  );
  assert.ok(/var bar = byId\('bar-' \+ key\);/.test(barsFn), "шкала берётся не через byId('bar-' + key)");
  assert.ok(/if \(bar\) \{/.test(barsFn), 'нет защиты if (bar) от отсутствующей шкалы');
  assert.ok(/bar\.max = logic\.MAX_STAT;/.test(barsFn), 'bar.max не берётся из logic.MAX_STAT');
  assert.ok(/bar\.value = currentState\[key\];/.test(barsFn), 'bar.value не берётся из currentState[key]');
  assert.ok(barsFn.indexOf('bar.max') < barsFn.indexOf('bar.value'), 'max должен ставиться раньше value');
  assert.equal(/\b15\b/.test(barsFn), false, 'в updateStatBars захардкожено 15');
  assert.equal(/\.style\./.test(barsFn), false, 'updateStatBars пишет в element.style');
});

test('QA 2.2.0: renderRound и makeChoice вызывают updateStatBars в нужном порядке', () => {
  const render = sliceBetween(UI, 'function renderRound()', 'function describeApplied(');
  assert.ok(
    /updateTensionBadge\(state\);\s*updateStatBars\(state\);/.test(render),
    'в renderRound updateStatBars(state) не идёт сразу после updateTensionBadge(state)'
  );
  assert.equal(
    (render.match(/updateStatBars\(/g) || []).length,
    1,
    'updateStatBars вызывается в renderRound не один раз'
  );
  assert.ok(
    render.indexOf('updateTensionBadge(state)') < render.indexOf('updateStatBars(state)'),
    'в renderRound бейдж должен обновляться раньше шкал'
  );

  const makeChoice = sliceBetween(UI, 'function makeChoice(', 'function nextStep(');
  assert.ok(
    /animateStats\(before, after\);\s*updateStatBars\(after\);/.test(makeChoice),
    'в makeChoice updateStatBars(after) не идёт сразу после animateStats(before, after)'
  );
  assert.equal(
    (makeChoice.match(/updateStatBars\(/g) || []).length,
    1,
    'updateStatBars вызывается в makeChoice не один раз'
  );
  assert.ok(
    makeChoice.indexOf('updateTensionBadge(after)') > -1 &&
      makeChoice.indexOf('updateTensionBadge(after)') < makeChoice.indexOf('updateStatBars(after)'),
    'в makeChoice бейдж должен обновляться раньше шкал'
  );
  assert.equal(
    (UI.match(/updateStatBars\(/g) || []).length,
    3,
    'ожидались ровно 3 упоминания updateStatBars: определение и два вызова'
  );
});

test('QA 2.2.0: restart и btn-back сбрасывают data-band на calm', () => {
  const restartFn = sliceBetween(UI, 'function restart()', 'function bind()');
  assert.ok(
    restartFn.includes("document.body.dataset.band = 'calm';"),
    'restart не сбрасывает document.body.dataset.band'
  );
  assert.ok(/showScreen\('screen-start'/.test(restartFn), 'restart не возвращает на стартовый экран');

  const backFn = sliceBetween(UI, "byId('btn-back').addEventListener('click', function () {", '});');
  assert.ok(
    backFn.includes("document.body.dataset.band = 'calm';"),
    'обработчик btn-back не сбрасывает document.body.dataset.band'
  );
  assert.ok(/showScreen\('screen-start'/.test(backFn), 'btn-back не возвращает на стартовый экран');

  assert.equal(
    (UI.match(/document\.body\.dataset\.band = 'calm';/g) || []).length,
    2,
    'сброс data-band на calm должен быть ровно в двух местах (restart и btn-back)'
  );
});

test('QA 2.2.0: плашки карточки собраны в option-card__footer, aria-describedby сохранён', () => {
  const render = sliceBetween(UI, 'function renderRound()', 'function describeApplied(');
  assert.ok(
    /var footer = document\.createElement\('span'\);\s*footer\.className = 'option-card__footer';/.test(render),
    'footer создаётся не как span.option-card__footer'
  );
  ['requirement', 'hint', 'lock'].forEach((name) => {
    assert.ok(
      new RegExp('footer\\.appendChild\\(' + name + '\\)').test(render),
      `${name} не добавляется в footer`
    );
    assert.equal(
      new RegExp('card\\.appendChild\\(' + name + '\\)').test(render),
      false,
      `${name} добавляется напрямую в card`
    );
  });
  assert.ok(
    /if \(footer\.childNodes\.length\) \{\s*card\.appendChild\(footer\);\s*\}/.test(render),
    'footer не добавляется в card только при наличии плашек'
  );
  assert.ok(
    render.indexOf('footer.appendChild(requirement)') > -1 &&
      render.indexOf('footer.appendChild(requirement)') < render.indexOf('footer.appendChild(hint)') &&
      render.indexOf('footer.appendChild(hint)') < render.indexOf('footer.appendChild(lock)'),
    'порядок плашек в footer нарушен: requirement → hint → lock'
  );

  assert.ok(/describedBy\.push\(requirement\.id\)/.test(render), 'requirement.id не попадает в aria-describedby');
  assert.ok(/describedBy\.push\(hint\.id\)/.test(render), 'hint.id не попадает в aria-describedby');
  assert.ok(/describedBy\.push\(lock\.id\)/.test(render), 'lock.id не попадает в aria-describedby');
  assert.ok(
    /card\.setAttribute\('aria-describedby', describedBy\.join\(' '\)\)/.test(render),
    'aria-describedby потерян при переносе плашек в footer'
  );
  assert.ok(
    render.indexOf("card.setAttribute('aria-describedby'") > render.indexOf('describedBy.push(lock.id)'),
    'aria-describedby ставится до сбора всех id'
  );
  assert.ok(
    render.indexOf('card.appendChild(footer)') < render.indexOf('describedBy.length'),
    'footer должен добавляться до установки aria-describedby'
  );
});

test('QA 2.2.0: CSS атмосферы, HUD и медиа-запроса 640px', () => {
  ['tension', 'overload'].forEach((band) => {
    const selector = 'body[data-band="' + band + '"]';
    assert.ok(CSS_RULES.has(selector), `нет правила ${selector}`);
    ['--atmo-bg', '--atmo-glow', '--atmo-border', '--atmo-shadow'].forEach((prop) => {
      assert.ok(CSS_RULES.get(selector)[prop], `${selector}: нет ${prop}`);
    });
  });

  const bodyRule = CSS_RULES.get('body');
  assert.ok(bodyRule, 'нет правила body');
  ['--atmo-bg', '--atmo-glow', '--atmo-border', '--atmo-shadow'].forEach((prop) => {
    assert.ok(bodyRule[prop], `body: нет ${prop}`);
  });
  assert.equal(bodyRule['background-color'], 'var(--atmo-bg)', 'body: background-color не из --atmo-bg');
  assert.equal(bodyRule['background-image'], 'var(--atmo-glow)', 'body: background-image не из --atmo-glow');

  const screenRule = CSS_RULES.get('.screen') || {};
  assert.ok(screenRule.border, '.screen: нет border');
  assert.ok(screenRule['box-shadow'], '.screen: нет box-shadow');

  const hudRule = CSS_RULES.get('.round-hud') || {};
  assert.ok(hudRule.display, '.round-hud: нет display');
  assert.ok(CSS_RULES.has('.round-hud .mini-stats'), 'нет правила .round-hud .mini-stats');
  const hudStat = CSS_RULES.get('.round-hud .mini-stat');
  assert.ok(hudStat, 'нет правила .round-hud .mini-stat');
  assert.equal(hudStat.position, undefined, '.round-hud .mini-stat снова задаёт position (нужен был для ::after)');
  assert.equal(
    hudStat['padding-bottom'],
    undefined,
    '.round-hud .mini-stat снова резервирует padding-bottom под старый ::after'
  );

  assert.equal(/--pct/.test(CSS), false, 'в CSS остался старый --pct');
  assert.equal(/\.mini-stat[^{}]*::after/.test(CSS), false, 'в CSS остался ::after у .mini-stat');
  assert.equal(CSS_RULES.has('.round-hud .mini-stat::after'), false, 'в CSS есть .round-hud .mini-stat::after');

  ['calm', 'tension', 'overload'].forEach((band) => {
    assert.ok(
      CSS_RULES.has('.round-hud .tension-badge[data-band="' + band + '"]'),
      `нет правила .round-hud .tension-badge[data-band="${band}"]`
    );
  });

  const mediaStart = CSS.lastIndexOf('@media (max-width: 640px)');
  assert.ok(mediaStart > -1, 'нет медиа-запроса 640px для HUD');
  const media = CSS.slice(mediaStart);
  assert.ok(/\.round-hud/.test(media), 'в медиа-запросе 640px нет .round-hud');
});

test('QA 2.2.0: CSS нативных шкал, флеша и карточек — обязательные правила', () => {
  const bar = CSS_RULES.get('.mini-stat__bar');
  assert.ok(bar, 'нет правила .mini-stat__bar');
  assert.ok(bar.height, '.mini-stat__bar: нет height');
  assert.ok(bar.background, '.mini-stat__bar: нет background трека');

  ['::-webkit-progress-bar', '::-webkit-progress-value', '::-moz-progress-bar'].forEach((pseudo) => {
    const rule = CSS_RULES.get('.mini-stat__bar' + pseudo);
    assert.ok(rule, `нет правила .mini-stat__bar${pseudo}`);
    assert.ok(rule.background, `.mini-stat__bar${pseudo}: нет background`);
  });

  const valueColor = cssColor('.mini-stat__bar::-webkit-progress-value', 'background');
  const trackColor = cssColor('.mini-stat__bar', 'background');
  assert.equal(
    cssColor('.mini-stat__bar::-moz-progress-bar', 'background'),
    valueColor,
    'Firefox и WebKit получают разный цвет заполнения шкалы'
  );
  const fillRatio = contrast(valueColor, trackColor);
  assert.ok(
    fillRatio >= 3,
    `заполнение шкалы на треке ниже 3:1 (${valueColor} на ${trackColor}): ${fillRatio.toFixed(2)}:1`
  );

  ['is-up', 'is-down', 'is-flat'].forEach((state) => {
    assert.ok(
      CSS_RULES.has('.round-hud .mini-stat.' + state),
      `нет правила .round-hud .mini-stat.${state} (флеш перебит базовым .round-hud .mini-stat)`
    );
  });

  const card = CSS_RULES.get('.option-card') || {};
  assert.ok(card.background && card.color, '.option-card: нет background/color');
  assert.ok(CSS_RULES.has('.option-card:hover:not(.is-locked)'), 'нет правила .option-card:hover:not(.is-locked)');

  const footer = CSS_RULES.get('.option-card__footer');
  assert.ok(footer, 'нет правила .option-card__footer');
  assert.equal(footer.display, 'flex', '.option-card__footer не flex-колонка');

  const requirement = CSS_RULES.get('.option-card__requirement');
  assert.ok(requirement, 'нет правила .option-card__requirement');
  assert.ok(requirement.background, '.option-card__requirement без светлого фона');

  ['c-gray', 'c-blue', 'c-cyan', 'c-pink', 'c-sand'].forEach((cls) => {
    const rule = CSS_RULES.get('.' + cls) || {};
    assert.ok(rule.background, `.${cls}: нет фона`);
    assert.ok(rule['border-top-color'], `.${cls}: нет border-top-color`);
  });

  const pilot = CSS_RULES.get('.option-card--pilot');
  assert.ok(pilot, 'нет правила .option-card--pilot');
  assert.ok(pilot['border-top-color'], '.option-card--pilot: нет border-top-color');
});

test('QA 2.2.0: контраст новых светлых фонов карточек не ниже WCAG AA 4.5:1', () => {
  const checks = [];
  const cardClasses = ['c-gray', 'c-blue', 'c-cyan', 'c-pink', 'c-sand'];

  cardClasses.forEach((cls) => {
    const fg = cssColor('.' + cls, 'color', '.option-card');
    const bg = cssColor('.' + cls, 'background');
    assert.notEqual(bg, '#ffffff', `.${cls}: фон должен быть светлым цветным, а не белым`);
    checks.push([fg, bg, `карточка .${cls}: текст на светлом фоне`]);
  });

  checks.push([
    cssColor('.option-card', 'color'),
    cssColor('.option-card', 'background'),
    'базовая карточка .option-card'
  ]);
  checks.push([
    cssColor('.option-card__requirement', 'color'),
    cssColor('.option-card__requirement', 'background'),
    'требование .option-card__requirement на своём фоне'
  ]);
  checks.push([
    cssColor('.option-card--pilot', 'color', '.option-card'),
    cssColor('.option-card--pilot', 'background', '.c-sand'),
    'карточка пилота .option-card--pilot на фоне .c-sand'
  ]);

  checks.forEach(([fg, bg, label]) => {
    const ratio = contrast(fg, bg);
    assert.ok(ratio >= 4.5, `${label} (${fg} на ${bg}): ${ratio.toFixed(2)}:1 < 4.5:1`);
  });
});

test('QA 2.2.0: контраст атмосферы, HUD и флешей не ниже WCAG AA 4.5:1', () => {
  const textColor = cssColor(':root', '--text');
  const mutedColor = cssColor(':root', '--muted');
  const atmoBgs = [];

  [
    ['body', 'спокойствие (по умолчанию)'],
    ['body[data-band="tension"]', 'напряжение'],
    ['body[data-band="overload"]', 'перегруз']
  ].forEach(([selector, label]) => {
    const bg = cssColor(selector, '--atmo-bg');
    atmoBgs.push(bg);
    const textRatio = contrast(textColor, bg);
    assert.ok(
      textRatio >= 4.5,
      `основной текст на фоне атмосферы «${label}» (${bg}): ${textRatio.toFixed(2)}:1 < 4.5:1`
    );
    const mutedRatio = contrast(mutedColor, bg);
    assert.ok(
      mutedRatio >= 4.5,
      `приглушённый текст на фоне атмосферы «${label}» (${bg}): ${mutedRatio.toFixed(2)}:1 < 4.5:1`
    );
  });
  assert.equal(new Set(atmoBgs).size, 3, 'фоны полос атмосферы должны различаться');

  const hudBg = cssColor('.round-hud .mini-stat', 'background');
  const hudLabel = cssColor('.round-hud .mini-stat dt', 'color', '.mini-stat dt');
  const labelRatio = contrast(hudLabel, hudBg);
  assert.ok(labelRatio >= 4.5, `подпись HUD (${hudLabel} на ${hudBg}): ${labelRatio.toFixed(2)}:1 < 4.5:1`);
  const valueRatio = contrast(textColor, hudBg);
  assert.ok(valueRatio >= 4.5, `значение HUD (${textColor} на ${hudBg}): ${valueRatio.toFixed(2)}:1 < 4.5:1`);

  [
    ['.round-hud .mini-stat.is-up', 'рост'],
    ['.round-hud .mini-stat.is-down', 'падение']
  ].forEach(([selector, label]) => {
    const fg = cssColor(selector, 'color');
    const bg = cssColor(selector, 'background');
    const ratio = contrast(fg, bg);
    assert.ok(ratio >= 4.5, `флеш «${label}» (${fg} на ${bg}): ${ratio.toFixed(2)}:1 < 4.5:1`);
  });
});

test('QA 2.2.0: смысловые инварианты — max шкал равен MAX_STAT, старт calm, значения в диапазоне', () => {
  assert.equal(logic.MAX_STAT, 15, 'MAX_STAT изменился — разметка max="15" разойдётся с логикой');

  logic.KEYS.forEach((key) => {
    const attrs = parseProgressTag(progressTagsIn(HTML, key).tags[0]);
    assert.equal(attrs.max, String(logic.MAX_STAT), `bar-${key}: max в разметке не равен logic.MAX_STAT`);
  });

  logic.ROLES.forEach((role) => {
    const start = logic.createGame(role.id);
    logic.KEYS.forEach((key) => {
      assert.ok(Number.isInteger(start[key]), `${role.id}/${key}: стартовое значение не целое`);
      assert.ok(
        start[key] >= 0 && start[key] <= logic.MAX_STAT,
        `${role.id}/${key}: старт ${start[key]} вне 0…${logic.MAX_STAT}`
      );
    });
    assert.equal(
      logic.rntBand(start),
      'calm',
      `${role.id}: старт должен быть calm — иначе сброс band на calm в restart/btn-back расходится с логикой`
    );

    let state = start;
    let steps = 0;
    while (!state.finished) {
      const statuses = logic.getAvailableOptions(state);
      const open = statuses.find((item) => !item.locked);
      assert.ok(open, `${role.id}, раунд ${state.round + 1}: нет доступного варианта`);
      state = logic.applyChoice(state, open.index);
      steps += 1;
      logic.KEYS.forEach((key) => {
        assert.ok(
          Number.isInteger(state[key]) && state[key] >= 0 && state[key] <= logic.MAX_STAT,
          `${role.id}, шаг ${steps}/${key}: значение ${state[key]} вне 0…${logic.MAX_STAT} (шкала progress)`
        );
      });
      assert.ok(steps <= logic.ROUNDS.length, `${role.id}: игра не завершилась за ${logic.ROUNDS.length} раундов`);
    }
    assert.equal(steps, logic.ROUNDS.length, `${role.id}: число шагов должно равняться числу раундов`);
  });

  ['calm', 'tension', 'overload'].forEach((band) => {
    assert.ok(
      logic.RNT_BANDS.some((item) => item.id === band),
      `полоса ${band} для body[data-band] отсутствует в RNT_BANDS`
    );
  });
});

test('QA 2.2.0: проверки ловят поломку — мутации разметки, вызовов и сброса band', () => {
  const barsOk = (html) => logic.KEYS.every((key) => statBarsReady(html, key));
  assert.equal(barsOk(HTML), true, 'исходная разметка не проходит проверку шкал');
  assert.equal(
    barsOk(HTML.replace('id="bar-adap" max="15" value="0"', 'id="bar-adap" max="15" value="7"')),
    false,
    'не ловится ненулевое начальное value шкалы'
  );
  assert.equal(
    barsOk(HTML.replace('id="bar-res" max="15" value="0"', 'id="bar-res" max="10" value="0"')),
    false,
    'не ловится неверный max шкалы'
  );
  assert.equal(
    barsOk(HTML.replace('id="bar-exp" max="15" value="0" aria-hidden="true"', 'id="bar-exp" max="15" value="0"')),
    false,
    'не ловится пропажа aria-hidden у шкалы'
  );

  const render = sliceBetween(UI, 'function renderRound()', 'function describeApplied(');
  const renderOk = (src) => /updateTensionBadge\(state\);\s*updateStatBars\(state\);/.test(src);
  assert.equal(renderOk(render), true, 'исходный renderRound не проходит проверку вызова шкал');
  assert.equal(
    renderOk(render.replace('updateStatBars(state);', '')),
    false,
    'не ловится удаление вызова updateStatBars в renderRound'
  );

  const makeChoice = sliceBetween(UI, 'function makeChoice(', 'function nextStep(');
  const choiceOk = (src) => /animateStats\(before, after\);\s*updateStatBars\(after\);/.test(src);
  assert.equal(choiceOk(makeChoice), true, 'исходный makeChoice не проходит проверку вызова шкал');
  assert.equal(
    choiceOk(makeChoice.replace('updateStatBars(after);', '')),
    false,
    'не ловится удаление вызова updateStatBars в makeChoice'
  );

  const restartFn = sliceBetween(UI, 'function restart()', 'function bind()');
  const bandResetOk = (src) => src.includes("document.body.dataset.band = 'calm';");
  assert.equal(bandResetOk(restartFn), true, 'исходный restart не проходит проверку сброса band');
  assert.equal(
    bandResetOk(restartFn.replace("document.body.dataset.band = 'calm';", '')),
    false,
    'не ловится пропажа сброса band в restart'
  );
});


/* ---------- Версия 2.2.1: прямой пакет правок текстов и UX ---------- */

test('QA 2.2.1: первый раунд — инфинитив, замок ai_tools ссылается на «Освоить AI-инструменты»', () => {
  assert.deepEqual(
    logic.ROUNDS[0].options.map((option) => option.text),
    [
      'Проигнорировать изменения',
      'Освоить AI-инструменты',
      'Взять более сложные задачи',
      'Стать наставником команды'
    ],
    'тексты вариантов раунда 1'
  );
  assert.equal(
    logic.FLAGS.ai_tools.lockText,
    'Нужно в раунде 1 выбрать «Освоить AI-инструменты».',
    'замок ai_tools ссылается на старую формулировку'
  );
  assert.equal(/Освою|Проигнорирую/.test(DATA), false, 'старые формы 1-го лица остались в data.js');
});

test('QA 2.2.1: раунд 9 на «AI», в цитате раунда 2 одно «бы»', () => {
  const r9 = logic.ROUNDS[8];
  assert.equal(r9.options[0].text, 'Тоже свалить всё на сроки и AI');
  assert.equal(r9.options[3].text, 'Перенастроить AI-инструменты');
  logic.ROUNDS.forEach((round) => {
    round.options.forEach((option, index) => {
      assert.equal(/ИИ/.test(option.text), false, `${round.id}[${index}]: «ИИ» в тексте варианта`);
      assert.equal(/ИИ/.test(option.quote), false, `${round.id}[${index}]: «ИИ» в цитате`);
    });
  });
  const r2quote = logic.ROUNDS[1].options[0].quote;
  assert.equal(r2quote, 'Ладно, о повышении забуду — теперь бы удержаться');
  assert.equal(
    r2quote.split(/\s+/).filter((word) => word === 'бы').length,
    1,
    'в цитате R2 должно остаться одно «бы»'
  );
});

test('QA 2.2.1: цитаты раундов 4–10 — прямая речь от первого лица в кавычках UI', () => {
  const firstPersonPattern = new RegExp(
    '(^|[^А-Яа-яЁё])(' +
      [
        'я', 'меня', 'мне', 'мы', 'нас', 'нам', 'свой', 'свои', 'свою', 'своё',
        'сделаю', 'возьму', 'соберу', 'покажу', 'продавлю', 'останусь', 'буду',
        'пойду', 'стану', 'перейду', 'перенастрою', 'передам', 'сфокусируюсь',
        'притворяюсь', 'пересмотрю', 'затащу', 'дайте', 'давайте', 'воссоздам',
        'запускаю', 'планирую', 'могу', 'вывезу', 'освобожу', 'хочу'
      ].join('|') +
      ')([^А-Яа-яЁё]|$)',
    'i'
  );

  logic.ROUNDS.slice(3).forEach((round) => {
    round.options.forEach((option, index) => {
      const where = `${round.id}[${index}]`;
      assert.ok(option.quote.trim().length > 0, `${where}: пустая цитата`);
      assert.match(option.quote, firstPersonPattern, `${where}: цитата без прямой речи от первого лица`);
    });
  });

  const quoteWrap = "'\\u00AB' + option.quote + '\\u00BB'";
  assert.equal(
    UI.split(quoteWrap).length - 1,
    2,
    'UI должен оборачивать option.quote в «…» в карточке и в раскрытии'
  );
});

test('QA 2.2.1: «открыто преимущество» вместо «получен флаг»', () => {
  assert.equal(/получен флаг/i.test(UI), false, 'старая формулировка осталась в ui.js');
  assert.ok(UI.includes("'открыто преимущество: ' + label"), 'нет фразы в reveal-deltas');
  assert.ok(UI.includes("' Открыто преимущество: ' + label + '.'"), 'нет фразы в choice-status');
});

test('QA 2.2.1: единое название третьего навыка — «Ресурс»', () => {
  assert.equal(logic.LABELS.res, 'Ресурс');
  const results = logic.getResults({ ...logic.createGame('copywriter'), finished: true });
  assert.deepEqual(results.map((item) => item.label), ['Экспертиза', 'Адаптивность', 'Ресурс']);
  assert.equal(logic.SUPPORT_LINKS.res.goal, 'ресурс');
  assert.equal(
    logic.SUPPORT_LINKS.res.note,
    'Каталог бесплатных курсов: выберите направление, чтобы подтянуть ресурс.'
  );
  assert.ok(HTML.includes('<span class="stat__label">ресурс</span>'), 'подпись на интро не «ресурс»');
  assert.ok(HTML.includes('<abbr title="Ресурс">Ресурс</abbr>'), 'подпись HUD не «Ресурс»');
  assert.equal(
    /Ресурс развития|ресурс развития/.test(DATA + LOGIC + HTML),
    false,
    'старое название «Ресурс развития» осталось в данных, логике или разметке'
  );
});

test('QA 2.2.1: «Назад» сохраняет выбор роли, restart сбрасывает', () => {
  const backFn = sliceBetween(UI, "byId('btn-back').addEventListener('click', function () {", '});');
  assert.equal(/resetRoleSelection/.test(backFn), false, 'btn-back не должен сбрасывать выбор роли');
  assert.ok(/showScreen\('screen-start'/.test(backFn), 'btn-back не возвращает на стартовый экран');
  assert.ok(
    backFn.includes("document.body.dataset.band = 'calm';"),
    'btn-back не сбрасывает data-band на calm'
  );

  const restartFn = sliceBetween(UI, 'function restart()', 'function bind()');
  assert.ok(/resetRoleSelection\(\)/.test(restartFn), 'restart должен сбрасывать выбор роли');

  const selectRoleFn = sliceBetween(UI, 'function selectRole(roleId)', 'function resetRoleSelection()');
  assert.ok(/selectedRoleId = roleId/.test(selectRoleFn), 'selectRole не запоминает роль');
  assert.ok(
    /setAttribute\('aria-pressed', String\(button\.dataset\.roleId === roleId\)\)/.test(selectRoleFn),
    'selectRole не выставляет aria-pressed'
  );
  assert.ok(/byId\('btn-to-intro'\)\.disabled = false/.test(selectRoleFn), 'selectRole не включает «Продолжить»');
});

/* ---------- Версия 2.3: счётчик Яндекс.Метрики ---------- */

test('QA 2.3: CSP открывает только mc.yandex.ru и без unsafe-inline', () => {
  const match = HTML.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/);
  assert.ok(match, 'нет meta CSP');
  const csp = match[1];
  assert.ok(csp.startsWith("default-src 'none';"), 'default-src должен остаться none');
  assert.ok(csp.includes("script-src 'self' file: https://mc.yandex.ru;"), 'script-src без mc.yandex.ru');
  assert.ok(csp.includes("img-src 'self' data: https://mc.yandex.ru;"), 'img-src без mc.yandex.ru');
  assert.ok(csp.includes('connect-src https://mc.yandex.ru wss://mc.yandex.ru;'), 'connect-src без mc.yandex.ru');
  assert.ok(csp.includes("style-src 'self' file:;"), 'style-src изменён сверх задачи');
  assert.ok(csp.includes("base-uri 'none'; form-action 'none'"), 'потеряны base-uri/form-action');
  assert.equal(/unsafe-inline|unsafe-eval|\*/.test(csp), false, 'CSP ослаблена сверх точечного домена');
});

test('QA 2.3: счётчик подключён отдельным файлом, пиксель в noscript, без inline', () => {
  const ui = HTML.indexOf('js/ui.js');
  const metrika = HTML.indexOf('js/metrika.js" defer');
  assert.ok(ui > -1 && metrika > ui, 'metrika.js должен идти после ui.js');
  assert.ok(
    HTML.includes('<noscript>\n        <div class="sr-only"><img src="https://mc.yandex.ru/watch/115331271" alt=""></div>\n    </noscript>'),
    'нет noscript-пикселя Метрики в sr-only'
  );
  assert.equal(/mc\.yandex\.ru/.test(UI), false, 'в ui.js не должно быть URL Метрики');
  assert.equal(/ym\(/.test(HTML), false, 'в разметке не должно быть вызовов ym');
  assert.ok(METRIKA.includes("'https://mc.yandex.ru/metrika/tag.js?id=' + COUNTER_ID"), 'metrika.js грузит tag.js не с mc.yandex.ru');
  assert.ok(/var COUNTER_ID = 115331271;/.test(METRIKA), 'неверный ID счётчика');
});

test('QA 2.3: внешние ресурсы разметки — только пиксель Метрики', () => {
  const urls = (HTML.match(/(?:src|href)="https?:\/\/[^"]+"/g) || []);
  assert.deepEqual(urls, ['src="https://mc.yandex.ru/watch/115331271"'], 'появились другие внешние ресурсы');
  assert.ok(/property="og:url" content="https:\/\/pvlkdan\.github\.io\/ai-career-kviz\/"/.test(HTML), 'og:url изменён');
});

test('QA 2.3: metrika.js работает только по http(s) и без сети при file://', () => {
  assert.ok(/protocol !== 'http:' && protocol !== 'https:'/.test(METRIKA), 'нет ограничения протокола');
  assert.ok(/location\.protocol/.test(METRIKA), 'не читается протокол');
  assert.equal(/fetch\(|XMLHttpRequest|sendBeacon|WebSocket|document\.cookie/.test(METRIKA), false, 'лишние сетевые API в metrika.js');
  const fileGuard = sliceBetween(METRIKA, "var protocol = global.location.protocol;", "var COUNTER_ID");
  assert.ok(/return;/.test(fileGuard), 'при file:// нет раннего выхода');
  assert.ok(/typeof document === 'undefined'/.test(METRIKA), 'нет защиты для Node');
  assert.equal(/ssr\s*:/.test(METRIKA), false, 'ssr не нужен на статике');
});

test('QA 2.3: цели game_start и game_finish отправляются безопасно', () => {
  assert.ok(/function trackGoal\(goal\)/.test(UI), 'нет функции trackGoal');
  const helper = sliceBetween(UI, 'function trackGoal(goal)', 'function roundsWord');
  assert.ok(helper.includes("typeof global.ym === 'function'"), 'вызов ym без проверки наличия');
  assert.ok(helper.includes("global.ym(115331271, 'reachGoal', goal)"), 'неверный вызов reachGoal');
  const startFn = sliceBetween(UI, 'function startGame()', 'function restart()');
  assert.ok(startFn.includes("trackGoal('game_start')"), 'нет цели старта в startGame');
  const resultsFn = sliceBetween(UI, 'function showResults(after)', '/* Сценарии */');
  assert.ok(resultsFn.includes("trackGoal('game_finish')"), 'нет цели финала в showResults');
});

test('QA 2.3: metrika.js проверяется и попадает в публичную сборку', () => {
  assert.ok(/js\/metrika\.js/.test(CHECK_SH), 'check.sh не проверяет js/metrika.js');
});
