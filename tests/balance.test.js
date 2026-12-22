'use strict';

/**
 * Инварианты баланса B1–B12 из спецификации версии 2.1.
 * Перебор — DP/BFS по уникальным достижимым состояниям через
 * logic.visitReachableStates (docs/02-architecture.md §6.3), потоковая
 * агрегация за один проход на роль: терминалы не хранятся.
 * Ожидания взяты из docs/01-spec.md §5 и docs/02-architecture.md §6.4;
 * фактические числа прогона не зашиваются в ассерты, кроме номинального
 * числа последовательностей, которое выводится из структуры ROUNDS.
 */

const test = require('node:test');
const assert = require('node:assert/strict');

const logic = require('../js/logic.js');

const KEYS = logic.KEYS;
const START_SUM = 11;
const START_MIN = 2;
const START_MAX = 7;
const FLAG_IDS = Object.keys(logic.FLAGS);
const ROUNDS_COUNT = logic.ROUNDS.length;

const NOMINAL_PER_ROLE = logic.ROUNDS.reduce(
  (acc, round) => acc * round.options.length,
  1
);
const NOMINAL_TOTAL = NOMINAL_PER_ROLE * logic.ROLES.length;

/** Проверяет одну часть мягкого условия на состоянии до выбора. */
function requiresPartMet(field, value, state) {
  if (KEYS.includes(field)) {
    return state[field] >= value;
  }
  if (field === 'maxRnt') {
    return state.rnt <= value;
  }
  if (field === 'flag') {
    return state.flags.includes(value);
  }
  throw new Error(`B9: неизвестное поле условия ${field}`);
}

/** Счётчики B9 по уникальным состояниям (DP/BFS считает состояния). */
const CONDITION_COUNTERS = new Map();

function bumpCondition(name, kind) {
  let counters = CONDITION_COUNTERS.get(name);
  if (!counters) {
    counters = { met: 0, unmet: 0, locked: 0, unlocked: 0 };
    CONDITION_COUNTERS.set(name, counters);
  }
  counters[kind] += 1;
}

/**
 * Один потоковый проход по достижимым состояниям роли: агрегаты B3–B6,
 * B8, B9, B11, B12. Массив терминалов не накапливается.
 */
