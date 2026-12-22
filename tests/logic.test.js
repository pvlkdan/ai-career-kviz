'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const logic = require('../js/logic.js');

const CLUSTER_ROUNDS = ['ai-arrived', 'budget-cut', 'new-demands'];

const FLAG_SETTERS = [
  { roundId: 'ai-arrived', optionIndex: 1, flag: 'ai_tools' },
  { roundId: 'team-sabotage', optionIndex: 3, flag: 'team_ally' },
  { roundId: 'new-leadership', optionIndex: 1, flag: 'leader_aligned' },
  { roundId: 'stay-or-leave', optionIndex: 3, flag: 'market_leap' }
];

const BARRIER_OPTIONS = [
  { roundId: 'new-demands', optionIndex: 0 },
  { roundId: 'new-leadership', optionIndex: 3 },
  { roundId: 'stay-or-leave', optionIndex: 3 },
  { roundId: 'horizon-2-3-years', optionIndex: 2 },
  { roundId: 'horizon-2-3-years', optionIndex: 4 }
];

const FLAG_LOCKS = [
  { roundId: 'new-demands', optionIndex: 4, flag: 'ai_tools' },
  { roundId: 'unknown-project', optionIndex: 3, flag: 'team_ally' },
  { roundId: 'horizon-2-3-years', optionIndex: 4, flag: 'market_leap' }
];

const SOFT_CONDITIONS = [
  {
    roundId: 'budget-cut',
    optionIndex: 1,
    requires: { exp: 5 },
    requirement: 'Нужно: Экспертиза 5+',
    fallback: { exp: 2, adap: 0, res: -1 }
  },
  {
    roundId: 'new-demands',
    optionIndex: 1,
    requires: { exp: 6 },
    requirement: 'Нужно: Экспертиза 6+',
    fallback: { exp: 2, adap: -1, res: 0 }
  },
  {
    roundId: 'new-demands',
    optionIndex: 2,
    requires: { adap: 6 },
    requirement: 'Нужно: Адаптивность 6+',
    fallback: { exp: -1, adap: 0, res: 1 }
  },
  {
    roundId: 'new-demands',
    optionIndex: 3,
    requires: { flag: 'ai_tools', maxRnt: 1 },
    requirement: 'Нужно: состояние «Спокойствие» и освоить AI-инструменты в раунде 1',
    fallback: { exp: 0, adap: 1, res: -1 }
  },
  {
    roundId: 'team-sabotage',
    optionIndex: 2,
    requires: { res: 6 },
    requirement: 'Нужно: Ресурс развития 6+',
    fallback: { exp: 1, adap: -1, res: 0 }
  },
  {
    roundId: 'unknown-project',
    optionIndex: 2,
    requires: { adap: 6 },
    requirement: 'Нужно: Адаптивность 6+',
    fallback: { exp: 1, adap: 0, res: -1 }
  },
  {
    roundId: 'new-leadership',
    optionIndex: 2,
    requires: { exp: 7 },
    requirement: 'Нужно: Экспертиза 7+',
    fallback: { exp: 2, adap: 0, res: -1 }
  },
  {
    roundId: 'infonoise-fatigue',
    optionIndex: 2,
    requires: { res: 7 },
    requirement: 'Нужно: Ресурс развития 7+',
    fallback: { exp: -1, adap: 0, res: 2 }
  },
  {
    roundId: 'infonoise-fatigue',
    optionIndex: 3,
    requires: { flag: 'ai_tools', maxRnt: 3, adap: 7 },
    requirement: 'Нужно: Адаптивность 7+ и отсутствие «Перегруза» и освоить AI-инструменты в раунде 1',
    fallback: { exp: 0, adap: 1, res: -1 }
  },
  {
    roundId: 'stay-or-leave',
    optionIndex: 1,
    requires: { exp: 8 },
    requirement: 'Нужно: Экспертиза 8+',
    fallback: { exp: 0, adap: -1, res: 2 }
  },
  {
    roundId: 'stay-or-leave',
    optionIndex: 2,
    requires: { flag: 'leader_aligned' },
    requirement: 'Нужно: переупаковать опыт в раунде 6',
    fallback: { exp: 0, adap: 1, res: 0 }
  },
  {
    roundId: 'project-failure',
    optionIndex: 3,
    requires: { adap: 7 },
    requirement: 'Нужно: Адаптивность 7+',
    fallback: { exp: 1, adap: 0, res: 0 }
  },
  {
    roundId: 'horizon-2-3-years',
    optionIndex: 2,
    requires: { res: 8 },
    requirement: 'Нужно: Ресурс развития 8+',
    fallback: { exp: -1, adap: 0, res: 2 }
  },
  {
    roundId: 'horizon-2-3-years',
    optionIndex: 3,
    requires: { exp: 9 },
    requirement: 'Нужно: Экспертиза 9+',
    fallback: { exp: 2, adap: 0, res: -1 }
  }
];

function makeState(extraFields) {
  return {
    roleId: 'copywriter',
    exp: 5,
    adap: 5,
    res: 5,
    rnt: 0,
    flags: [],
    barrierHit: false,
    round: 0,
    finished: false,
    ...extraFields
  };
}

function roundOf(roundId) {
  const round = logic.ROUNDS.find((item) => item.id === roundId);
  assert.ok(round, `раунд ${roundId} не найден`);
  return round;
}

function roundIndexOf(roundId) {
  const index = logic.ROUNDS.findIndex((item) => item.id === roundId);
  assert.ok(index >= 0, `раунд ${roundId} не найден`);
  return index;
}

function optionOf(roundId, optionIndex) {
  const option = roundOf(roundId).options[optionIndex];
  assert.ok(option, `вариант ${roundId}[${optionIndex}] не найден`);
  return option;
}

function directMaxima(roleId) {
  const maxima = { exp: logic.MIN_STAT, adap: logic.MIN_STAT, res: logic.MIN_STAT };
  logic.visitReachableStates(roleId, (state) => {
    if (!state.finished) {
      return;
    }
    logic.KEYS.forEach((key) => {
      if (state[key] > maxima[key]) {
        maxima[key] = state[key];
      }
    });
  });
  return maxima;
}

/* ---------- Роли, данные и кластеры ---------- */

test('в наборе 10 ролей с уникальными идентификаторами', () => {
  assert.equal(logic.ROLES.length, 10);
  const ids = new Set(logic.ROLES.map((role) => role.id));
  assert.equal(ids.size, 10, 'идентификаторы ролей должны быть уникальны');
});

test('у каждой роли уникальный стартовый профиль', () => {
  const profiles = logic.ROLES.map((role) => `${role.start.exp}/${role.start.adap}/${role.start.res}`);
  assert.equal(new Set(profiles).size, logic.ROLES.length, 'профили не должны повторяться');
});

test('данные заморожены и не портятся игрой', () => {
  assert.ok(Object.isFrozen(logic.ROLES), 'ROLES должен быть заморожен');
  assert.ok(Object.isFrozen(logic.ROUNDS), 'ROUNDS должен быть заморожен');
  assert.ok(Object.isFrozen(logic.ROLES[0].start), 'стартовые статы должны быть заморожены');
  assert.ok(Object.isFrozen(logic.ROUNDS[0].options[0].effect), 'эффекты вариантов должны быть заморожены');

  const before = JSON.stringify(logic.ROLES);
  const state = logic.createGame(logic.ROLES[0].id);
  logic.applyChoice(state, 0);
  assert.equal(JSON.stringify(logic.ROLES), before, 'данные ролей не должны меняться');
});

test('getRole находит роль и возвращает null для неизвестной', () => {
  const role = logic.getRole('analyst');
  assert.ok(role);
  assert.equal(role.name, 'Аналитик');
  assert.equal(logic.getRole('no-such-role'), null);
  assert.equal(logic.getRole(undefined), null);
});

test('getRoundDesc возвращает кластерный текст для каждой роли в раундах 1–3', () => {
  const clusterIds = Object.keys(logic.CLUSTERS).sort();
  assert.deepEqual(clusterIds, ['content', 'data', 'product']);

  logic.ROLES.forEach((role) => {
    const clusterId = logic.ROLE_CLUSTERS[role.id];
    assert.ok(clusterId, `роль ${role.id} не привязана к кластеру`);
    CLUSTER_ROUNDS.forEach((roundId) => {
      const text = logic.getRoundDesc(roundId, role.id);
      assert.equal(typeof text, 'string', `${role.id}/${roundId}: не строка`);
      assert.ok(text.trim().length > 0, `${role.id}/${roundId}: пустой текст`);
      assert.equal(
        text,
        logic.CLUSTERS[clusterId].rounds[roundId],
        `${role.id}/${roundId}: текст не из кластера ${clusterId}`
      );
    });
  });
});

test('getRoundDesc для раундов 4–10 возвращает общий round.desc', () => {
  const laterRounds = logic.ROUNDS.slice(CLUSTER_ROUNDS.length);
  assert.equal(laterRounds.length, 7, 'в 2.0 после первых трёх раундов должно быть 7 раундов');

  laterRounds.forEach((round) => {
    logic.ROLES.forEach((role) => {
      assert.equal(
        logic.getRoundDesc(round.id, role.id),
        round.desc,
        `${role.id}/${round.id}: должен быть общий desc`
      );
    });
  });

  Object.keys(logic.CLUSTERS).forEach((clusterId) => {
    assert.deepEqual(
      Object.keys(logic.CLUSTERS[clusterId].rounds).sort(),
      CLUSTER_ROUNDS.slice().sort(),
      `кластер ${clusterId} должен содержать тексты только для раундов 1–3`
    );
  });
});

test('getRoundDesc: три кластера дают разные тексты в раундах 1–3', () => {
  CLUSTER_ROUNDS.forEach((roundId) => {
    const texts = Object.keys(logic.CLUSTERS).map((id) => logic.CLUSTERS[id].rounds[roundId]);
    assert.equal(new Set(texts).size, 3, `раунд ${roundId}: тексты кластеров совпадают`);
  });
  assert.equal(
    logic.getRoundDesc('ai-arrived', 'copywriter'),
    logic.getRoundDesc('ai-arrived', 'designer')
  );
  assert.notEqual(
    logic.getRoundDesc('ai-arrived', 'copywriter'),
    logic.getRoundDesc('ai-arrived', 'analyst')
  );
});

test('getRoundDesc бросает TypeError на неизвестном раунде или роли', () => {
  assert.throws(() => logic.getRoundDesc('no-such-round', 'analyst'), TypeError);
  assert.throws(() => logic.getRoundDesc('ai-arrived', 'no-such-role'), TypeError);
  assert.throws(() => logic.getRoundDesc('', 'analyst'), TypeError);
  assert.throws(() => logic.getRoundDesc('ai-arrived', ''), TypeError);
  assert.throws(() => logic.getRoundDesc(null, 'analyst'), TypeError);
});

test('getRoundDesc возвращает общий round.desc, если кластерного текста нет или он пустой', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const data = require('../js/data.js');
  const logicSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'logic.js'), 'utf8');
  const customData = {
    ...data,
    ROLE_CLUSTERS: { ...data.ROLE_CLUSTERS },
    CLUSTERS: {
      ...data.CLUSTERS,
      content: {
        ...data.CLUSTERS.content,
        rounds: { ...data.CLUSTERS.content.rounds }
      }
    }
  };
  delete customData.ROLE_CLUSTERS.copywriter;
  customData.CLUSTERS.content.rounds['ai-arrived'] = '   ';

  const context = { GameData: customData };
  vm.runInNewContext(logicSource, context, { filename: 'logic.js' });
  const customLogic = context.GameLogic;
  assert.ok(customLogic, 'logic.js не загрузился в vm-контекст');

  const generic = data.ROUNDS.find((round) => round.id === 'ai-arrived').desc;
  assert.equal(
    customLogic.getRoundDesc('ai-arrived', 'copywriter'),
    generic,
    'роль без кластера должна получить общий desc'
  );
  assert.equal(
    customLogic.getRoundDesc('ai-arrived', 'designer'),
    generic,
    'пустой кластерный текст должен заменить общий desc'
  );
  assert.equal(
    customLogic.getRoundDesc('budget-cut', 'designer'),
    data.CLUSTERS.content.rounds['budget-cut'],
    'остальные раунды кластера должны работать'
  );
  assert.equal(
    customLogic.getRoundDesc('team-sabotage', 'designer'),
    data.ROUNDS.find((round) => round.id === 'team-sabotage').desc,
    'раунд 4 без кластерного текста должен вернуть общий desc'
  );
});

