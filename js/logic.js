/**
 * Правила игры: чистые функции без обращений к DOM.
 * Двойной экспорт: window.GameLogic в браузере, module.exports в Node.
 */
(function (global, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./data.js'));
  } else {
    global.GameLogic = factory(global.GameData);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (data) {
  'use strict';

  if (!data || !data.ROLES || !data.ROLE_CLUSTERS || !data.CLUSTERS ||
      !data.ROUNDS || !data.VERDICTS ||
      !data.CONCLUSIONS || !data.SUPPORT_LINKS || !data.SUPPORT_NOTE_TEMPLATE ||
      !data.MEMES ||
      !data.REACTIONS || !data.RNT_BANDS || !data.RNT_BARRIER_AT ||
      !data.FLAGS || !data.CONDITION_TEXTS || !data.RNT_CONCLUSIONS) {
    throw new Error('GameData не загружен: проверьте порядок подключения скриптов');
  }

  var ROLES = data.ROLES;
  var ROLE_CLUSTERS = data.ROLE_CLUSTERS;
  var CLUSTERS = data.CLUSTERS;
  var ROUNDS = data.ROUNDS;
  var VERDICTS = data.VERDICTS;
  var CONCLUSIONS = data.CONCLUSIONS;
  var SUPPORT_LINKS = data.SUPPORT_LINKS;
  var SUPPORT_NOTE_TEMPLATE = data.SUPPORT_NOTE_TEMPLATE;
  var MEMES = data.MEMES;
  var RNT_BANDS = data.RNT_BANDS;
  var RNT_BARRIER_AT = data.RNT_BARRIER_AT;
  var REACTIONS = data.REACTIONS;
  var FLAGS = data.FLAGS;
  var CONDITION_TEXTS = data.CONDITION_TEXTS;
  var RNT_CONCLUSIONS = data.RNT_CONCLUSIONS;

  var KEYS = ['exp', 'adap', 'res'];
  var LABELS = {
    exp: 'Экспертиза',
    adap: 'Адаптивность',
    res: 'Ресурс развития'
  };
  var REQUIRES_KEYS = ['exp', 'adap', 'res', 'maxRnt', 'flag'];
  var MIN_STAT = 0;
  var MAX_STAT = 15;
  var MAX_RNT = RNT_BANDS[RNT_BANDS.length - 1].upTo;

  /**
   * Приводит значение к целому в диапазоне 0…max (по умолчанию MAX_STAT).
   * Нечисло → 0.
   * @param {unknown} value
   * @param {number} [max]
   * @returns {number}
   */
  function clamp(value, max) {
    var upper = Number.isFinite(max) ? max : MAX_STAT;
    if (!Number.isFinite(value)) {
      return MIN_STAT;
    }
    return Math.max(MIN_STAT, Math.min(upper, Math.round(value)));
  }

  /**
   * Проверяет, что значение — обычный объект (не null и не массив).
   * @param {unknown} value
   * @returns {boolean}
   */
  function isPlainObject(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  }

  /**
   * Безопасное чтение собственного свойства.
   * @param {object} obj
   * @param {string} key
   * @returns {boolean}
   */
  function hasOwn(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  /**
   * Скрытое напряжение состояния; отсутствующее поле трактуется как 0.
   * @param {object} state
   * @returns {number}
   */
  function normalizeRnt(state) {
    return clamp(state.rnt, MAX_RNT);
  }

  /**
   * Копия флагов состояния; отсутствующее поле трактуется как пустой массив.
   * @param {object} state
   * @returns {string[]}
   */
  function normalizeFlags(state) {
    return Array.isArray(state.flags) ? state.flags.slice() : [];
  }

  /**
   * Данные флага по идентификатору; неизвестный флаг — ошибка данных.
   * @param {string} flagId
   * @returns {{label: string, lockText: string, requirementText: string}}
   */
  function flagData(flagId) {
    if (!hasOwn(FLAGS, flagId)) {
      throw new Error('Неизвестный флаг: ' + String(flagId));
    }
    return FLAGS[flagId];
  }

  /**
   * Уровень напряжения по значению rnt.
   * @param {number} value
   * @returns {{id: string, upTo: number, label: string}}
   */
  function rntBandByValue(value) {
    var score = clamp(value, MAX_RNT);
    for (var i = 0; i < RNT_BANDS.length; i += 1) {
      if (score <= RNT_BANDS[i].upTo) {
        return RNT_BANDS[i];
      }
    }
    return RNT_BANDS[RNT_BANDS.length - 1];
  }

  /**
   * Проверяет допустимость ключей мягкого условия.
   * @param {object} requires
   * @returns {void}
   */
  function validateRequires(requires) {
    if (!isPlainObject(requires)) {
      throw new TypeError('Условие requires должно быть объектом');
    }
    Object.keys(requires).forEach(function (key) {
      if (REQUIRES_KEYS.indexOf(key) === -1) {
        throw new Error('Неизвестное поле условия: ' + String(key));
      }
    });
  }

  /**
   * Собирает текст мягкого условия из данных.
   * @param {object} requires
   * @returns {string}
   */
  function buildRequirement(requires) {
    validateRequires(requires);
    var parts = [];
    KEYS.forEach(function (key) {
      if (hasOwn(requires, key)) {
        parts.push(LABELS[key] + ' ' + requires[key] + '+');
      }
    });
    if (hasOwn(requires, 'maxRnt')) {
      var band = rntBandByValue(requires.maxRnt);
      parts.push(band.requirementText || band.label);
    }
    if (hasOwn(requires, 'flag')) {
      parts.push(flagData(requires.flag).requirementText);
    }
    var joined;
    if (parts.length <= 2) {
      joined = parts.join(CONDITION_TEXTS.conjunction);
    } else {
      joined = parts.slice(0, -1).join(CONDITION_TEXTS.listSeparator) +
        CONDITION_TEXTS.conjunction + parts[parts.length - 1];
    }
    return CONDITION_TEXTS.requirementPrefix + joined;
  }

  /**
   * Проверяет выполнение мягкого условия по текущему состоянию.
   * @param {object} requires
   * @param {object} state
   * @param {number} rnt
   * @param {string[]} flags
   * @returns {boolean}
   */
  function isRequiresMet(requires, state, rnt, flags) {
    validateRequires(requires);
    var met = true;
    KEYS.forEach(function (key) {
      if (hasOwn(requires, key) && clamp(state[key]) < requires[key]) {
        met = false;
      }
    });
    if (hasOwn(requires, 'maxRnt') && rnt > requires.maxRnt) {
      met = false;
    }
    if (hasOwn(requires, 'flag')) {
      flagData(requires.flag);
      if (flags.indexOf(requires.flag) === -1) {
        met = false;
      }
    }
    return met;
  }

  /**
   * Находит роль по идентификатору.
   * @param {string} roleId
   * @returns {object|null}
   */
  function getRole(roleId) {
    for (var i = 0; i < ROLES.length; i += 1) {
      if (ROLES[i].id === roleId) {
        return ROLES[i];
      }
    }
    return null;
  }

  /**
   * Вводный текст раунда под кластер роли. Если для роли или раунда нет
   * кластерного текста, возвращается общий desc раунда.
   * @param {string} roundId
   * @param {string} roleId
   * @returns {string}
   */
  function getRoundDesc(roundId, roleId) {
    if (typeof roundId !== 'string' || !roundId) {
      throw new TypeError('Раунд не передан');
    }
    if (typeof roleId !== 'string' || !roleId) {
      throw new TypeError('Роль не передана');
    }
    var round = null;
    for (var i = 0; i < ROUNDS.length; i += 1) {
      if (ROUNDS[i].id === roundId) {
        round = ROUNDS[i];
        break;
      }
    }
    if (!round) {
      throw new TypeError('Раунд ' + String(roundId) + ' не существует');
    }
    var role = getRole(roleId);
    if (!role) {
      throw new TypeError('Неизвестная роль: ' + String(roleId));
    }
    var clusterId = hasOwn(ROLE_CLUSTERS, role.id) ? ROLE_CLUSTERS[role.id] : null;
    if (clusterId && hasOwn(CLUSTERS, clusterId)) {
      var cluster = CLUSTERS[clusterId];
      var clusterText = cluster.rounds && hasOwn(cluster.rounds, round.id)
        ? cluster.rounds[round.id]
        : null;
      if (typeof clusterText === 'string' && clusterText.trim()) {
        return clusterText;
      }
    }
    return round.desc;
  }

  /**
   * Создает начальное состояние игры для выбранной роли.
   * @param {string} roleId
   * @returns {{roleId: string, exp: number, adap: number, res: number, rnt: number, flags: string[], barrierHit: boolean, round: number, finished: boolean}}
   */
  function createGame(roleId) {
    var role = getRole(roleId);
    if (!role) {
      throw new TypeError('Неизвестная роль: ' + String(roleId));
    }
    return {
      roleId: role.id,
      exp: role.start.exp,
      adap: role.start.adap,
      res: role.start.res,
      rnt: 0,
      flags: [],
      barrierHit: false,
      round: 0,
      finished: false
    };
  }

  /**
   * Проверяет, закрыт ли в текущем раунде вариант-барьер из-за высокого
   * напряжения. Замок по отсутствующему флагу барьером не считается.
   * @param {object} round
   * @param {object} state
   * @returns {boolean}
   */
  function isBarrierBlocked(round, state) {
    if (normalizeRnt(state) < RNT_BARRIER_AT) {
      return false;
    }
    var flags = normalizeFlags(state);
    return round.options.some(function (option) {
      if (option.barrier !== true) {
        return false;
      }
      if (option.requiresFlag !== undefined && flags.indexOf(option.requiresFlag) === -1) {
        return false;
      }
      return true;
    });
  }

  /**
   * Проверяет доступность варианта: жёсткий замок, текст мягкого условия
   * и признак деградации. Неизвестный ключ requires — ошибка данных.
   * @param {object} option
   * @param {object} state
   * @returns {{locked: boolean, lockReason: string|null, requirement: string|null, degraded: boolean}}
   */
  function getCheckInfo(option, state) {
    if (!isPlainObject(option)) {
      throw new TypeError('Вариант не передан');
    }
    if (!isPlainObject(state)) {
      throw new TypeError('Состояние игры не передано');
    }
    var rnt = normalizeRnt(state);
    var flags = normalizeFlags(state);
    var hasRequires = option.requires !== undefined;
    var requirement = hasRequires ? buildRequirement(option.requires) : null;

    var locked = false;
    var lockReason = null;

    if (option.requiresFlag !== undefined) {
      var requiredFlag = flagData(option.requiresFlag);
      if (flags.indexOf(option.requiresFlag) === -1) {
        locked = true;
        lockReason = requiredFlag.lockText;
      }
    }
    if (!locked && option.barrier === true && rnt >= RNT_BARRIER_AT) {
      locked = true;
      lockReason = CONDITION_TEXTS.barrierLock;
    }

    var degraded = false;
    if (!locked && hasRequires) {
      degraded = !isRequiresMet(option.requires, state, rnt, flags);
    }

    return {
      locked: locked,
      lockReason: lockReason,
      requirement: requirement,
      degraded: degraded
    };
  }

  /**
   * Статусы всех вариантов текущего раунда в порядке data.js.
   * @param {object} state
   * @returns {Array<{index: number, locked: boolean, lockReason: string|null, requirement: string|null, degraded: boolean}>}
   */
  function getAvailableOptions(state) {
    if (!isPlainObject(state)) {
      throw new TypeError('Состояние игры не передано');
    }
    if (state.finished) {
      throw new TypeError('Игра уже завершена');
    }
    var round = ROUNDS[state.round];
    if (!round) {
      throw new TypeError('Раунд с индексом ' + String(state.round) + ' не существует');
    }
    return round.options.map(function (option, index) {
      var info = getCheckInfo(option, state);
      return {
        index: index,
        locked: info.locked,
        lockReason: info.lockReason,
        requirement: info.requirement,
        degraded: info.degraded
      };
    });
  }

  /**
   * Применяет выбранный вариант к состоянию. Входное состояние не меняется.
   * Учитывает реакции, флаги, жёсткие замки и мягкую деградацию.
   * @param {object} state
   * @param {number} optionIndex
   * @returns {object} новое состояние
   */
  function applyChoice(state, optionIndex) {
    if (!state || typeof state !== 'object') {
      throw new TypeError('Состояние игры не передано');
    }
    if (state.finished) {
      throw new TypeError('Игра уже завершена');
    }
    var round = ROUNDS[state.round];
    if (!round) {
      throw new TypeError('Раунд с индексом ' + String(state.round) + ' не существует');
    }
    if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= round.options.length) {
      throw new RangeError('Неверный индекс варианта: ' + String(optionIndex));
    }

    var option = round.options[optionIndex];
    var info = getCheckInfo(option, state);
    if (info.locked) {
      throw new Error('Вариант заблокирован: ' + String(info.lockReason));
    }

    if (!hasOwn(REACTIONS, option.reaction)) {
      throw new Error('Неизвестная реакция: ' + String(option.reaction));
    }
    var reactionRnt = REACTIONS[option.reaction].rnt || 0;

    var effect = option.effect;
    var rntDelta = 0;
    if (info.degraded) {
      if (!isPlainObject(option.fallback) || !isPlainObject(option.fallback.effect)) {
        throw new Error('У варианта с условием нет fallback: ' + String(option.text));
      }
      effect = option.fallback.effect;
      rntDelta = option.fallback.rntDelta || 0;
    }

    var optionRnt = option.rntCost === undefined ? 0 : option.rntCost;
    if (!Number.isInteger(optionRnt) || optionRnt < 0) {
      throw new Error('Неверная цена напряжения rntCost: ' + String(option.rntCost));
    }
    var nextRnt = clamp(normalizeRnt(state) + reactionRnt + rntDelta + optionRnt, MAX_RNT);
    var nextFlags = normalizeFlags(state);
    if (option.setsFlag !== undefined) {
      flagData(option.setsFlag);
      if (nextFlags.indexOf(option.setsFlag) === -1) {
        nextFlags.push(option.setsFlag);
      }
    }

    var nextRound = state.round + 1;
    var barrierHit = state.barrierHit === true || isBarrierBlocked(round, state);

    return {
      roleId: state.roleId,
      exp: clamp(state.exp + (effect.exp || 0)),
      adap: clamp(state.adap + (effect.adap || 0)),
      res: clamp(state.res + (effect.res || 0)),
      rnt: nextRnt,
      flags: nextFlags,
      barrierHit: barrierHit,
      round: nextRound,
      finished: nextRound >= ROUNDS.length
    };
  }

  /**
   * Фактические изменения статов между двумя состояниями.
   * Учитывает кламп: при упоре в 15 или 0 вернёт реальную дельту.
   * @param {object} before
   * @param {object} after
   * @returns {{exp: number, adap: number, res: number}}
   */
  function diffStates(before, after) {
    if (!before || typeof before !== 'object') {
      throw new TypeError('Начальное состояние не передано');
    }
    if (!after || typeof after !== 'object') {
      throw new TypeError('Конечное состояние не передано');
    }
    var diff = {};
    KEYS.forEach(function (key) {
      diff[key] = clamp(after[key]) - clamp(before[key]);
    });
    return diff;
  }

  /**
   * Полоса значения навыка: low, mid или high.
   * Границы те же, что у verdictOf.
   * @param {number} value
   * @returns {'low'|'mid'|'high'}
   */
  function verdictBand(value) {
    var score = clamp(value);
    for (var i = 0; i < VERDICTS.length; i += 1) {
      if (score <= VERDICTS[i].upTo) {
        return i === 0 ? 'low' : i === 1 ? 'mid' : 'high';
      }
    }
    return 'high';
  }

  /**
   * Текстовая оценка значения навыка.
   * @param {number} value
   * @returns {string}
   */
  function verdictOf(value) {
    var score = clamp(value);
    for (var i = 0; i < VERDICTS.length; i += 1) {
      if (score <= VERDICTS[i].upTo) {
        return VERDICTS[i].text;
      }
    }
    return VERDICTS[VERDICTS.length - 1].text;
  }

  /**
   * Итоги по каждому навыку: значение, дельта от старта, оценка.
   * @param {object} state
   * @returns {Array<{key: string, label: string, value: number, delta: number, verdict: string}>}
   */
  function getResults(state) {
    if (!state || typeof state !== 'object') {
      throw new TypeError('Состояние игры не передано');
    }
    var role = getRole(state.roleId);
    if (!role) {
      throw new TypeError('Неизвестная роль: ' + String(state.roleId));
    }
    var start = role.start;

    return KEYS.map(function (key) {
      var value = clamp(state[key]);
      return {
        key: key,
        label: LABELS[key],
        value: value,
        delta: value - start[key],
        verdict: verdictOf(value),
        band: verdictBand(value)
      };
    });
  }

  /**
   * Когнитивный вывод по итоговому уровню напряжения и сработавшему барьеру.
   * @param {object} state
   * @returns {{band: string, label: string, barrierHit: boolean, text: string, barrierNote: string|null}}
   */
  function buildCognitive(state) {
    var band = rntBand(state);
    var barrierHit = state.barrierHit === true;
    if (!RNT_CONCLUSIONS[band]) {
      throw new Error('Нет когнитивного вывода для уровня ' + String(band));
    }
    return {
      band: band,
      label: rntLabel(state),
      barrierHit: barrierHit,
      text: RNT_CONCLUSIONS[band],
      barrierNote: barrierHit ? RNT_CONCLUSIONS.barrierNote : null
    };
  }

  /**
   * Персональный вывод по роли, сильным навыкам и зоне роста.
   * При равных навыках сильной стороной считаются все максимальные,
   * зоной роста — все минимальные. Если все навыки равны, зона роста
   * не выбирается (balanced: true).
   * @param {object} state
   * @returns {object}
   */
  function getConclusion(state) {
    if (!state || typeof state !== 'object') {
      throw new TypeError('Состояние игры не передано');
    }
    var role = getRole(state.roleId);
    if (!role) {
      throw new TypeError('Неизвестная роль: ' + String(state.roleId));
    }

    var cognitive = buildCognitive(state);
    var results = getResults(state);
    var maxValue = results[0].value;
    var minValue = results[0].value;

    results.forEach(function (item) {
      if (item.value > maxValue) {
        maxValue = item.value;
      }
      if (item.value < minValue) {
        minValue = item.value;
      }
    });

    var strongs = results.filter(function (item) {
      return item.value === maxValue;
    });
    var strong = strongs[0];
    var strongKeys = strongs.map(function (item) {
      return item.key;
    });

    var balanced = results.every(function (item) {
      return item.value === strong.value;
    });

    if (balanced) {
      var low = strong.band === 'low';
      var balancedText = 'Как ' + role.name + ', вы держите ровный профиль: все три навыка на одном уровне. ' +
        (low
          ? 'Пока это база: выберите один навык и подтяните его до 10–11.'
          : 'Это хорошая база, чтобы двигаться дальше без перекосов.');
      return {
        roleId: role.id,
        roleName: role.name,
        strong: strong,
        strongs: strongs,
        strongKeys: strongKeys,
        weak: null,
        weaks: [],
        weakKeys: [],
        balanced: true,
        text: balancedText,
        texts: [balancedText],
        support: low,
        links: low ? [SUPPORT_LINKS.general] : [],
        cognitive: cognitive
      };
    }

    var weaks = results.filter(function (item) {
      return item.value === minValue;
    });
    var weak = weaks[0];
    var weakKeys = weaks.map(function (item) {
      return item.key;
    });

    var roleConclusions = CONCLUSIONS[role.id];
    var texts = weakKeys.map(function (key) {
      if (!roleConclusions || !roleConclusions[key]) {
        throw new Error('Нет текста вывода для роли ' + role.id + ' и навыка ' + key);
      }
      return roleConclusions[key];
    });

    var support = weak.band === 'low';
    var links = [];
    if (support) {
      var groups = [];
      var groupByUrl = Object.create(null);
      weakKeys.forEach(function (key) {
        var link = SUPPORT_LINKS[key];
        if (!link) {
          throw new Error('Нет ссылки поддержки для навыка ' + key);
        }
        if (hasOwn(groupByUrl, link.url)) {
          groupByUrl[link.url].keys.push(key);
          return;
        }
        var group = { link: link, keys: [key] };
        groupByUrl[link.url] = group;
        groups.push(group);
      });
      groups.forEach(function (group) {
        if (group.keys.length === 1) {
          links.push(group.link);
          return;
        }
        var goals = group.keys.map(function (key) {
          var item = SUPPORT_LINKS[key];
          if (!item.goal) {
            throw new Error('Нет цели поддержки для навыка ' + key);
          }
          return item.goal;
        });
        links.push({
          id: SUPPORT_LINKS.general.id,
          title: group.link.title,
          url: group.link.url,
          note: SUPPORT_NOTE_TEMPLATE.replace('{goals}', goals.join(CONDITION_TEXTS.conjunction))
        });
      });
    }

    return {
      roleId: role.id,
      roleName: role.name,
      strong: strong,
      strongs: strongs,
      strongKeys: strongKeys,
      weak: weak,
      weaks: weaks,
      weakKeys: weakKeys,
      balanced: false,
      text: texts[0],
      texts: texts,
      support: support,
      links: links,
      cognitive: cognitive
    };
  }

  /**
   * Корпоративная реплика, детерминированная по роли и итоговым статам.
   * @param {object} state
   * @returns {string}
   */
  function getMeme(state) {
    if (!state || typeof state !== 'object') {
      throw new TypeError('Состояние игры не передано');
    }
    var role = getRole(state.roleId);
    if (!role) {
      throw new TypeError('Неизвестная роль: ' + String(state.roleId));
    }
    var roleIndex = ROLES.indexOf(role);
    var seed = clamp(state.exp) + clamp(state.adap) * 2 + clamp(state.res) * 3 + roleIndex;
    return MEMES[seed % MEMES.length];
  }

  /**
   * Качественный уровень напряжения: calm, tension или overload.
   * @param {object} state
   * @returns {'calm'|'tension'|'overload'}
   */
  function rntBand(state) {
    if (!isPlainObject(state)) {
      throw new TypeError('Состояние игры не передано');
    }
    return rntBandByValue(normalizeRnt(state)).id;
  }

  /**
   * Подпись уровня напряжения для бейджа.
   * @param {object} state
   * @returns {string}
   */
  function rntLabel(state) {
    if (!isPlainObject(state)) {
      throw new TypeError('Состояние игры не передано');
    }
    return rntBandByValue(normalizeRnt(state)).label;
  }

  /**
   * Ключ дедупликации состояния для обхода уникальных состояний (DP/BFS).
   * barrierHit не входит в ключ, так как не влияет на будущие переходы.
   * @param {object} state
   * @returns {string}
   */
  function stateKey(state) {
    var flags = normalizeFlags(state).sort().join(',');
    return clamp(state.exp) + '|' +
      clamp(state.adap) + '|' +
      clamp(state.res) + '|' +
      normalizeRnt(state) + '|' +
      flags;
  }

  /**
   * Обходит уникальные достижимые состояния по слоям раундов (DP/BFS).
   * @param {string} roleId
   * @param {function(object): void} visitor
   * @returns {{terminalCount: number, visitedCount: number}}
   */
  function visitReachableStates(roleId, visitor) {
    var role = getRole(roleId);
    if (!role) {
      throw new TypeError('Неизвестная роль: ' + String(roleId));
    }
    if (visitor !== undefined && visitor !== null && typeof visitor !== 'function') {
      throw new TypeError('visitor должен быть функцией');
    }
    var start = createGame(roleId);
    var frontier = Object.create(null);
    frontier[stateKey(start)] = start;
    var visitedCount = 0;
    var terminalCount = 0;

    for (var roundIndex = 0; roundIndex <= ROUNDS.length; roundIndex += 1) {
      var keys = Object.keys(frontier);
      var nextFrontier = Object.create(null);

      for (var i = 0; i < keys.length; i += 1) {
        var current = frontier[keys[i]];
        visitedCount += 1;
        if (typeof visitor === 'function') {
          visitor(current);
        }
        if (current.finished) {
          terminalCount += 1;
          continue;
        }
        var options = getAvailableOptions(current);
        for (var j = 0; j < options.length; j += 1) {
          if (options[j].locked) {
            continue;
          }
          var next = applyChoice(current, options[j].index);
          var key = stateKey(next);
          if (!nextFrontier[key]) {
            nextFrontier[key] = next;
          }
        }
      }

      frontier = nextFrontier;
    }

    return {
      terminalCount: terminalCount,
      visitedCount: visitedCount
    };
  }

  var MAX_REACHABLE_CACHE = Object.create(null);

  /**
   * Максимальное значение навыка, достижимое по легальным путям
   * с учётом замков, флагов, rnt и мягкой деградации (через DP/BFS).
   * Результат кэшируется по паре (roleId, key).
   * @param {string} roleId
   * @param {string} key
   * @returns {number}
   */
  function maxReachable(roleId, key) {
    var role = getRole(roleId);
    if (!role) {
      throw new TypeError('Неизвестная роль: ' + String(roleId));
    }
    if (KEYS.indexOf(key) === -1) {
      throw new TypeError('Неизвестный навык: ' + String(key));
    }
    var cacheKey = roleId + '|' + key;
    if (hasOwn(MAX_REACHABLE_CACHE, cacheKey)) {
      return MAX_REACHABLE_CACHE[cacheKey];
    }

    var best = clamp(role.start[key]);
    visitReachableStates(roleId, function (state) {
      if (!state.finished) {
        return;
      }
      var value = clamp(state[key]);
      if (value > best) {
        best = value;
      }
    });

    MAX_REACHABLE_CACHE[cacheKey] = best;
    return best;
  }

  return Object.freeze({
    ROLES: ROLES,
    ROLE_CLUSTERS: ROLE_CLUSTERS,
    CLUSTERS: CLUSTERS,
    ROUNDS: ROUNDS,
    VERDICTS: VERDICTS,
    CONCLUSIONS: CONCLUSIONS,
    SUPPORT_LINKS: SUPPORT_LINKS,
    MEMES: MEMES,
    RNT_BANDS: RNT_BANDS,
    RNT_BARRIER_AT: RNT_BARRIER_AT,
    REACTIONS: REACTIONS,
    FLAGS: FLAGS,
    CONDITION_TEXTS: CONDITION_TEXTS,
    RNT_CONCLUSIONS: RNT_CONCLUSIONS,
    KEYS: Object.freeze(KEYS.slice()),
    LABELS: Object.freeze(Object.assign({}, LABELS)),
    MIN_STAT: MIN_STAT,
    MAX_STAT: MAX_STAT,
    MAX_RNT: MAX_RNT,
    clamp: clamp,
    getRole: getRole,
    getRoundDesc: getRoundDesc,
    createGame: createGame,
    applyChoice: applyChoice,
    getCheckInfo: getCheckInfo,
    getAvailableOptions: getAvailableOptions,
    rntBand: rntBand,
    rntLabel: rntLabel,
    diffStates: diffStates,
    getResults: getResults,
    getConclusion: getConclusion,
    getMeme: getMeme,
    verdictOf: verdictOf,
    verdictBand: verdictBand,
    isBarrierBlocked: isBarrierBlocked,
    stateKey: stateKey,
    visitReachableStates: visitReachableStates,
    maxReachable: maxReachable
  });
});