function aggregateRole(role) {
  const agg = {
    id: role.id,
    visited: 0,
    terminals: 0,
    max: { exp: -1, adap: -1, res: -1 },
    bestSum: 0,
    hasPerfect: false,
    hasAllAtLeast8: false,
    hasGentle: false,
    minUnlocked: Infinity,
    minUnlockedWhere: null,
    problems: []
  };

  function problem(message) {
    if (agg.problems.length < 20) {
      agg.problems.push(message);
    }
  }

  let visitorCalls = 0;
  let visitorTerminals = 0;

  const result = logic.visitReachableStates(role.id, (state) => {
    visitorCalls += 1;

    if (!state || typeof state !== 'object') {
      problem(`роль ${role.id}: visitor получил не объект состояния`);
      return;
    }

    KEYS.forEach((key) => {
      const value = state[key];
      if (typeof value !== 'number' || Number.isNaN(value) || !Number.isInteger(value)) {
        problem(`роль ${role.id}, round ${state.round}: ${key}=${String(value)} не целое`);
      } else if (value < logic.MIN_STAT || value > logic.MAX_STAT) {
        problem(
          `роль ${role.id}, round ${state.round}: ${key}=${value} вне ` +
            `${logic.MIN_STAT}…${logic.MAX_STAT}`
        );
      }
    });

    const rnt = state.rnt;
    if (typeof rnt !== 'number' || Number.isNaN(rnt) || !Number.isInteger(rnt)) {
      problem(`роль ${role.id}, round ${state.round}: rnt=${String(rnt)} не целое`);
    } else if (rnt < 0 || rnt > logic.MAX_RNT) {
      problem(`роль ${role.id}, round ${state.round}: rnt=${rnt} вне 0…${logic.MAX_RNT}`);
    }

    if (!Array.isArray(state.flags)) {
      problem(`роль ${role.id}, round ${state.round}: flags не массив`);
    } else {
      if (new Set(state.flags).size !== state.flags.length) {
        problem(`роль ${role.id}, round ${state.round}: дубли флагов [${state.flags.join(',')}]`);
      }
      state.flags.forEach((flag) => {
        if (!FLAG_IDS.includes(flag)) {
          problem(`роль ${role.id}, round ${state.round}: неизвестный флаг ${String(flag)}`);
        }
      });
    }

    if (state.finished) {
      visitorTerminals += 1;
      const values = KEYS.map((key) => state[key]);
      KEYS.forEach((key, index) => {
        if (values[index] > agg.max[key]) {
          agg.max[key] = values[index];
        }
      });
      const sum = values.reduce((acc, value) => acc + value, 0);
      if (sum > agg.bestSum) {
        agg.bestSum = sum;
      }
      if (values.every((value) => value === logic.MAX_STAT)) {
        agg.hasPerfect = true;
      }
      if (values.every((value) => value >= 8)) {
        agg.hasAllAtLeast8 = true;
      }
      if (values.every((value) => value >= 2 && value <= 13)) {
        agg.hasGentle = true;
      }
      return;
    }

    const roundIndex = state.round;
    const round = logic.ROUNDS[roundIndex];
    if (!round) {
      problem(`роль ${role.id}: несуществующий раунд ${String(roundIndex)}`);
      return;
    }

    const options = logic.getAvailableOptions(state);
    let unlocked = 0;

    options.forEach((entry) => {
      const option = round.options[entry.index];
      if (!entry.locked) {
        unlocked += 1;
      }
      const id = `r${roundIndex + 1}o${entry.index}`;
      if (option.barrier === true) {
        bumpCondition(`${id}:barrier`, entry.locked ? 'locked' : 'unlocked');
      }
      if (option.requiresFlag !== undefined) {
        bumpCondition(`${id}:flag`, entry.locked ? 'locked' : 'unlocked');
      }
      if (option.requires !== undefined && !entry.locked) {
        const fields = Object.keys(option.requires);
        const partsMet = fields.map((field) =>
          requiresPartMet(field, option.requires[field], state)
        );
        bumpCondition(`${id}:requires`, partsMet.every(Boolean) ? 'met' : 'unmet');
        fields.forEach((field, index) => {
          bumpCondition(
            `${id}:requires.${field}`,
            partsMet[index] ? 'met' : 'unmet'
          );
        });
      }
    });

    if (unlocked < agg.minUnlocked) {
      agg.minUnlocked = unlocked;
      agg.minUnlockedWhere =
        `роль ${role.id}, раунд ${roundIndex + 1}, ` +
        `состояние ${state.exp}/${state.adap}/${state.res}, ` +
        `rnt ${state.rnt}, flags [${state.flags.join(',')}]`;
    }
  });

  if (!result || typeof result !== 'object') {
    problem(`роль ${role.id}: visitReachableStates не вернул счётчики`);
  } else {
    if (result.visitedCount !== visitorCalls) {
      problem(
        `роль ${role.id}: visitedCount=${result.visitedCount}, visitor вызван ${visitorCalls} раз`
      );
    }
    if (result.terminalCount !== visitorTerminals) {
      problem(
        `роль ${role.id}: terminalCount=${result.terminalCount}, ` +
          `терминалов в visitor ${visitorTerminals}`
      );
    }
    agg.visited = result.visitedCount;
    agg.terminals = result.terminalCount;
  }

  return agg;
}

/* Один проход на роль на уровне модуля: 10 ролей, без хранения терминалов. */
const AGGREGATES = logic.ROLES.map(aggregateRole);
const AGG_BY_ROLE = new Map(AGGREGATES.map((agg) => [agg.id, agg]));
const TOTAL_VISITED = AGGREGATES.reduce((acc, agg) => acc + agg.visited, 0);
const TOTAL_TERMINALS = AGGREGATES.reduce((acc, agg) => acc + agg.terminals, 0);
const ALL_PROBLEMS = AGGREGATES.flatMap((agg) => agg.problems);
const MIN_UNLOCKED = Math.min(...AGGREGATES.map((agg) => agg.minUnlocked));
const MIN_UNLOCKED_AGG = AGGREGATES.find((agg) => agg.minUnlocked === MIN_UNLOCKED);

/* ---------- Доминирование B7/B10 ---------- */

function outcomeOf(option, useFallback) {
  const reaction = logic.REACTIONS[option.reaction];
  if (!reaction) {
    throw new Error(`неизвестная реакция: ${String(option.reaction)}`);
  }
  const effect = useFallback ? option.fallback.effect : option.effect;
  const rnt =
    reaction.rnt +
    (option.rntCost || 0) +
    (useFallback ? option.fallback.rntDelta || 0 : 0);
  return {
    option,
    effect,
    rnt,
    flags: option.setsFlag !== undefined ? [option.setsFlag] : []
  };
}