test('данные кластеров заморожены', () => {
  assert.ok(Object.isFrozen(logic.ROLE_CLUSTERS), 'ROLE_CLUSTERS должен быть заморожен');
  assert.ok(Object.isFrozen(logic.CLUSTERS), 'CLUSTERS должен быть заморожен');
  Object.keys(logic.CLUSTERS).forEach((clusterId) => {
    const cluster = logic.CLUSTERS[clusterId];
    assert.ok(Object.isFrozen(cluster), `${clusterId}: кластер должен быть заморожен`);
    assert.ok(Object.isFrozen(cluster.rounds), `${clusterId}: тексты кластера должны быть заморожены`);
  });
});

/* ---------- Схема данных 2.0 ---------- */

test('в версии 2.0 десять раундов с ожидаемыми id и числом вариантов 4/4/5/4/4/4/4/4/4/5', () => {
  const expected = [
    ['ai-arrived', 4],
    ['budget-cut', 4],
    ['new-demands', 5],
    ['team-sabotage', 4],
    ['unknown-project', 4],
    ['new-leadership', 4],
    ['infonoise-fatigue', 4],
    ['stay-or-leave', 4],
    ['project-failure', 4],
    ['horizon-2-3-years', 5]
  ];

  assert.equal(logic.ROUNDS.length, expected.length);
  expected.forEach(([id, count], index) => {
    const round = logic.ROUNDS[index];
    assert.equal(round.id, id, `раунд ${index}: неверный id`);
    assert.ok(round.title.trim().length > 0, `${id}: пустой заголовок`);
    assert.ok(round.desc.trim().length > 0, `${id}: пустой desc`);
    assert.equal(round.options.length, count, `${id}: неверное число вариантов`);
  });
  const totalOptions = logic.ROUNDS.reduce((sum, round) => sum + round.options.length, 0);
  assert.equal(totalOptions, 42);
});

test('варианты 2.0 валидны: тексты, цитаты, эффекты, реакции, флаги и условия', () => {
  const validReactionIds = Object.keys(logic.REACTIONS);
  const validRequiresKeys = ['exp', 'adap', 'res', 'maxRnt', 'flag'];
  let optionCount = 0;

  logic.ROUNDS.forEach((round) => {
    round.options.forEach((option) => {
      optionCount += 1;
      const label = `${round.id}: ${option.text}`;
      assert.equal(typeof option.text, 'string', `${label}: text не строка`);
      assert.ok(option.text.trim().length > 0, `${label}: пустой text`);
      assert.equal(typeof option.quote, 'string', `${label}: quote не строка`);
      assert.ok(option.quote.trim().length > 0, `${label}: пустая цитата`);
      assert.ok(validReactionIds.includes(option.reaction), `${label}: неизвестная реакция ${option.reaction}`);

      const effects = [option.effect];
      if (option.fallback !== undefined) {
        assert.equal(typeof option.fallback, 'object', `${label}: fallback должен быть объектом`);
        assert.ok(option.fallback.effect, `${label}: fallback.effect обязателен`);
        effects.push(option.fallback.effect);
      }
      effects.forEach((effect) => {
        assert.deepEqual(Object.keys(effect).sort(), ['adap', 'exp', 'res'], `${label}: ключи effect`);
        logic.KEYS.forEach((key) => {
          assert.equal(Number.isInteger(effect[key]), true, `${label}: ${key} должна быть целой`);
          assert.ok(effect[key] >= -3 && effect[key] <= 3, `${label}: ${key} вне −3…3`);
        });
        assert.ok(
          logic.KEYS.some((key) => effect[key] > 0),
          `${label}: хотя бы одна дельта должна быть положительной`
        );
      });

      if (option.setsFlag !== undefined) {
        assert.ok(
          Object.prototype.hasOwnProperty.call(logic.FLAGS, option.setsFlag),
          `${label}: setsFlag ${option.setsFlag} не из FLAGS`
        );
      }
      if (option.requiresFlag !== undefined) {
        assert.ok(
          Object.prototype.hasOwnProperty.call(logic.FLAGS, option.requiresFlag),
          `${label}: requiresFlag ${option.requiresFlag} не из FLAGS`
        );
      }
      if (option.barrier !== undefined) {
        assert.equal(option.barrier, true, `${label}: barrier должен быть true`);
      }
      if (option.requires !== undefined) {
        assert.equal(typeof option.requires, 'object', `${label}: requires должен быть объектом`);
        Object.keys(option.requires).forEach((key) => {
          assert.ok(validRequiresKeys.includes(key), `${label}: неизвестный ключ requires ${key}`);
        });
        logic.KEYS.forEach((key) => {
          if (Object.prototype.hasOwnProperty.call(option.requires, key)) {
            assert.equal(Number.isInteger(option.requires[key]), true, `${label}: requires.${key} целое`);
            assert.ok(
              option.requires[key] >= logic.MIN_STAT && option.requires[key] <= logic.MAX_STAT,
              `${label}: requires.${key} вне шкалы`
            );
          }
        });
        if (option.requires.maxRnt !== undefined) {
          assert.equal(Number.isInteger(option.requires.maxRnt), true, `${label}: maxRnt целое`);
          assert.ok(
            option.requires.maxRnt >= 0 && option.requires.maxRnt <= logic.MAX_RNT,
            `${label}: maxRnt вне 0…MAX_RNT`
          );
        }
        if (option.requires.flag !== undefined) {
          assert.ok(
            Object.prototype.hasOwnProperty.call(logic.FLAGS, option.requires.flag),
            `${label}: requires.flag ${option.requires.flag} не из FLAGS`
          );
        }
        assert.ok(
          option.fallback && option.fallback.effect,
          `${label}: при requires обязателен fallback.effect`
        );
        if (option.fallback.rntDelta !== undefined) {
          assert.equal(Number.isInteger(option.fallback.rntDelta), true, `${label}: rntDelta целое`);
        }
      } else if (option.fallback !== undefined && option.fallback.rntDelta !== undefined) {
        assert.equal(Number.isInteger(option.fallback.rntDelta), true, `${label}: rntDelta целое`);
      }
    });
  });

  assert.equal(optionCount, 42);
});

test('в версии 2.0 ровно 4 флага и каждый ставится указанным вариантом', () => {
  assert.deepEqual(Object.keys(logic.FLAGS).sort(), [
    'ai_tools',
    'leader_aligned',
    'market_leap',
    'team_ally'
  ]);

  const setFlags = new Set();
  logic.ROUNDS.forEach((round) => {
    round.options.forEach((option) => {
      if (option.setsFlag !== undefined) {
        setFlags.add(option.setsFlag);
      }
    });
  });
  assert.deepEqual([...setFlags].sort(), Object.keys(logic.FLAGS).sort());

  FLAG_SETTERS.forEach(({ roundId, optionIndex, flag }) => {
    const option = optionOf(roundId, optionIndex);
    assert.equal(option.setsFlag, flag, `${roundId}[${optionIndex}] должен ставить ${flag}`);
  });
  assert.equal(FLAG_SETTERS.length, 4);
});

test('барьеры, замки по флагам и мягкие условия 2.1.0 заданы в нужных вариантах', () => {
  const barrierCount = logic.ROUNDS.reduce(
    (sum, round) => sum + round.options.filter((option) => option.barrier === true).length,
    0
  );
  assert.equal(barrierCount, 5, 'должно быть 5 барьерных вариантов');
  BARRIER_OPTIONS.forEach(({ roundId, optionIndex }) => {
    assert.equal(optionOf(roundId, optionIndex).barrier, true, `${roundId}[${optionIndex}] должен быть барьером`);
  });

  const lockCount = logic.ROUNDS.reduce(
    (sum, round) => sum + round.options.filter((option) => option.requiresFlag !== undefined).length,
    0
  );
  assert.equal(lockCount, 3, 'должно быть 3 замка по флагу');
  FLAG_LOCKS.forEach(({ roundId, optionIndex, flag }) => {
    assert.equal(
      optionOf(roundId, optionIndex).requiresFlag,
      flag,
      `${roundId}[${optionIndex}] должен требовать ${flag}`
    );
  });

  const softCount = logic.ROUNDS.reduce(
    (sum, round) => sum + round.options.filter((option) => option.requires !== undefined).length,
    0
  );
  assert.equal(softCount, 14, 'должно быть 14 мягких условий');
  assert.equal(SOFT_CONDITIONS.length, 14);

  SOFT_CONDITIONS.forEach(({ roundId, optionIndex, requires, fallback }) => {
    const option = optionOf(roundId, optionIndex);
    assert.deepEqual(option.requires, requires, `${roundId}[${optionIndex}]: requires`);
    assert.ok(option.fallback, `${roundId}[${optionIndex}]: fallback обязателен`);
    assert.deepEqual(option.fallback.effect, fallback, `${roundId}[${optionIndex}]: fallback.effect`);
    assert.equal(option.fallback.rntDelta, 1, `${roundId}[${optionIndex}]: rntDelta`);
  });

  assert.equal(optionOf('horizon-2-3-years', 4).requiresFlag, 'market_leap');
  assert.equal(optionOf('horizon-2-3-years', 4).barrier, true);
});

/* ---------- Создание игры, выбор, шкала ---------- */

test('createGame выдает стартовые статы роли, rnt 0 и пустые flags', () => {
  logic.ROLES.forEach((role) => {
    const state = logic.createGame(role.id);
    assert.deepEqual(state, {
      roleId: role.id,
      exp: role.start.exp,
      adap: role.start.adap,
      res: role.start.res,
      rnt: 0,
      flags: [],
      barrierHit: false,
      round: 0,
      finished: false
    });
  });
  const first = logic.createGame('copywriter');
  const second = logic.createGame('copywriter');
  assert.notEqual(first.flags, second.flags, 'массив flags не должен быть общим');
});

test('createGame бросает TypeError на неизвестной роли', () => {
  assert.throws(() => logic.createGame('unknown'), TypeError);
  assert.throws(() => logic.createGame(), TypeError);
});

test('applyChoice не мутирует входное состояние', () => {
  const state = logic.createGame('copywriter');
  const snapshot = JSON.parse(JSON.stringify(state));
  const next = logic.applyChoice(state, 1);

  assert.deepEqual(state, snapshot, 'исходное состояние изменилось');
  assert.notEqual(next, state);
  assert.equal(next.round, 1);
});

test('applyChoice применяет дельты выбранного варианта', () => {
  const state = logic.createGame('designer');
  const effect = logic.ROUNDS[0].options[2].effect;
  const next = logic.applyChoice(state, 2);

  assert.equal(next.exp, logic.clamp(state.exp + effect.exp));
  assert.equal(next.adap, logic.clamp(state.adap + effect.adap));
  assert.equal(next.res, logic.clamp(state.res + effect.res));
});

test('applyChoice соблюдает верхнюю границу MAX_STAT', () => {
  const state = makeState({
    exp: logic.MAX_STAT - 1,
    adap: logic.MAX_STAT - 1,
    res: logic.MIN_STAT,
    round: 0
  });
  const next = logic.applyChoice(state, 2);
  assert.equal(next.exp, logic.MAX_STAT, 'экспертиза должна упереться в MAX_STAT');
  assert.ok(next.adap <= logic.MAX_STAT);
  assert.equal(next.res, logic.MIN_STAT, 'ресурс не должен уйти ниже MIN_STAT');
});

test('applyChoice соблюдает нижнюю границу 0', () => {
  const state = { roleId: 'copywriter', exp: 0, adap: 0, res: 0, round: 0, finished: false };
  const next = logic.applyChoice(state, 0);
  assert.equal(next.adap, 0, 'адаптивность не должна уйти ниже нуля');
  assert.ok(next.exp >= 0 && next.res >= 0);
});

test('applyChoice бросает RangeError на неверном индексе варианта', () => {
  const state = logic.createGame('copywriter');
  [-1, 4, 10, 1.5, '1', null, undefined].forEach((index) => {
    assert.throws(() => logic.applyChoice(state, index), RangeError, `индекс ${String(index)}`);
  });
});

test('applyChoice бросает TypeError на завершенной игре', () => {
  const state = { ...logic.createGame('copywriter'), round: logic.ROUNDS.length, finished: true };
  assert.throws(() => logic.applyChoice(state, 0), TypeError);
});

test('applyChoice бросает TypeError без состояния', () => {
  assert.throws(() => logic.applyChoice(null, 0), TypeError);
  assert.throws(() => logic.applyChoice(undefined, 0), TypeError);
});

test('после десятого выбора игра помечается завершенной', () => {
  let state = logic.createGame('strategist');
  for (let i = 0; i < logic.ROUNDS.length; i += 1) {
    assert.equal(state.finished, false, `раунд ${i}: игра ещё не завершена`);
    assert.equal(state.round, i);
    const options = logic.getAvailableOptions(state);
    const open = options.find((item) => !item.locked);
    assert.ok(open, `раунд ${i}: должен быть доступный вариант`);
    state = logic.applyChoice(state, open.index);
  }
  assert.equal(state.round, logic.ROUNDS.length);
  assert.equal(state.finished, true);
  assert.throws(() => logic.applyChoice(state, 0), TypeError);
  assert.throws(() => logic.getAvailableOptions(state), TypeError);
});

test('clamp приводит значения к целым 0…MAX_STAT, нечисла дают 0', () => {
  assert.equal(logic.MIN_STAT, 0);
  assert.equal(logic.MAX_STAT, 15);
  const cases = [
    [5, 5],
    [0, 0],
    [logic.MAX_STAT, logic.MAX_STAT],
    [-5, 0],
    [logic.MAX_STAT + 1, logic.MAX_STAT],
    [logic.MAX_STAT - 0.4, logic.MAX_STAT],
    [0.4, 0],
    ['7', 0],
    ['abc', 0],
    [true, 0],
    [[7], 0],
    [NaN, 0],
    [Infinity, 0],
    [null, 0],
    [undefined, 0]
  ];
  cases.forEach(([input, expected]) => {
    assert.equal(logic.clamp(input), expected, `clamp(${String(input)})`);
  });
});

test('clamp с явным максимумом (MAX_RNT) и нечисловым max', () => {
  assert.equal(logic.MAX_RNT, 10);
  assert.equal(logic.clamp(11, logic.MAX_RNT), logic.MAX_RNT);
  assert.equal(logic.clamp(-3, logic.MAX_RNT), logic.MIN_STAT);
  assert.equal(logic.clamp(9.6, logic.MAX_RNT), logic.MAX_RNT);
  assert.equal(logic.clamp(logic.MAX_STAT + 1, logic.MAX_RNT), logic.MAX_RNT);
  assert.equal(logic.clamp(11, NaN), 11, 'нечисловой max → MAX_STAT');
  assert.equal(logic.clamp(20, NaN), logic.MAX_STAT);
});

test('diffStates считает фактические дельты между состояниями', () => {
  const before = { roleId: 'designer', exp: 5, adap: 4, res: 2, round: 0, finished: false };
  const after = { roleId: 'designer', exp: 8, adap: 3, res: 2, round: 1, finished: false };

  assert.deepEqual(logic.diffStates(before, after), { exp: 3, adap: -1, res: 0 });
});

test('diffStates учитывает кламп на границах 0 и MAX_STAT', () => {
  const high = makeState({
    exp: logic.MAX_STAT - 1,
    adap: logic.MAX_STAT,
    res: logic.MAX_STAT
  });
  const afterHigh = makeState({
    exp: logic.MAX_STAT,
    adap: logic.MAX_STAT,
    res: logic.MAX_STAT,
    round: 1
  });
  assert.deepEqual(logic.diffStates(high, afterHigh), { exp: 1, adap: 0, res: 0 });

  const low = { roleId: 'copywriter', exp: 1, adap: 0, res: 0, round: 0, finished: false };
  const afterLow = { roleId: 'copywriter', exp: 0, adap: 0, res: 0, round: 1, finished: false };
  assert.deepEqual(logic.diffStates(low, afterLow), { exp: -1, adap: 0, res: 0 });
});

test('diffStates не мутирует состояния и возвращает новый объект', () => {
  const before = logic.createGame('analyst');
  const after = logic.applyChoice(before, 1);
  const snapshot = JSON.parse(JSON.stringify(before));
  const diff = logic.diffStates(before, after);

  assert.deepEqual(before, snapshot);
  assert.notEqual(diff, before);
  assert.deepEqual(Object.keys(diff).sort(), ['adap', 'exp', 'res']);
});

test('diffStates бросает TypeError без состояния', () => {
  const state = logic.createGame('smm');
  assert.throws(() => logic.diffStates(null, state), TypeError);
  assert.throws(() => logic.diffStates(state, null), TypeError);
  assert.throws(() => logic.diffStates(undefined, undefined), TypeError);
});

test('вердикты 2.0: 0–5 low, 6–10 mid, 11–15 high (границы из VERDICTS)', () => {
  const [low, mid, high] = logic.VERDICTS;
  assert.equal(low.upTo, 5);
  assert.equal(mid.upTo, 10);
  assert.equal(high.upTo, logic.MAX_STAT);

  assert.equal(logic.verdictBand(0), 'low');
  assert.equal(logic.verdictBand(low.upTo), 'low');
  assert.equal(logic.verdictBand(low.upTo + 1), 'mid');
  assert.equal(logic.verdictBand(mid.upTo), 'mid');
  assert.equal(logic.verdictBand(mid.upTo + 1), 'high');
  assert.equal(logic.verdictBand(logic.MAX_STAT), 'high');
  assert.equal(logic.verdictBand(50), 'high');
  assert.equal(logic.verdictBand(-50), 'low');
});

test('verdictOf различает три полосы оценок на шкале 0–15', () => {
  const [low, mid, high] = logic.VERDICTS;
  assert.equal(logic.verdictOf(0), low.text);
  assert.equal(logic.verdictOf(low.upTo), low.text);
  assert.equal(logic.verdictOf(low.upTo + 1), mid.text);
  assert.equal(logic.verdictOf(mid.upTo), mid.text);
  assert.equal(logic.verdictOf(mid.upTo + 1), high.text);
  assert.equal(logic.verdictOf(logic.MAX_STAT), high.text);
});

test('verdictOf не падает на значениях вне диапазона', () => {
  const highText = logic.VERDICTS[logic.VERDICTS.length - 1].text;
  const lowText = logic.VERDICTS[0].text;
  assert.equal(logic.verdictOf(50), highText);
  assert.equal(logic.verdictOf(-50), lowText);
});

test('getResults отдает полосу для шкалы 0–15', () => {
  const start = logic.createGame('marketer');
  const highValue = logic.VERDICTS[1].upTo + 1;
  const lowValue = 1;
  const midValue = logic.VERDICTS[0].upTo + 1;
  const results = logic.getResults({
    ...start,
    exp: highValue,
    adap: lowValue,
    res: midValue
  });

  assert.deepEqual(results.map((item) => item.band), ['high', 'low', 'mid']);
  assert.deepEqual(results.map((item) => item.value), [highValue, lowValue, midValue]);
});

test('getResults считает дельту от старта роли', () => {
  const start = logic.createGame('marketer');
  const state = { ...start, exp: 9, adap: 1, res: 3 };
  const results = logic.getResults(state);

  assert.equal(results.length, 3);
  assert.deepEqual(results.map((item) => item.key), ['exp', 'adap', 'res']);
  assert.deepEqual(results.map((item) => item.label), ['Экспертиза', 'Адаптивность', 'Ресурс развития']);
  assert.deepEqual(results.map((item) => item.value), [9, 1, 3]);
  assert.deepEqual(results.map((item) => item.delta), [3, -1, 0]);
  assert.equal(results[0].verdict, 'Крепкий середняк, но через год пересмотрите ситуацию');
  assert.equal(results[1].verdict, 'Потенциал для прокачки скилла');
});

test('getResults бросает TypeError без состояния или с чужой ролью', () => {
  assert.throws(() => logic.getResults(null), TypeError);
  assert.throws(
    () => logic.getResults({ roleId: 'nobody', exp: 9, adap: 9, res: 9 }),
    TypeError,
    'неизвестная роль не должна давать дельты от нуля'
  );
});

test('maxReachable считает максимум по всем раундам (шкала MAX_STAT)', () => {
  assert.equal(logic.maxReachable('copywriter', 'exp'), logic.MAX_STAT);
  assert.equal(logic.maxReachable('strategist', 'res'), logic.MAX_STAT);
  assert.equal(logic.maxReachable('marketer', 'adap'), logic.MAX_STAT);
});

test('maxReachable отвергает неизвестные аргументы', () => {
  assert.throws(() => logic.maxReachable('nobody', 'exp'), TypeError);
  assert.throws(() => logic.maxReachable('copywriter', 'luck'), TypeError);
});

/* ---------- Выводы, ссылки, мемы ---------- */

test('данные выводов покрывают все роли и все три слабых навыка', () => {
  logic.ROLES.forEach((role) => {
    const roleConclusions = logic.CONCLUSIONS[role.id];
    assert.ok(roleConclusions, `${role.id}: нет выводов`);
    logic.KEYS.forEach((key) => {
      const text = roleConclusions[key];
      assert.equal(typeof text, 'string', `${role.id}/${key}: не строка`);
      assert.ok(text.trim().length > 20, `${role.id}/${key}: слишком короткий текст`);
      assert.ok(text.includes(role.name), `${role.id}/${key}: нет названия роли`);
      assert.equal(/undefined|NaN/.test(text), false, `${role.id}/${key}: мусор в тексте`);
    });
  });
});

test('ссылки на бесплатные материалы — каталог Нетологии по навыкам', () => {
  const keys = ['exp', 'adap', 'res', 'general'];
  assert.deepEqual(Object.keys(logic.SUPPORT_LINKS).sort(), keys.slice().sort());
  const ids = new Set();
  keys.forEach((key) => {
    const link = logic.SUPPORT_LINKS[key];
    assert.equal(link.url, 'https://netology.ru/navigation?price=free', `${key}: не каталог`);
    assert.ok(link.url.startsWith('https://'), `${key}: ссылка должна быть https`);
    assert.ok(link.id.trim().length > 0, `${key}: пустой id`);
    assert.ok(link.title.trim().length > 0, `${key}: пустой title`);
    assert.ok(link.note.trim().length > 0, `${key}: пустой note`);
    ids.add(link.id);
  });
  assert.equal(ids.size, keys.length, 'id ссылок должны быть уникальны');
});

test('мемы уникальны и непустые', () => {
  assert.ok(logic.MEMES.length >= 8);
  assert.equal(new Set(logic.MEMES).size, logic.MEMES.length, 'мемы повторяются');
  logic.MEMES.forEach((meme) => {
    assert.ok(meme.trim().length > 10, 'слишком короткий мем');
  });
});

test('getConclusion выдаёт текст для каждой роли и каждого слабого навыка', () => {
  logic.ROLES.forEach((role) => {
    logic.KEYS.forEach((key) => {
      const state = {
        roleId: role.id,
        exp: 8,
        adap: 8,
        res: 8,
        rnt: 0,
        flags: [],
        barrierHit: false,
        round: logic.ROUNDS.length,
        finished: true
      };
      state[key] = 2;

      const outcome = logic.getConclusion(state);
      assert.equal(outcome.roleId, role.id);
      assert.equal(outcome.balanced, false, `${role.id}/${key}: ложный баланс`);
      assert.equal(outcome.weak.key, key, `${role.id}/${key}: неверная зона роста`);
      assert.equal(outcome.text, logic.CONCLUSIONS[role.id][key]);
      assert.equal(outcome.support, true, `${role.id}/${key}: нет поддержки при слабом навыке`);
      assert.equal(outcome.links.length, 1);
      assert.equal(outcome.links[0].id, 'netology-free-' + key);
      assert.equal(outcome.links[0].url, 'https://netology.ru/navigation?price=free');
      assert.ok(outcome.strong.value >= 8);
    });
  });
});

test('getConclusion не показывает материалы при среднем навыке (6 и выше)', () => {
  const outcome = logic.getConclusion({
    roleId: 'marketer',
    exp: 6,
    adap: 8,
    res: 8,
    rnt: 0,
    flags: [],
    barrierHit: false,
    round: logic.ROUNDS.length,
    finished: true
  });

  assert.equal(outcome.weak.key, 'exp');
  assert.equal(outcome.support, false);
  assert.deepEqual(outcome.links, []);
});