/** Вектор ограничений варианта: чем больше, тем хуже доступность. */
function restrictionOf(option) {
  return {
    barrier: option.barrier === true ? 1 : 0,
    requiresFlag: option.requiresFlag !== undefined ? 1 : 0,
    requires: option.requires !== undefined ? Object.keys(option.requires).length : 0
  };
}

/**
 * Строгое доминирование a над b: a не хуже b по статам (больше — лучше),
 * rnt (меньше — лучше), флагам (у a все флаги b и, возможно, больше) и
 * ограничениям (у a не больше barrier/requiresFlag/requires), и хотя бы
 * одно сравнение строгое.
 */
function dominates(a, b) {
  const statsNoWorse = KEYS.every((key) => a.effect[key] >= b.effect[key]);
  const statsStrict = KEYS.some((key) => a.effect[key] > b.effect[key]);
  const rntNoWorse = a.rnt <= b.rnt;
  const rntStrict = a.rnt < b.rnt;
  const flagsCover = b.flags.every((flag) => a.flags.includes(flag));
  const flagsStrict = a.flags.some((flag) => !b.flags.includes(flag));
  const ra = restrictionOf(a.option);
  const rb = restrictionOf(b.option);
  const restrictionsNoWorse = ['barrier', 'requiresFlag', 'requires'].every(
    (key) => ra[key] <= rb[key]
  );
  const restrictionsStrict = ['barrier', 'requiresFlag', 'requires'].some(
    (key) => ra[key] < rb[key]
  );

  return (
    statsNoWorse &&
    rntNoWorse &&
    flagsCover &&
    restrictionsNoWorse &&
    (statsStrict || rntStrict || flagsStrict || restrictionsStrict)
  );
}

function strictDominanceViolations() {
  const violations = [];
  logic.ROUNDS.forEach((round, roundIndex) => {
    const options = round.options;
    const outcomes = options.map((option) => outcomeOf(option, false));
    for (let i = 0; i < outcomes.length; i += 1) {
      for (let j = 0; j < outcomes.length; j += 1) {
        if (i === j) continue;
        if (dominates(outcomes[i], outcomes[j])) {
          violations.push(
            `раунд ${roundIndex + 1} (${round.id}): вариант ${j} ` +
              `«${options[j].text}» строго доминируется вариантом ${i} «${options[i].text}»`
          );
        }
      }
    }
  });
  return violations;
}

function fallbackDominanceViolations() {
  const violations = [];
  let checked = 0;
  logic.ROUNDS.forEach((round, roundIndex) => {
    const options = round.options;
    options.forEach((option, i) => {
      if (option.requires === undefined) {
        return;
      }
      if (!option.fallback || !option.fallback.effect) {
        violations.push(
          `раунд ${roundIndex + 1}: у варианта ${i} «${option.text}» нет fallback.effect`
        );
        return;
      }
      checked += 1;
      const weakened = outcomeOf(option, true);
      options.forEach((other, j) => {
        if (i === j) return;
        const neighbor = outcomeOf(other, false);
        if (dominates(weakened, neighbor)) {
          violations.push(
            `раунд ${roundIndex + 1} (${round.id}): ослабленный исход варианта ${i} ` +
              `«${option.text}» доминирует вариант ${j} «${other.text}»`
          );
        }
      });
    });
  });
  return { violations, checked };
}

/* ---------- B1–B2: старт ---------- */

test('B1: сумма стартовых статов каждой роли равна 11', () => {
  logic.ROLES.forEach((role) => {
    const sum = KEYS.reduce((acc, key) => acc + role.start[key], 0);
    assert.equal(sum, START_SUM, `роль ${role.id}: сумма ${sum}`);
  });
});

test('B2: каждый стартовый стат в диапазоне 2…7', () => {
  logic.ROLES.forEach((role) => {
    KEYS.forEach((key) => {
      const value = role.start[key];
      assert.ok(
        value >= START_MIN && value <= START_MAX,
        `роль ${role.id}: ${key}=${value} вне ${START_MIN}…${START_MAX}`
      );
    });
  });
});

/* ---------- B3–B5, B11: достижимые терминалы ---------- */