test('getConclusion: поддержка показывается в нижней полосе 0…5 и скрыта с 6', () => {
  const lowBoundary = logic.VERDICTS[0].upTo;
  const midStart = lowBoundary + 1;
  logic.KEYS.forEach((key) => {
    const lowState = makeState({
      roleId: 'analyst',
      exp: 10,
      adap: 10,
      res: 10,
      round: logic.ROUNDS.length,
      finished: true
    });
    lowState[key] = lowBoundary;
    const lowOutcome = logic.getConclusion(lowState);
    assert.equal(lowOutcome.weak.key, key, `${key}: слабый навык ${lowBoundary}`);
    assert.equal(lowOutcome.support, true, `${key}: на ${lowBoundary} поддержка должна быть`);
    assert.equal(lowOutcome.links.length, 1);
    assert.equal(lowOutcome.links[0].id, 'netology-free-' + key);

    const midState = makeState({
      roleId: 'analyst',
      exp: 10,
      adap: 10,
      res: 10,
      round: logic.ROUNDS.length,
      finished: true
    });
    midState[key] = midStart;
    const midOutcome = logic.getConclusion(midState);
    assert.equal(midOutcome.weak.key, key, `${key}: слабый навык ${midStart}`);
    assert.equal(midOutcome.support, false, `${key}: на ${midStart} поддержки быть не должно`);
    assert.deepEqual(midOutcome.links, []);
  });
});

test('getConclusion обрабатывает ровный профиль в базовой полосе и середине', () => {
  const lowBalanced = logic.getConclusion(makeState({
    roleId: 'designer',
    exp: 5,
    adap: 5,
    res: 5,
    round: logic.ROUNDS.length,
    finished: true
  }));

  assert.equal(lowBalanced.balanced, true);
  assert.equal(lowBalanced.weak, null);
  assert.equal(lowBalanced.support, true, 'ровный профиль 5/5/5 в нижней полосе получает общую поддержку');
  assert.equal(lowBalanced.links.length, 1);
  assert.equal(lowBalanced.links[0].id, 'netology-free');
  assert.ok(lowBalanced.text.includes('Дизайнер'));
  assert.ok(lowBalanced.text.includes('до 10–11'), 'совет для базовой полосы — подтянуть до 10–11');

  const midBalanced = logic.getConclusion(makeState({
    roleId: 'designer',
    exp: 6,
    adap: 6,
    res: 6,
    round: logic.ROUNDS.length,
    finished: true
  }));

  assert.equal(midBalanced.balanced, true);
  assert.equal(midBalanced.weak, null);
  assert.equal(midBalanced.support, false);
  assert.deepEqual(midBalanced.links, []);
  assert.ok(midBalanced.text.includes('хорошая база'));
  assert.equal(midBalanced.text.includes('до 10–11'), false);
});

test('getConclusion при одном слабом навыке отдаёт ссылку под этот навык', () => {
  const outcome = logic.getConclusion({
    roleId: 'analyst',
    exp: 2,
    adap: 8,
    res: 8,
    round: logic.ROUNDS.length,
    finished: true
  });

  assert.equal(outcome.support, true);
  assert.equal(outcome.links.length, 1);
  assert.equal(outcome.links[0].id, 'netology-free-exp');
  assert.ok(outcome.links[0].note.includes('экспертизу'));
});

test('getConclusion при равных слабых навыках объединяет ссылки по URL', () => {
  const outcome = logic.getConclusion({
    roleId: 'analyst',
    exp: 3,
    adap: 3,
    res: 8,
    round: logic.ROUNDS.length,
    finished: true
  });

  assert.equal(outcome.support, true);
  assert.equal(outcome.links.length, 1);
  assert.equal(outcome.links[0].id, 'netology-free');
  assert.equal(outcome.links[0].url, 'https://netology.ru/navigation?price=free');
});

test('getConclusion при двух слабых навыках отдаёт одну ссылку с пояснением для обоих', () => {
  const originalNote = logic.SUPPORT_LINKS.exp.note;
  const outcome = logic.getConclusion({
    roleId: 'analyst',
    exp: 2,
    adap: 2,
    res: 8,
    round: logic.ROUNDS.length,
    finished: true
  });

  assert.equal(outcome.support, true);
  assert.equal(outcome.links.length, 1);
  assert.equal(outcome.links[0].id, 'netology-free');
  assert.equal(outcome.links[0].title, logic.SUPPORT_LINKS.exp.title);
  assert.equal(outcome.links[0].url, 'https://netology.ru/navigation?price=free');
  assert.ok(outcome.links[0].note.includes('экспертизу'), 'потеряна цель первого навыка');
  assert.ok(outcome.links[0].note.includes('адаптивность'), 'потеряна цель второго навыка');
  assert.equal(
    outcome.links[0].note,
    'Каталог бесплатных курсов: выберите направление, чтобы подтянуть экспертизу и адаптивность.'
  );
  assert.equal(logic.SUPPORT_LINKS.exp.note, originalNote, 'исходные данные ссылок не должны меняться');
  assert.equal(
    logic.SUPPORT_LINKS.exp.note,
    'Каталог бесплатных курсов: выберите направление, чтобы подтянуть экспертизу.'
  );
});

test('getConclusion при равных слабых навыках перечисляет все', () => {
  const outcome = logic.getConclusion({
    roleId: 'analyst',
    exp: 3,
    adap: 3,
    res: 8,
    round: logic.ROUNDS.length,
    finished: true
  });

  assert.equal(outcome.balanced, false);
  assert.deepEqual(outcome.weakKeys, ['exp', 'adap']);
  assert.equal(outcome.weaks.length, 2);
  assert.deepEqual(outcome.weaks.map((item) => item.key), ['exp', 'adap']);
  assert.deepEqual(outcome.texts, [
    logic.CONCLUSIONS.analyst.exp,
    logic.CONCLUSIONS.analyst.adap
  ]);
  assert.equal(outcome.weak.key, 'exp');
  assert.equal(outcome.text, outcome.texts[0]);
  assert.equal(outcome.support, true);
  assert.deepEqual(outcome.strongKeys, ['res']);
  assert.equal(outcome.strongs.length, 1);
  assert.equal(outcome.strong.key, 'res');
});

test('getConclusion при равных сильных навыках перечисляет все', () => {
  const outcome = logic.getConclusion({
    roleId: 'analyst',
    exp: 8,
    adap: 8,
    res: 2,
    round: logic.ROUNDS.length,
    finished: true
  });

  assert.deepEqual(outcome.strongKeys, ['exp', 'adap']);
  assert.equal(outcome.strongs.length, 2);
  assert.deepEqual(outcome.strongs.map((item) => item.key), ['exp', 'adap']);
  assert.equal(outcome.strong.key, 'exp');
  assert.equal(outcome.weak.key, 'res');
  assert.deepEqual(outcome.weakKeys, ['res']);
  assert.equal(outcome.support, true);
  assert.deepEqual(outcome.texts, [logic.CONCLUSIONS.analyst.res]);
  assert.equal(outcome.text, outcome.texts[0]);
});

test('getConclusion на ровном профиле не даёт зоны роста', () => {
  const outcome = logic.getConclusion({
    roleId: 'designer',
    exp: 6,
    adap: 6,
    res: 6,
    round: logic.ROUNDS.length,
    finished: true
  });

  assert.equal(outcome.balanced, true);
  assert.equal(outcome.weak, null);
  assert.deepEqual(outcome.weakKeys, []);
  assert.deepEqual(outcome.weaks, []);
  assert.deepEqual(outcome.strongKeys, ['exp', 'adap', 'res']);
  assert.equal(outcome.strongKeys.length, 3);
  assert.equal(outcome.strongs.length, 3);
  assert.equal(outcome.texts.length, 1);
  assert.equal(outcome.text, outcome.texts[0]);
  assert.equal(outcome.support, false);
  assert.deepEqual(outcome.links, []);
});

test('getConclusion при единственном слабом навыке отдаёт один вывод', () => {
  const outcome = logic.getConclusion({
    roleId: 'marketer',
    exp: 4,
    adap: 8,
    res: 8,
    round: logic.ROUNDS.length,
    finished: true
  });

  assert.equal(outcome.weakKeys.length, 1);
  assert.deepEqual(outcome.weakKeys, ['exp']);
  assert.equal(outcome.weaks.length, 1);
  assert.equal(outcome.texts.length, 1);
  assert.equal(outcome.text, logic.CONCLUSIONS.marketer.exp);
  assert.deepEqual(outcome.strongKeys, ['adap', 'res']);
  assert.equal(outcome.strongs.length, 2);
});

test('getConclusion отвергает пустое состояние и неизвестную роль', () => {
  assert.throws(() => logic.getConclusion(null), TypeError);
  assert.throws(() => logic.getConclusion({ roleId: 'nobody', exp: 5, adap: 5, res: 5 }), TypeError);
});

test('getMeme детерминирован и возвращает мем из набора', () => {
  const state = {
    roleId: 'analyst',
    exp: 7,
    adap: 5,
    res: 4,
    round: logic.ROUNDS.length,
    finished: true
  };
  const first = logic.getMeme(state);

  assert.equal(logic.getMeme(state), first);
  assert.ok(logic.MEMES.includes(first), 'мем не из набора');
  assert.throws(() => logic.getMeme(null), TypeError);
  assert.throws(() => logic.getMeme({ roleId: 'nobody', exp: 1, adap: 1, res: 1 }), TypeError);
});

/* ---------- RNT, флаги, реакции, условия ---------- */

test('реакции меняют rnt: avoidance +2, reappraisal −2 с клампом 0, action 0', () => {
  const avoid = logic.applyChoice(makeState({ rnt: 0 }), 0);
  assert.equal(avoid.rnt, 2, 'avoidance должен добавить +2');

  const reappraiseFromZero = logic.applyChoice(makeState({ rnt: 0 }), 3);
  assert.equal(reappraiseFromZero.rnt, 0, 'reappraisal не уводит rnt ниже 0');

  const reappraiseFromFive = logic.applyChoice(makeState({ rnt: 5 }), 3);
  assert.equal(reappraiseFromFive.rnt, 3, 'reappraisal снижает rnt на 2');

  const actionSame = logic.applyChoice(makeState({ rnt: 3 }), 2);
  assert.equal(actionSame.rnt, 3, 'action не меняет rnt');

  const actionZero = logic.applyChoice(makeState({ rnt: 0 }), 1);
  assert.equal(actionZero.rnt, 0, 'action с нуля оставляет 0');
});

test('rnt клампится сверху в MAX_RNT', () => {
  const next = logic.applyChoice(makeState({ rnt: logic.MAX_RNT - 1 }), 0);
  assert.equal(next.rnt, logic.MAX_RNT, 'rnt должен упереться в MAX_RNT');
  const stay = logic.applyChoice(makeState({ rnt: logic.MAX_RNT }), 0);
  assert.equal(stay.rnt, logic.MAX_RNT, 'rnt не должен превышать MAX_RNT');
});

test('флаги ставятся в нужных раундах и не дублируются', () => {
  FLAG_SETTERS.forEach(({ roundId, optionIndex, flag }) => {
    const roundIndex = roundIndexOf(roundId);
    const state = makeState({ round: roundIndex, rnt: 0, flags: [] });
    const next = logic.applyChoice(state, optionIndex);
    assert.ok(next.flags.includes(flag), `${roundId}[${optionIndex}]: флаг ${flag} не поставлен`);
    assert.deepEqual(state.flags, [], 'входные flags не мутируются');
    assert.notEqual(next.flags, state.flags, 'flags должен быть новым массивом');

    const duplicate = logic.applyChoice(makeState({ round: roundIndex, rnt: 0, flags: [flag] }), optionIndex);
    assert.deepEqual(duplicate.flags, [flag], `${roundId}[${optionIndex}]: флаг не должен дублироваться`);
  });
});

test('getCheckInfo: barrier блокирует при rnt >= RNT_BARRIER_AT и открыт ниже порога', () => {
  const option = optionOf('new-demands', 0);
  const locked = logic.getCheckInfo(option, makeState({ round: roundIndexOf('new-demands'), rnt: logic.RNT_BARRIER_AT }));
  assert.equal(locked.locked, true);
  assert.equal(locked.lockReason, logic.CONDITION_TEXTS.barrierLock);
  assert.equal(locked.degraded, false);
  assert.equal(locked.requirement, null);

  const open = logic.getCheckInfo(option, makeState({ round: roundIndexOf('new-demands'), rnt: logic.RNT_BARRIER_AT - 1 }));
  assert.equal(open.locked, false);
  assert.equal(open.lockReason, null);
});

test('барьеры R3 v1, R6 v4, R8 v4, R10 v3, R10 v5 закрыты при rnt >= RNT_BARRIER_AT', () => {
  BARRIER_OPTIONS.forEach(({ roundId, optionIndex }) => {
    const option = optionOf(roundId, optionIndex);
    const roundIndex = roundIndexOf(roundId);
    const flags = option.requiresFlag !== undefined ? [option.requiresFlag] : [];

    const locked = logic.getCheckInfo(option, makeState({
      round: roundIndex,
      rnt: logic.RNT_BARRIER_AT,
      flags
    }));
    assert.equal(locked.locked, true, `${roundId}[${optionIndex}]: должен быть закрыт барьером`);
    assert.equal(locked.lockReason, logic.CONDITION_TEXTS.barrierLock);
    assert.equal(locked.degraded, false);

    const open = logic.getCheckInfo(option, makeState({
      round: roundIndex,
      rnt: logic.RNT_BARRIER_AT - 1,
      flags
    }));
    assert.equal(open.locked, false, `${roundId}[${optionIndex}]: должен открываться ниже порога`);
    assert.equal(open.lockReason, null);
  });
});

test('getCheckInfo: requiresFlag блокирует без флага и открыт с флагом', () => {
  const option = optionOf('new-demands', 4);
  const locked = logic.getCheckInfo(option, makeState({ round: roundIndexOf('new-demands'), flags: [] }));
  assert.equal(locked.locked, true);
  assert.equal(locked.lockReason, logic.FLAGS.ai_tools.lockText);
  assert.equal(locked.degraded, false);

  const open = logic.getCheckInfo(option, makeState({ round: roundIndexOf('new-demands'), flags: ['ai_tools'] }));
  assert.equal(open.locked, false);
  assert.equal(open.lockReason, null);
});

test('замки по флагам R3 v5, R5 v4, R10 v5 закрыты без флага и открыты с ним, а R9 v4 — мягкое условие', () => {
  FLAG_LOCKS.forEach(({ roundId, optionIndex, flag }) => {
    const option = optionOf(roundId, optionIndex);
    const roundIndex = roundIndexOf(roundId);

    const locked = logic.getCheckInfo(option, makeState({ round: roundIndex, rnt: 0, flags: [] }));
    assert.equal(locked.locked, true, `${roundId}[${optionIndex}]: должен быть закрыт замком ${flag}`);
    assert.equal(locked.lockReason, logic.FLAGS[flag].lockText);
    assert.equal(locked.degraded, false);

    const open = logic.getCheckInfo(option, makeState({ round: roundIndex, rnt: 0, flags: [flag] }));
    assert.equal(open.locked, false, `${roundId}[${optionIndex}]: должен открыться с флагом ${flag}`);
    assert.equal(open.lockReason, null);
  });

  const r9v4 = optionOf('project-failure', 3);
  const r9Index = roundIndexOf('project-failure');
  assert.equal(r9v4.requiresFlag, undefined, 'R9 v4 больше не должен иметь requiresFlag');
  const withoutFlagDegraded = logic.getCheckInfo(r9v4, makeState({
    round: r9Index,
    rnt: 0,
    adap: 6,
    flags: []
  }));
  assert.equal(withoutFlagDegraded.locked, false, 'R9 v4 доступен без флага');
  assert.equal(withoutFlagDegraded.lockReason, null);
  assert.equal(withoutFlagDegraded.degraded, true, 'при adap < 7 R9 v4 деградирует');
  const withoutFlagReady = logic.getCheckInfo(r9v4, makeState({
    round: r9Index,
    rnt: 0,
    adap: 7,
    flags: []
  }));
  assert.equal(withoutFlagReady.locked, false, 'R9 v4 доступен без флага при adap 7');
  assert.equal(withoutFlagReady.degraded, false, 'при adap >= 7 R9 v4 без деградации');
});

test('getCheckInfo: приоритет requiresFlag над barrier', () => {
  const both = {
    text: 'Проверка',
    quote: 'Проверка',
    effect: { exp: 1, adap: 0, res: 0 },
    reaction: 'action',
    requiresFlag: 'ai_tools',
    barrier: true
  };
  const noFlagHighRnt = logic.getCheckInfo(both, makeState({ rnt: logic.RNT_BARRIER_AT, flags: [] }));
  assert.equal(noFlagHighRnt.locked, true);
  assert.equal(noFlagHighRnt.lockReason, logic.FLAGS.ai_tools.lockText);

  const withFlagHighRnt = logic.getCheckInfo(both, makeState({
    rnt: logic.RNT_BARRIER_AT,
    flags: ['ai_tools']
  }));
  assert.equal(withFlagHighRnt.locked, true);
  assert.equal(withFlagHighRnt.lockReason, logic.CONDITION_TEXTS.barrierLock);

  const realR10v5 = optionOf('horizon-2-3-years', 4);
  const r10Index = roundIndexOf('horizon-2-3-years');
  const noMarketLeap = logic.getCheckInfo(realR10v5, makeState({
    round: r10Index,
    rnt: logic.RNT_BARRIER_AT,
    flags: []
  }));
  assert.equal(noMarketLeap.lockReason, logic.FLAGS.market_leap.lockText);
  const withMarketLeap = logic.getCheckInfo(realR10v5, makeState({
    round: r10Index,
    rnt: logic.RNT_BARRIER_AT,
    flags: ['market_leap']
  }));
  assert.equal(withMarketLeap.lockReason, logic.CONDITION_TEXTS.barrierLock);
});

test('RNT_BANDS.requirementText: maxRnt 1 → состояние «Спокойствие», maxRnt 3 → отсутствие «Перегруза»', () => {
  const calm = logic.RNT_BANDS.find((band) => band.id === 'calm');
  const tension = logic.RNT_BANDS.find((band) => band.id === 'tension');
  assert.equal(calm.requirementText, 'состояние «Спокойствие»');
  assert.equal(tension.requirementText, 'отсутствие «Перегруза»');
  logic.RNT_BANDS.forEach((band) => {
    assert.equal(typeof band.requirementText, 'string', `${band.id}: requirementText должен быть строкой`);
    assert.ok(band.requirementText.trim().length > 0, `${band.id}: пустой requirementText`);
    assert.equal(/RNT/i.test(band.requirementText), false, `${band.id}: термин RNT недопустим`);
  });
});

test('getCheckInfo: тексты требований всех 14 мягких условий без термина RNT и числа rnt', () => {
  SOFT_CONDITIONS.forEach(({ roundId, optionIndex, requirement }) => {
    const option = optionOf(roundId, optionIndex);
    const info = logic.getCheckInfo(option, makeState({ round: roundIndexOf(roundId) }));
    assert.equal(info.requirement, requirement, `${roundId}[${optionIndex}]`);
    assert.equal(/RNT/i.test(info.requirement), false, `${roundId}[${optionIndex}]: RNT в тексте`);
    assert.equal(/\brnt\b/i.test(info.requirement), false, `${roundId}[${optionIndex}]: rnt в тексте`);
  });
});

test('getCheckInfo: degraded для мягких условий и составного условия', () => {
  const r2o1 = optionOf('budget-cut', 1);
  assert.equal(logic.getCheckInfo(r2o1, makeState({ round: roundIndexOf('budget-cut'), exp: 4 })).degraded, true);
  assert.equal(logic.getCheckInfo(r2o1, makeState({ round: roundIndexOf('budget-cut'), exp: 5 })).degraded, false);

  const r3o1 = optionOf('new-demands', 1);
  assert.equal(logic.getCheckInfo(r3o1, makeState({ round: roundIndexOf('new-demands'), exp: 5 })).degraded, true);
  assert.equal(logic.getCheckInfo(r3o1, makeState({ round: roundIndexOf('new-demands'), exp: 6 })).degraded, false);

  const r3o3 = optionOf('new-demands', 3);
  assert.equal(
    logic.getCheckInfo(r3o3, makeState({ round: roundIndexOf('new-demands'), rnt: 0, flags: [] })).degraded,
    true,
    'без флага условие не выполнено'
  );
  assert.equal(
    logic.getCheckInfo(r3o3, makeState({ round: roundIndexOf('new-demands'), rnt: 1, flags: ['ai_tools'] })).degraded,
    false,
    'флаг и rnt <= 1 выполняют условие'
  );
  assert.equal(
    logic.getCheckInfo(r3o3, makeState({ round: roundIndexOf('new-demands'), rnt: 2, flags: ['ai_tools'] })).degraded,
    true,
    'rnt 2 нарушает maxRnt:1'
  );
});

test('мягкая деградация 2.1: все 14 условий дают fallback.effect и rntDelta при невыполнении', () => {
  SOFT_CONDITIONS.forEach(({ roundId, optionIndex, requires }) => {
    const option = optionOf(roundId, optionIndex);
    const roundIndex = roundIndexOf(roundId);
    const metState = makeState({ round: roundIndex });
    const unmetState = makeState({ round: roundIndex });

    logic.KEYS.forEach((key) => {
      if (Object.prototype.hasOwnProperty.call(requires, key)) {
        metState[key] = requires[key];
        unmetState[key] = requires[key];
      }
    });
    if (requires.maxRnt !== undefined) {
      metState.rnt = requires.maxRnt;
      unmetState.rnt = requires.maxRnt + 1;
    }
    if (requires.flag !== undefined) {
      metState.flags = [requires.flag];
      unmetState.flags = [requires.flag];
    }
    if (requires.maxRnt === undefined) {
      if (requires.flag !== undefined) {
        unmetState.flags = [];
      } else {
        const statKey = logic.KEYS.find((key) => Object.prototype.hasOwnProperty.call(requires, key));
        unmetState[statKey] = requires[statKey] - 1;
      }
    }

    const label = `${roundId}[${optionIndex}]`;
    const metInfo = logic.getCheckInfo(option, metState);
    assert.equal(metInfo.locked, false, `${label}: выполненное условие не должно блокировать`);
    assert.equal(metInfo.degraded, false, `${label}: при выполнении условия деградации нет`);
    const unmetInfo = logic.getCheckInfo(option, unmetState);
    assert.equal(unmetInfo.locked, false, `${label}: мягкое условие не блокирует`);
    assert.equal(unmetInfo.degraded, true, `${label}: при невыполнении должна быть деградация`);

    const metNext = logic.applyChoice(metState, optionIndex);
    const unmetNext = logic.applyChoice(unmetState, optionIndex);
    logic.KEYS.forEach((key) => {
      assert.equal(
        metNext[key],
        logic.clamp(metState[key] + option.effect[key]),
        `${label}: ${key} должен примениться полный эффект`
      );
      assert.equal(
        unmetNext[key],
        logic.clamp(unmetState[key] + option.fallback.effect[key]),
        `${label}: ${key} должен примениться fallback`
      );
    });
    const reactionRnt = logic.REACTIONS[option.reaction].rnt;
    const optionRnt = option.rntCost || 0;
    assert.equal(
      metNext.rnt,
      logic.clamp(metState.rnt + reactionRnt + optionRnt, logic.MAX_RNT),
      `${label}: rnt без fallback (с rntCost)`
    );
    assert.equal(
      unmetNext.rnt,
      logic.clamp(
        unmetState.rnt + reactionRnt + option.fallback.rntDelta + optionRnt,
        logic.MAX_RNT
      ),
      `${label}: rnt с fallback.rntDelta и rntCost`
    );
    assert.equal(unmetNext.round, roundIndex + 1);
  });
});

test('getCheckInfo: у заблокированного варианта degraded=false, требование сохраняется', () => {
  const option = { ...optionOf('new-demands', 3), requiresFlag: 'ai_tools' };
  const info = logic.getCheckInfo(option, makeState({
    round: roundIndexOf('new-demands'),
    flags: [],
    rnt: 2
  }));
  assert.equal(info.locked, true);
  assert.equal(info.degraded, false);
  assert.equal(info.requirement, 'Нужно: состояние «Спокойствие» и освоить AI-инструменты в раунде 1');
});