test('B3: для каждой роли и каждого навыка достижим максимум 15 (30 пар)', () => {
  let checks = 0;
  logic.ROLES.forEach((role) => {
    const agg = AGG_BY_ROLE.get(role.id);
    KEYS.forEach((key) => {
      assert.equal(
        agg.max[key],
        logic.MAX_STAT,
        `роль ${role.id}: ${key} максимум ${agg.max[key]}, ожидалось ${logic.MAX_STAT}`
      );
      checks += 1;
    });
  });
  assert.equal(checks, 30);
});

test('B3: maxReachable совпадает с агрегатом и кэшируется без изменения результата', () => {
  const pairs = [
    { roleId: 'copywriter', key: 'exp' },
    { roleId: 'strategist', key: 'res' }
  ];
  pairs.forEach(({ roleId, key }) => {
    const aggregateMax = AGG_BY_ROLE.get(roleId).max[key];
    assert.equal(aggregateMax, logic.MAX_STAT, `агрегат ${roleId}/${key}`);
    const first = logic.maxReachable(roleId, key);
    assert.equal(first, aggregateMax, `maxReachable(${roleId}, ${key})`);
    const second = logic.maxReachable(roleId, key);
    assert.equal(second, first, `повторный вызов (кэш) ${roleId}/${key}`);
  });
});

test('B4: ни одна роль не набирает 15 по всем трём навыкам одновременно', () => {
  logic.ROLES.forEach((role) => {
    const agg = AGG_BY_ROLE.get(role.id);
    assert.equal(agg.hasPerfect, false, `роль ${role.id}: найден терминал 15/15/15`);
  });
});

test('B5: для каждой роли есть достижимый терминал, где все три навыка ≥ 8', () => {
  logic.ROLES.forEach((role) => {
    const agg = AGG_BY_ROLE.get(role.id);
    assert.equal(
      agg.hasAllAtLeast8,
      true,
      `роль ${role.id}: нет терминала со всеми навыками ≥ 8`
    );
  });
});

test('B11: для каждой роли есть достижимый терминал, где все три навыка в 2…13', () => {
  logic.ROLES.forEach((role) => {
    const agg = AGG_BY_ROLE.get(role.id);
    assert.equal(
      agg.hasGentle,
      true,
      `роль ${role.id}: нет терминала со всеми навыками в 2…13`
    );
  });
});

/* ---------- B6: номинальный перебор и корректность состояний ---------- */

test('B6: 10 раундов, 1 638 400 номинальных последовательностей на роль, 16 384 000 на 10 ролей', () => {
  assert.equal(ROUNDS_COUNT, 10, 'раундов должно быть 10');
  assert.deepEqual(
    logic.ROUNDS.map((round) => round.options.length),
    [4, 4, 5, 4, 4, 4, 4, 4, 4, 5],
    'число вариантов по раундам'
  );
  assert.equal(NOMINAL_PER_ROLE, 1638400, 'номинальных последовательностей на роль');
  assert.equal(NOMINAL_TOTAL, 16384000, 'номинальных последовательностей на 10 ролей');
  assert.equal(logic.MAX_PATHS, undefined, 'MAX_PATHS должен быть удалён из экспорта');
});

test('B6: все достижимые состояния — целые статы 0…15, rnt 0…10, известные флаги без дублей', () => {
  assert.deepEqual(
    ALL_PROBLEMS,
    [],
    `B6: нарушения на достижимых состояниях:\n${ALL_PROBLEMS.join('\n')}`
  );
  assert.ok(TOTAL_VISITED > 0, 'посещённых состояний нет');
  assert.ok(TOTAL_TERMINALS > 0, 'терминальных состояний нет');
  assert.ok(
    TOTAL_VISITED > TOTAL_TERMINALS,
    `посещено ${TOTAL_VISITED}, терминалов ${TOTAL_TERMINALS}: нет промежуточных слоёв`
  );
  assert.equal(FLAG_IDS.length, 4, `в данных должно быть 4 флага: ${FLAG_IDS.join(', ')}`);
  logic.ROLES.forEach((role) => {
    const agg = AGG_BY_ROLE.get(role.id);
    assert.ok(agg.visited > 0, `роль ${role.id}: нет посещённых состояний`);
    assert.ok(agg.terminals > 0, `роль ${role.id}: нет терминальных состояний`);
    KEYS.forEach((key) => {
      assert.ok(
        agg.max[key] >= 0 && agg.max[key] <= logic.MAX_STAT,
        `роль ${role.id}: максимум ${key}=${agg.max[key]} вне 0…${logic.MAX_STAT}`
      );
    });
  });
});