test('getCheckInfo бросает TypeError на неверных аргументах и Error на неизвестных полях', () => {
  const option = logic.ROUNDS[0].options[0];
  const state = logic.createGame('copywriter');
  assert.throws(() => logic.getCheckInfo(null, state), TypeError);
  assert.throws(() => logic.getCheckInfo(option, null), TypeError);
  assert.throws(() => logic.getCheckInfo([], state), TypeError);
  assert.throws(() => logic.getCheckInfo(option, []), TypeError);

  const unknownKey = { ...option, requires: { luck: 3 } };
  assert.throws(() => logic.getCheckInfo(unknownKey, state), /Неизвестное поле условия/);

  const unknownFlag = { ...option, requiresFlag: 'nope' };
  assert.throws(() => logic.getCheckInfo(unknownFlag, state), /Неизвестный флаг/);

  const unknownReqFlag = { ...option, requires: { flag: 'nope' } };
  assert.throws(() => logic.getCheckInfo(unknownReqFlag, state), /Неизвестный флаг/);
});

test('applyChoice на заблокированный вариант бросает Error с причиной и не мутирует состояние', () => {
  const barrierState = makeState({ round: roundIndexOf('new-demands'), rnt: logic.RNT_BARRIER_AT });
  const snapshot = JSON.parse(JSON.stringify(barrierState));
  assert.throws(
    () => logic.applyChoice(barrierState, 0),
    (error) => error instanceof Error && error.message.includes(logic.CONDITION_TEXTS.barrierLock)
  );
  assert.deepEqual(barrierState, snapshot);

  const flagState = makeState({ round: roundIndexOf('new-demands'), flags: [] });
  assert.throws(
    () => logic.applyChoice(flagState, 4),
    (error) => error instanceof Error && error.message.includes(logic.FLAGS.ai_tools.lockText)
  );
});

test('мягкая деградация r2o1: при exp 4 — fallback +2/0/−1 и rntDelta +1, при exp 5 — базовый эффект', () => {
  const degraded = logic.applyChoice(makeState({ round: roundIndexOf('budget-cut'), exp: 4, adap: 5, res: 5, rnt: 3 }), 1);
  assert.equal(degraded.exp, 6, 'exp +2 вместо +3');
  assert.equal(degraded.adap, 5, 'adap 0');
  assert.equal(degraded.res, 4, 'res −1');
  assert.equal(degraded.rnt, 2, 'rnt: 3 − 2 (reappraisal) + 1 (fallback) = 2');

  const met = logic.applyChoice(makeState({ round: roundIndexOf('budget-cut'), exp: 5, adap: 5, res: 5, rnt: 3 }), 1);
  assert.equal(met.exp, 8, 'exp +3');
  assert.equal(met.adap, 5);
  assert.equal(met.res, 4);
  assert.equal(met.rnt, 1, 'rnt: 3 − 2 без rntDelta');
});

test('мягкая деградация r3o1 и r3o3 применяет fallback и rntDelta', () => {
  const r3o1Degraded = logic.applyChoice(makeState({ round: roundIndexOf('new-demands'), exp: 5, adap: 5, res: 5, rnt: 2 }), 1);
  assert.equal(r3o1Degraded.exp, 7, 'exp +2 вместо +3');
  assert.equal(r3o1Degraded.adap, 4);
  assert.equal(r3o1Degraded.res, 5);
  assert.equal(r3o1Degraded.rnt, 3, 'action 0 + rntDelta 1');

  const r3o1Met = logic.applyChoice(makeState({ round: roundIndexOf('new-demands'), exp: 6, adap: 5, res: 5, rnt: 2 }), 1);
  assert.equal(r3o1Met.exp, 9);
  assert.equal(r3o1Met.rnt, 2, 'без rntDelta при выполненном условии');

  const r3o3Degraded = logic.applyChoice(
    makeState({
      round: roundIndexOf('new-demands'),
      exp: 5,
      adap: 5,
      res: 5,
      rnt: 2,
      flags: ['ai_tools']
    }),
    3
  );
  assert.equal(r3o3Degraded.exp, 5, 'exp 0');
  assert.equal(r3o3Degraded.adap, 6, 'adap +1 вместо +2');
  assert.equal(r3o3Degraded.res, 4, 'res −1');
  assert.equal(r3o3Degraded.rnt, 1, 'rnt: 2 − 2 (reappraisal) + 1 (rntDelta) = 1');
});

test('getAvailableOptions возвращает статусы всех вариантов и ловит плохие состояния', () => {
  const state = makeState({ round: roundIndexOf('new-demands'), rnt: logic.RNT_BARRIER_AT, flags: [] });
  const snapshot = JSON.parse(JSON.stringify(state));
  const options = logic.getAvailableOptions(state);
  assert.equal(options.length, 5);
  assert.deepEqual(options.map((item) => item.index), [0, 1, 2, 3, 4]);
  assert.equal(options[0].locked, true);
  assert.equal(options[0].lockReason, logic.CONDITION_TEXTS.barrierLock);
  assert.equal(options[4].locked, true);
  assert.equal(options[4].lockReason, logic.FLAGS.ai_tools.lockText);
  assert.equal(options[2].locked, false);
  assert.equal(options[1].requirement, 'Нужно: Экспертиза 6+');
  assert.deepEqual(Object.keys(options[0]).sort(), ['degraded', 'index', 'lockReason', 'locked', 'requirement']);
  assert.deepEqual(state, snapshot, 'getAvailableOptions не должен мутировать состояние');

  assert.throws(() => logic.getAvailableOptions(null), TypeError);
  assert.throws(() => logic.getAvailableOptions(undefined), TypeError);
  assert.throws(() => logic.getAvailableOptions([]), TypeError);
  assert.throws(() => logic.getAvailableOptions(makeState({ round: logic.ROUNDS.length, finished: true })), TypeError);
  assert.throws(() => logic.getAvailableOptions(makeState({ round: logic.ROUNDS.length })), TypeError);
  assert.throws(() => logic.getAvailableOptions(makeState({ round: 99 })), TypeError);
  assert.throws(() => logic.getAvailableOptions(makeState({ round: -1 })), TypeError);
});

test('getAvailableOptions в R10: барьер v3 и замок/барьер v5', () => {
  const r10 = 'horizon-2-3-years';
  const r10Index = roundIndexOf(r10);

  const noFlag = logic.getAvailableOptions(makeState({
    round: r10Index,
    rnt: logic.RNT_BARRIER_AT,
    flags: []
  }));
  assert.equal(noFlag.length, 5);
  assert.equal(noFlag[2].locked, true);
  assert.equal(noFlag[2].lockReason, logic.CONDITION_TEXTS.barrierLock);
  assert.equal(noFlag[2].degraded, false);
  assert.equal(noFlag[2].requirement, 'Нужно: Ресурс развития 8+');
  assert.equal(noFlag[4].locked, true);
  assert.equal(noFlag[4].lockReason, logic.FLAGS.market_leap.lockText);

  const withFlag = logic.getAvailableOptions(makeState({
    round: r10Index,
    rnt: logic.RNT_BARRIER_AT,
    flags: ['market_leap']
  }));
  assert.equal(withFlag[2].locked, true);
  assert.equal(withFlag[2].lockReason, logic.CONDITION_TEXTS.barrierLock);
  assert.equal(withFlag[4].locked, true);
  assert.equal(withFlag[4].lockReason, logic.CONDITION_TEXTS.barrierLock);
  assert.equal(withFlag[4].requirement, null);
});

test('rntBand и rntLabel работают на границах и без поля rnt', () => {
  const cases = [
    [0, 'calm', 'Спокойствие'],
    [1, 'calm', 'Спокойствие'],
    [2, 'tension', 'Напряжение'],
    [3, 'tension', 'Напряжение'],
    [logic.RNT_BARRIER_AT, 'overload', 'Перегруз'],
    [logic.MAX_RNT, 'overload', 'Перегруз']
  ];
  cases.forEach(([rnt, band, label]) => {
    const state = makeState({ rnt });
    assert.equal(logic.rntBand(state), band, `rnt=${rnt}`);
    assert.equal(logic.rntLabel(state), label, `rnt=${rnt}`);
  });

  const legacy = { roleId: 'copywriter', exp: 5, adap: 5, res: 5, round: 0, finished: false };
  assert.equal(logic.rntBand(legacy), 'calm');
  assert.equal(logic.rntLabel(legacy), 'Спокойствие');
  assert.throws(() => logic.rntBand(null), TypeError);
  assert.throws(() => logic.rntLabel(undefined), TypeError);
  assert.throws(() => logic.rntLabel([]), TypeError);
});

test('состояния без rnt и flags совместимы со старыми вызовами', () => {
  const legacy = { roleId: 'copywriter', exp: 5, adap: 5, res: 5, round: 0, finished: false };
  const info = logic.getCheckInfo(logic.ROUNDS[0].options[0], legacy);
  assert.deepEqual(info, { locked: false, lockReason: null, requirement: null, degraded: false });

  const next = logic.applyChoice(legacy, 0);
  assert.equal(next.rnt, 2);
  assert.deepEqual(next.flags, []);
  assert.equal(next.barrierHit, false);
  assert.equal(next.round, 1);
});

test('экспорт logic.js содержит новые константы и функции 2.0', () => {
  assert.equal(logic.MIN_STAT, 0);
  assert.equal(logic.MAX_STAT, 15);
  assert.equal(logic.MAX_RNT, 10);
  assert.equal(logic.MAX_RNT, logic.RNT_BANDS[logic.RNT_BANDS.length - 1].upTo);
  assert.equal(logic.RNT_BARRIER_AT, 4);
  assert.deepEqual(logic.REACTIONS.avoidance, { rnt: 2 });
  assert.deepEqual(logic.REACTIONS.reappraisal, { rnt: -2 });
  assert.deepEqual(logic.REACTIONS.action, { rnt: 0 });
  assert.deepEqual(logic.RNT_BANDS.map((band) => band.id), ['calm', 'tension', 'overload']);
  assert.ok(logic.FLAGS.ai_tools);
  assert.ok(logic.FLAGS.team_ally);
  assert.ok(logic.FLAGS.leader_aligned);
  assert.ok(logic.FLAGS.market_leap);
  assert.ok(logic.CONDITION_TEXTS.requirementPrefix);
  assert.ok(logic.RNT_CONCLUSIONS.calm);
  assert.ok(logic.RNT_CONCLUSIONS.tension);
  assert.ok(logic.RNT_CONCLUSIONS.overload);
  assert.ok(logic.RNT_CONCLUSIONS.barrierNote);
  assert.equal(typeof logic.stateKey, 'function');
  assert.equal(typeof logic.visitReachableStates, 'function');
  assert.equal(typeof logic.isBarrierBlocked, 'function');
  assert.equal('MAX_PATHS' in logic, false, 'MAX_PATHS должен отсутствовать в экспорте');
});

test('MAX_PATHS отсутствует в исходнике logic.js', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'logic.js'), 'utf8');
  assert.equal(/MAX_PATHS/.test(source), false);
});

/* ---------- DP/BFS: stateKey, visitReachableStates, кэш maxReachable ---------- */

test('stateKey: формат exp|adap|res|rnt|flags, флаги отсортированы, barrierHit и round не входят', () => {
  const start = logic.createGame('copywriter');
  assert.equal(
    logic.stateKey(start),
    `${start.exp}|${start.adap}|${start.res}|0|`
  );

  const stateA = {
    exp: 10,
    adap: 4,
    res: 3,
    rnt: 4,
    flags: ['team_ally', 'ai_tools'],
    barrierHit: false,
    round: 5
  };
  const stateB = {
    ...stateA,
    flags: ['ai_tools', 'team_ally'],
    barrierHit: true,
    round: 7
  };
  assert.equal(logic.stateKey(stateA), '10|4|3|4|ai_tools,team_ally');
  assert.equal(logic.stateKey(stateA), logic.stateKey(stateB), 'порядок флагов, barrierHit и round не влияют');
  assert.equal(logic.stateKey({}), '0|0|0|0|', 'отсутствующие поля → 0/[]');
  assert.equal(
    logic.stateKey({ exp: 99, adap: -5, res: 'x', rnt: 99, flags: [] }),
    `${logic.MAX_STAT}|0|0|${logic.MAX_RNT}|`,
    'значения клампятся'
  );
});

test('visitReachableStates обходит уникальные состояния по слоям раундов', () => {
  const roleId = 'copywriter';
  const perRoundCounts = new Map();
  const perRoundKeys = new Map();
  let visited = 0;
  let terminals = 0;

  const result = logic.visitReachableStates(roleId, (state) => {
    visited += 1;
    logic.KEYS.forEach((key) => {
      assert.equal(Number.isInteger(state[key]), true, `round ${state.round}: ${key} целое`);
      assert.ok(state[key] >= logic.MIN_STAT && state[key] <= logic.MAX_STAT, `round ${state.round}: ${key} вне шкалы`);
    });
    assert.equal(Number.isInteger(state.rnt), true);
    assert.ok(state.rnt >= 0 && state.rnt <= logic.MAX_RNT, 'rnt вне 0…MAX_RNT');
    assert.ok(Array.isArray(state.flags));
    assert.equal(new Set(state.flags).size, state.flags.length, 'флаги без дублей');
    state.flags.forEach((flag) => {
      assert.ok(Object.prototype.hasOwnProperty.call(logic.FLAGS, flag), `неизвестный флаг ${flag}`);
    });
    assert.equal(typeof state.barrierHit, 'boolean');
    assert.equal(typeof state.finished, 'boolean');
    assert.ok(state.round >= 0 && state.round <= logic.ROUNDS.length);

    const layer = perRoundKeys.get(state.round) || new Set();
    const key = logic.stateKey(state);
    assert.equal(layer.has(key), false, `дубль состояния в слое ${state.round}`);
    layer.add(key);
    perRoundKeys.set(state.round, layer);
    perRoundCounts.set(state.round, (perRoundCounts.get(state.round) || 0) + 1);

    if (state.finished) {
      terminals += 1;
      assert.equal(state.round, logic.ROUNDS.length, 'терминальное состояние должно быть в последнем слое');
    } else {
      assert.ok(state.round < logic.ROUNDS.length, 'незавершённое состояние до последнего слоя');
    }
  });

  assert.equal(result.visitedCount, visited);
  assert.equal(result.terminalCount, terminals);
  assert.ok(result.visitedCount > 0);
  assert.ok(result.terminalCount > 0);
  const expectedRounds = Array.from({ length: logic.ROUNDS.length + 1 }, (_, index) => index);
  assert.deepEqual(
    [...perRoundCounts.keys()].sort((a, b) => a - b),
    expectedRounds,
    'должны быть представлены все слои от 0 до ROUNDS.length'
  );
});

test('visitReachableStates без visitor возвращает счётчики и бросает на неизвестной роли', () => {
  const result = logic.visitReachableStates('copywriter', null);
  assert.equal(typeof result.visitedCount, 'number');
  assert.equal(typeof result.terminalCount, 'number');
  assert.ok(result.visitedCount > 0);
  assert.ok(result.terminalCount > 0);
  assert.ok(result.terminalCount <= result.visitedCount);

  assert.throws(() => logic.visitReachableStates('unknown-role', () => {}), TypeError);
  assert.throws(() => logic.visitReachableStates('unknown-role'), TypeError);
  assert.throws(() => logic.visitReachableStates('copywriter', 42), TypeError);
  assert.throws(() => logic.visitReachableStates('copywriter', 'visitor'), TypeError);
  assert.equal(logic.visitReachableStates('copywriter', undefined).terminalCount > 0, true);

  const stop = new Error('stop');
  assert.throws(
    () => logic.visitReachableStates('copywriter', () => { throw stop; }),
    (error) => error === stop,
    'исключение visitor должно пробрасываться наружу'
  );
});

test('maxReachable кэширует (roleId,key) и совпадает с прямым обходом visitReachableStates', () => {
  const roleId = 'copywriter';
  const maxima = directMaxima(roleId);
  logic.KEYS.forEach((key) => {
    const first = logic.maxReachable(roleId, key);
    const second = logic.maxReachable(roleId, key);
    assert.equal(first, maxima[key], `${roleId}/${key}: maxReachable не совпал с прямым обходом`);
    assert.equal(second, first, `${roleId}/${key}: повторный вызов должен вернуть то же значение`);
    assert.equal(first, logic.MAX_STAT, `${roleId}/${key}: верхняя оценка должна быть достижима`);
  });
});

/* ---------- Когнитивный вывод и память о барьере ---------- */

test('barrierHit: по умолчанию false и не ставится вне раунда с барьером', () => {
  const start = logic.createGame('copywriter');
  assert.equal(start.barrierHit, false, 'на старте barrierHit должен быть false');

  const afterR1 = logic.applyChoice(start, 0); // avoidance, rnt 2
  assert.equal(afterR1.barrierHit, false, 'в раунде 1 барьера нет');
  const afterR2 = logic.applyChoice(afterR1, 3); // avoidance, rnt 4
  assert.equal(afterR2.barrierHit, false, 'в раунде 2 барьера нет');
  assert.equal(afterR2.rnt, 4);
});

test('barrierHit: барьер в R3 запоминается, накопителен и не завершает игру', () => {
  let state = logic.createGame('copywriter');
  state = logic.applyChoice(state, 0); // avoidance, rnt 2
  state = logic.applyChoice(state, 3); // avoidance, rnt 4
  const beforeR3 = state;
  const options = logic.getAvailableOptions(state);
  assert.equal(options[0].locked, true, 'T-shaped должен быть заблокирован при rnt=4');
  assert.equal(options[0].lockReason, logic.CONDITION_TEXTS.barrierLock);

  const after = logic.applyChoice(beforeR3, 3); // «Стать экспертом по AI»: −2 + fallback +1
  assert.equal(after.rnt, 3, 'rnt: 4 − 2 + 1 = 3');
  assert.equal(logic.rntBand(after), 'tension');
  assert.equal(after.barrierHit, true, 'барьер должен запомниться');
  assert.equal(after.round, 3);
  assert.equal(after.finished, false, 'после 3-го из 10 раундов игра ещё идёт');
  assert.equal(beforeR3.barrierHit, false, 'входное состояние не мутирует');

  state = after;
  while (!state.finished) {
    const nextOptions = logic.getAvailableOptions(state);
    const open = nextOptions.find((item) => !item.locked);
    assert.ok(open);
    state = logic.applyChoice(state, open.index);
    assert.equal(state.barrierHit, true, 'barrierHit должен сохраняться до конца игры');
  }
  assert.equal(state.finished, true);
  assert.equal(state.round, logic.ROUNDS.length);
});

test('barrierHit: при перегрузе и выборе действия сохраняется', () => {
  let state = logic.createGame('copywriter');
  state = logic.applyChoice(state, 0);
  state = logic.applyChoice(state, 3);
  const after = logic.applyChoice(state, 2); // «Перейти в управление», action + fallback rntDelta
  assert.equal(after.rnt, 5);
  assert.equal(logic.rntBand(after), 'overload');
  assert.equal(after.barrierHit, true);
});

test('barrierHit: барьер срабатывает в R3, R6, R8 и R10 при rnt >= RNT_BARRIER_AT', () => {
  ['new-demands', 'new-leadership', 'stay-or-leave', 'horizon-2-3-years'].forEach((roundId) => {
    const roundIndex = roundIndexOf(roundId);
    const high = makeState({ round: roundIndex, rnt: logic.RNT_BARRIER_AT });
    const openHigh = logic.getAvailableOptions(high).find((item) => !item.locked);
    assert.ok(openHigh);
    const afterHigh = logic.applyChoice(high, openHigh.index);
    assert.equal(afterHigh.barrierHit, true, `${roundId}: при rnt >= порога барьер должен сработать`);

    const low = makeState({ round: roundIndex, rnt: logic.RNT_BARRIER_AT - 1 });
    const openLow = logic.getAvailableOptions(low).find((item) => !item.locked);
    assert.ok(openLow);
    const afterLow = logic.applyChoice(low, openLow.index);
    assert.equal(afterLow.barrierHit, false, `${roundId}: ниже порога барьер не срабатывает`);
  });
});

test('barrierHit: замок по флагу не считается срабатыванием барьера', () => {
  const state = makeState({ round: roundIndexOf('new-demands'), rnt: 0, flags: [] });
  const options = logic.getAvailableOptions(state);
  assert.equal(options[4].locked, true, 'AI-пилот без флага заблокирован');
  assert.equal(options[0].locked, false, 'барьер при rnt=0 открыт');
  const after = logic.applyChoice(state, 2); // «Перейти в управление»
  assert.equal(after.barrierHit, false, 'замок по флагу не барьер');
});

test('isBarrierBlocked: синтетический раунд barrier + requiresFlag', () => {
  const synthetic = {
    options: [{ barrier: true, requiresFlag: 'market_leap' }]
  };
  assert.equal(
    logic.isBarrierBlocked(synthetic, { rnt: logic.RNT_BARRIER_AT, flags: [] }),
    false,
    'без флага вариант закрыт замком, а не барьером'
  );
  assert.equal(
    logic.isBarrierBlocked(synthetic, { rnt: logic.RNT_BARRIER_AT, flags: ['market_leap'] }),
    true,
    'с флагом при rnt >= порога барьер считается сработавшим'
  );
  assert.equal(
    logic.isBarrierBlocked(synthetic, { rnt: logic.RNT_BARRIER_AT - 1, flags: ['market_leap'] }),
    false,
    'ниже порога барьера нет'
  );
  assert.equal(
    logic.isBarrierBlocked(synthetic, { flags: ['market_leap'] }),
    false,
    'отсутствующий rnt трактуется как 0'
  );
  assert.equal(
    logic.isBarrierBlocked({ options: [{ barrier: true }] }, { rnt: logic.RNT_BARRIER_AT, flags: [] }),
    true
  );
  assert.equal(
    logic.isBarrierBlocked({ options: [{ barrier: false }] }, { rnt: logic.RNT_BARRIER_AT, flags: [] }),
    false
  );
});

test('R10: замок по флагу не считается барьером, но v3 ставит barrierHit при rnt >= 4', () => {
  const roundId = 'horizon-2-3-years';
  const round = roundOf(roundId);
  const roundIndex = roundIndexOf(roundId);
  const v3 = optionOf(roundId, 2);
  const v5 = optionOf(roundId, 4);

  const noFlagHigh = logic.getCheckInfo(v5, makeState({
    round: roundIndex,
    rnt: logic.RNT_BARRIER_AT,
    flags: []
  }));
  assert.equal(noFlagHigh.locked, true);
  assert.equal(noFlagHigh.lockReason, logic.FLAGS.market_leap.lockText);
  assert.equal(noFlagHigh.degraded, false);

  const withFlagHigh = logic.getCheckInfo(v5, makeState({
    round: roundIndex,
    rnt: logic.RNT_BARRIER_AT,
    flags: ['market_leap']
  }));
  assert.equal(withFlagHigh.locked, true);
  assert.equal(withFlagHigh.lockReason, logic.CONDITION_TEXTS.barrierLock);

  const withFlagLow = logic.getCheckInfo(v5, makeState({
    round: roundIndex,
    rnt: logic.RNT_BARRIER_AT - 1,
    flags: ['market_leap']
  }));
  assert.equal(withFlagLow.locked, false);
  assert.equal(withFlagLow.lockReason, null);

  assert.equal(v3.barrier, true);
  assert.equal(v5.barrier, true);

  [[], ['market_leap']].forEach((flags) => {
    const state = makeState({ round: roundIndex, rnt: logic.RNT_BARRIER_AT, flags });
    assert.equal(logic.isBarrierBlocked(round, state), true, 'v3 открывает барьер независимо от флага');
    const options = logic.getAvailableOptions(state);
    assert.equal(options[2].locked, true);
    assert.equal(options[2].lockReason, logic.CONDITION_TEXTS.barrierLock);
    const next = logic.applyChoice(state, 0);
    assert.equal(next.barrierHit, true, 'barrierHit ставится из-за v3');
    assert.equal(next.finished, true, '10-й выбор завершает игру');
    assert.equal(next.round, logic.ROUNDS.length);
  });

  const calmWithLeap = makeState({
    round: roundIndex,
    rnt: logic.RNT_BARRIER_AT - 1,
    flags: ['market_leap']
  });
  assert.equal(logic.isBarrierBlocked(round, calmWithLeap), false);
  const leap = logic.applyChoice(calmWithLeap, 4);
  assert.equal(leap.barrierHit, false);
  assert.equal(leap.finished, true);
  assert.deepEqual(leap.flags, ['market_leap']);
});