/* ---------- B7, B10: доминирование ---------- */

test('B7 (редакция 2.1.0): нет пар, где один вариант строго доминирует другой с учётом rnt, флагов и условий', () => {
  const violations = strictDominanceViolations();
  assert.deepEqual(violations, [], `B7: найдено доминирование:\n${violations.join('\n')}`);
});

test('B7: ослабленный fallback-исход не доминирует соседние варианты раунда', () => {
  const { violations, checked } = fallbackDominanceViolations();
  assert.ok(checked > 0, 'B7: не проверено ни одного fallback-исхода');
  assert.deepEqual(
    violations,
    [],
    `B7: найдено доминирование fallback-исхода:\n${violations.join('\n')}`
  );
});

test('B10: нет строгого доминирования с учётом rnt, флагов, условий и замков', () => {
  const violations = strictDominanceViolations();
  assert.deepEqual(violations, [], `B10: найдено доминирование:\n${violations.join('\n')}`);
});

/* ---------- B8–B9: доступность и нетривиальность условий ---------- */

test('B8: в каждом достижимом состоянии перед выбором минимум 2 разблокированных варианта', () => {
  assert.ok(Number.isFinite(MIN_UNLOCKED), 'B8: не найдено состояний перед выбором');
  assert.ok(
    MIN_UNLOCKED >= 2,
    `B8: минимум открытых вариантов ${MIN_UNLOCKED} < 2 ` +
      `(${MIN_UNLOCKED_AGG ? MIN_UNLOCKED_AGG.minUnlockedWhere : 'н/д'})`
  );
  AGGREGATES.forEach((agg) => {
    assert.ok(
      agg.minUnlocked >= 2 && Number.isFinite(agg.minUnlocked),
      `роль ${agg.id}: минимум открытых ${agg.minUnlocked} (${agg.minUnlockedWhere})`
    );
  });
});

test('B9: каждое условие и каждая часть составного requires невырождены', () => {
  function assertBothSides(name, first, second, description) {
    const counters = CONDITION_COUNTERS.get(name);
    assert.ok(counters, `B9: нет событий для условия ${name}`);
    assert.ok(
      counters[first] > 0 && counters[second] > 0,
      `B9: условие ${name} (${description}) вырождено: ` +
        `${first}=${counters[first]}, ${second}=${counters[second]}`
    );
  }

  let expectedNames = 0;
  logic.ROUNDS.forEach((round, roundIndex) => {
    round.options.forEach((option, optionIndex) => {
      const id = `r${roundIndex + 1}o${optionIndex}`;
      const label = `раунд ${roundIndex + 1}, вариант ${optionIndex} «${option.text}»`;
      if (option.barrier === true) {
        expectedNames += 1;
        assertBothSides(`${id}:barrier`, 'locked', 'unlocked', `барьер, ${label}`);
      }
      if (option.requiresFlag !== undefined) {
        expectedNames += 1;
        assertBothSides(`${id}:flag`, 'locked', 'unlocked', `requiresFlag, ${label}`);
      }
      if (option.requires !== undefined) {
        expectedNames += 1;
        assertBothSides(`${id}:requires`, 'met', 'unmet', `условие целиком, ${label}`);
        Object.keys(option.requires).forEach((field) => {
          expectedNames += 1;
          assertBothSides(
            `${id}:requires.${field}`,
            'met',
            'unmet',
            `поле ${field}, ${label}`
          );
        });
      }
    });
  });

  assert.ok(expectedNames > 0, 'B9: в данных нет условий для проверки');
  assert.equal(
    CONDITION_COUNTERS.size,
    expectedNames,
    'B9: число собранных счётчиков не совпадает с числом объявленных условий'
  );
});

/* ---------- B12: устойчивость ролей ---------- */

test('B12: разброс максимальной достижимой суммы статов между ролями ≤ 2', () => {
  const bestSums = logic.ROLES.map((role) => ({
    id: role.id,
    best: AGG_BY_ROLE.get(role.id).bestSum
  }));
  const values = bestSums.map((item) => item.best);
  const spread = Math.max(...values) - Math.min(...values);
  assert.ok(
    spread <= 2,
    `B12: разброс лучших сумм ${spread} > 2: ${JSON.stringify(bestSums)}`
  );
});