test('barrierHit: в состоянии без поля (legacy) трактуется как false и возвращается булевым', () => {
  const legacy = { roleId: 'copywriter', exp: 5, adap: 5, res: 5, round: 0, finished: false };
  const next = logic.applyChoice(legacy, 0);
  assert.equal(next.barrierHit, false);
  const legacyConclusion = logic.getConclusion({
    roleId: 'copywriter',
    exp: 5,
    adap: 5,
    res: 5,
    rnt: 2,
    flags: [],
    round: logic.ROUNDS.length,
    finished: true
  });
  assert.equal(legacyConclusion.cognitive.barrierHit, false);
  assert.equal(legacyConclusion.cognitive.barrierNote, null);
});

test('RNT_CONCLUSIONS.barrierNote универсален: без финального раунда и T-shaped', () => {
  const note = logic.RNT_CONCLUSIONS.barrierNote;
  assert.equal(
    note,
    'В одном из раундов напряжение дошло до «Перегруза», и проактивный ход оказался закрыт. Высокое напряжение сужает пространство решений: в таком состоянии сложнее пойти на расширение роли.'
  );
  assert.equal(/финальн/i.test(note), false);
  assert.equal(/T-shaped/i.test(note), false);
  assert.equal(/RNT/i.test(note), false);
});

test('buildCognitive остаётся внутренней функцией, cognitive возвращается из getConclusion', () => {
  assert.equal(typeof logic.buildCognitive, 'undefined');
  const fs = require('node:fs');
  const path = require('node:path');
  const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'logic.js'), 'utf8');
  assert.ok(source.includes('function buildCognitive'));

  const unbalanced = logic.getConclusion(makeState({
    roleId: 'analyst',
    exp: 2,
    adap: 8,
    res: 8,
    rnt: 0,
    barrierHit: false,
    round: logic.ROUNDS.length,
    finished: true
  }));
  assert.equal(unbalanced.balanced, false);
  assert.ok(unbalanced.cognitive);
  assert.equal(unbalanced.cognitive.band, 'calm');

  const balanced = logic.getConclusion(makeState({
    roleId: 'analyst',
    exp: 6,
    adap: 6,
    res: 6,
    rnt: 3,
    barrierHit: true,
    round: logic.ROUNDS.length,
    finished: true
  }));
  assert.equal(balanced.balanced, true);
  assert.ok(balanced.cognitive);
  assert.equal(balanced.cognitive.band, 'tension');
  assert.equal(balanced.cognitive.barrierHit, true);
  assert.equal(balanced.cognitive.barrierNote, logic.RNT_CONCLUSIONS.barrierNote);
});

test('getConclusion: cognitive для всех трёх полос и заметка о барьере', () => {
  const calm = logic.getConclusion(makeState({
    rnt: 0,
    round: logic.ROUNDS.length,
    finished: true
  }));
  assert.deepEqual(calm.cognitive, {
    band: 'calm',
    label: 'Спокойствие',
    barrierHit: false,
    text: logic.RNT_CONCLUSIONS.calm,
    barrierNote: null
  });

  const tension = logic.getConclusion(makeState({
    rnt: 3,
    round: logic.ROUNDS.length,
    finished: true
  }));
  assert.equal(tension.cognitive.band, 'tension');
  assert.equal(tension.cognitive.label, 'Напряжение');
  assert.equal(tension.cognitive.text, logic.RNT_CONCLUSIONS.tension);
  assert.equal(tension.cognitive.barrierNote, null);

  const overload = logic.getConclusion(
    makeState({
      rnt: logic.RNT_BARRIER_AT,
      barrierHit: true,
      round: logic.ROUNDS.length,
      finished: true
    })
  );
  assert.equal(overload.cognitive.band, 'overload');
  assert.equal(overload.cognitive.label, 'Перегруз');
  assert.equal(overload.cognitive.text, logic.RNT_CONCLUSIONS.overload);
  assert.equal(overload.cognitive.barrierHit, true);
  assert.equal(overload.cognitive.barrierNote, logic.RNT_CONCLUSIONS.barrierNote);
});

test('getConclusion: cognitive есть и у ровного профиля', () => {
  const outcome = logic.getConclusion(makeState({
    exp: 5,
    adap: 5,
    res: 5,
    rnt: 2,
    barrierHit: true,
    round: logic.ROUNDS.length,
    finished: true
  }));
  assert.equal(outcome.balanced, true);
  assert.equal(outcome.cognitive.band, 'tension');
  assert.equal(outcome.cognitive.label, 'Напряжение');
  assert.equal(outcome.cognitive.barrierHit, true);
  assert.equal(outcome.cognitive.text, logic.RNT_CONCLUSIONS.tension);
  assert.equal(outcome.cognitive.barrierNote, logic.RNT_CONCLUSIONS.barrierNote);
});

test('getConclusion: по достижимым терминальным состояниям cognitive согласован с состоянием', () => {
  let checked = 0;
  logic.visitReachableStates('copywriter', (state) => {
    if (!state.finished) {
      return;
    }
    const outcome = logic.getConclusion(state);
    assert.equal(outcome.cognitive.band, logic.rntBand(state));
    assert.equal(outcome.cognitive.label, logic.rntLabel(state));
    assert.equal(outcome.cognitive.text, logic.RNT_CONCLUSIONS[logic.rntBand(state)]);
    assert.equal(outcome.cognitive.barrierHit, Boolean(state.barrierHit));
    assert.equal(
      outcome.cognitive.barrierNote,
      state.barrierHit ? logic.RNT_CONCLUSIONS.barrierNote : null
    );
    checked += 1;
  });
  assert.ok(checked > 0, 'должны быть проверены терминальные состояния');
});

/* ---------- Версия 2.1.0: rntCost, avoidance, вывод ---------- */

test('2.1.0: rntCost: 1 задан ровно у 11 вариантов из списка', () => {
  const expected = [
    ['team-sabotage', 2],
    ['unknown-project', 2],
    ['new-leadership', 3],
    ['infonoise-fatigue', 3],
    ['stay-or-leave', 1],
    ['stay-or-leave', 3],
    ['project-failure', 2],
    ['project-failure', 3],
    ['horizon-2-3-years', 2],
    ['horizon-2-3-years', 3],
    ['horizon-2-3-years', 4]
  ];
  const actual = [];
  logic.ROUNDS.forEach((round) => {
    round.options.forEach((option, optionIndex) => {
      if (option.rntCost !== undefined) {
        actual.push([round.id, optionIndex, option.rntCost]);
      }
    });
  });
  assert.equal(actual.length, 11, 'rntCost должен быть ровно у 11 вариантов');
  actual.forEach(([, , cost]) => {
    assert.equal(cost, 1, 'в 2.1.0 rntCost равен 1');
  });
  assert.deepEqual(
    actual.map(([roundId, optionIndex]) => [roundId, optionIndex]),
    expected
  );
});

test('2.1.0: applyChoice прибавляет rntCost всегда, включая деградацию', () => {
  const r4 = 'team-sabotage';
  const r4Index = roundIndexOf(r4);
  const met = logic.applyChoice(
    makeState({ round: r4Index, res: 6, rnt: 0 }),
    2
  );
  assert.equal(met.rnt, 1, 'action 0 + rntCost 1');
  const degraded = logic.applyChoice(
    makeState({ round: r4Index, res: 5, rnt: 0 }),
    2
  );
  assert.equal(degraded.rnt, 2, 'action 0 + fallback rntDelta 1 + rntCost 1');
  assert.equal(degraded.res, 5, 'fallback.fall res 0');
  assert.equal(degraded.exp, 6, 'fallback.exp +1');

  const r7 = 'infonoise-fatigue';
  const metR7 = logic.applyChoice(
    makeState({
      round: roundIndexOf(r7),
      flag: undefined,
      flags: ['ai_tools'],
      rnt: 2,
      adap: 7
    }),
    3
  );
  assert.equal(metR7.rnt, 3, 'action 0 + rntCost 1 при выполненном условии');
  const degradedR7 = logic.applyChoice(
    makeState({
      round: roundIndexOf(r7),
      flags: ['ai_tools'],
      rnt: 2,
      adap: 6
    }),
    3
  );
  assert.equal(degradedR7.rnt, 4, 'action 0 + rntDelta 1 + rntCost 1 при деградации');

  const noCost = logic.applyChoice(
    makeState({ round: roundIndexOf('new-demands'), exp: 6, rnt: 2 }),
    1
  );
  assert.equal(noCost.rnt, 2, 'вариант без rntCost не меняет rnt сверх реакции');
});

test('2.1.0: некорректный rntCost (дробный, отрицательный, строка, boolean) бросает Error и не меняет состояние', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const data = require('../js/data.js');
  const logicSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'logic.js'), 'utf8');

  const badValues = [0.5, -1, '1', true, false, null, NaN, '', Infinity];
  badValues.forEach((bad) => {
    const customData = JSON.parse(JSON.stringify(data));
    customData.ROUNDS[0].options[0].rntCost = bad;
    const context = { GameData: customData };
    vm.runInNewContext(logicSource, context, { filename: 'logic.js' });
    const customLogic = context.GameLogic;
    assert.ok(customLogic, 'logic.js не загрузился в vm-контекст');
    const state = customLogic.createGame('copywriter');
    const snapshot = JSON.stringify(state);
    assert.throws(
      () => customLogic.applyChoice(state, 0),
      (error) => error && error.name === 'Error' && /Неверная цена напряжения rntCost/.test(error.message),
      `rntCost=${String(bad)} должен дать Error`
    );
    assert.equal(JSON.stringify(state), snapshot, `rntCost=${String(bad)}: состояние не мутирует`);
  });
});

test('2.1.0: сумма effect у всех 9 avoidance равна +1; R1 и R2 не изменились', () => {
  const avoidances = [];
  logic.ROUNDS.forEach((round) => {
    round.options.forEach((option, optionIndex) => {
      if (option.reaction === 'avoidance') {
        avoidances.push({ roundId: round.id, optionIndex, option });
      }
    });
  });
  assert.equal(avoidances.length, 9, 'должно быть 9 avoidance-вариантов');
  avoidances.forEach(({ roundId, optionIndex, option }) => {
    const sum = logic.KEYS.reduce((acc, key) => acc + option.effect[key], 0);
    assert.equal(sum, 1, `${roundId}[${optionIndex}]: сумма effect должна быть +1`);
    assert.equal(logic.REACTIONS.avoidance.rnt, 2, 'rnt avoidance остался +2');
  });

  const r1Avoid = optionOf('ai-arrived', 0);
  assert.deepEqual(r1Avoid.effect, { exp: 2, adap: -1, res: 0 });
  const r2Avoid = optionOf('budget-cut', 3);
  assert.deepEqual(r2Avoid.effect, { exp: 2, adap: -1, res: 0 });

  const expected = {
    'team-sabotage:0': { exp: 2, adap: -1, res: 0 },
    'unknown-project:0': { exp: 1, adap: -1, res: 1 },
    'new-leadership:0': { exp: 0, adap: -1, res: 2 },
    'infonoise-fatigue:0': { exp: 2, adap: 1, res: -2 },
    'stay-or-leave:0': { exp: 1, adap: -1, res: 1 },
    'project-failure:0': { exp: 0, adap: -1, res: 2 },
    'horizon-2-3-years:0': { exp: 2, adap: -1, res: 0 }
  };
  Object.entries(expected).forEach(([key, effect]) => {
    const [roundId, index] = key.split(':');
    assert.deepEqual(optionOf(roundId, Number(index)).effect, effect, key);
  });
});

test('2.1.0: RNT_CONCLUSIONS.overload упоминает избегание и смелые ходы; getConclusion и независимость от DOM не сломаны', () => {
  const overload = logic.RNT_CONCLUSIONS.overload;
  assert.ok(/избегание/i.test(overload), 'overload должен упоминать избегание');
  assert.ok(/смелые ходы/i.test(overload), 'overload должен упоминать смелые ходы');

  const outcome = logic.getConclusion(makeState({
    exp: 4,
    adap: 4,
    res: 4,
    rnt: 6,
    barrierHit: true
  }));
  assert.equal(outcome.cognitive.band, 'overload');
  assert.equal(outcome.cognitive.text, overload);
  assert.equal(/RNT/i.test(outcome.cognitive.text), false, 'в выводе нет термина RNT');
  assert.equal(/\brnt\b/i.test(outcome.cognitive.text), false, 'в выводе нет числа rnt');

  const fs = require('node:fs');
  const path = require('node:path');
  const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'logic.js'), 'utf8');
  assert.equal(/\bdocument\b/.test(source), false, 'logic.js не обращается к document');
  assert.equal(/innerHTML/.test(source), false, 'logic.js не использует innerHTML');
});
