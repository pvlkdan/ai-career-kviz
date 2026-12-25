/**
 * Слой интерфейса: рендер, события, фокус, доступность.
 * Игровые правила живут в GameLogic, здесь только их вызовы.
 */
(function (global) {
    'use strict';

    if (typeof document === 'undefined') {
        return; // в Node файл не исполняется, нужен только node --check
    }

    var data = global.GameData;
    var logic = global.GameLogic;

    if (!data || !logic) {
        document.addEventListener('DOMContentLoaded', function () {
            var main = document.querySelector('.app');
            if (main) {
                main.textContent = 'Не удалось загрузить игру: не подключены js/data.js и js/logic.js.';
            }
        });
        return;
    }

    var KEYS = logic.KEYS;
    var FULL_LABELS = logic.LABELS;
    var OPTION_COLORS = ['c-gray', 'c-blue', 'c-cyan', 'c-pink'];
    var PILOT_COLOR = 'c-sand';
    var REVEAL_DURATION = 450;
    var FLASH_DURATION = 700;

    var state = null;
    var selectedRoleId = null;
    var revealing = false;
    var animationFrame = null;
    var flashTimers = {};

    var screens = {};

    function byId(id) {
        return document.getElementById(id);
    }

    function signed(value) {
        if (value > 0) {
            return '+' + value;
        }
        if (value < 0) {
            return '\u2212' + Math.abs(value);
        }
        return '0';
    }

    /**
     * Цель Яндекс.Метрики. Без счётчика (локальный запуск, блокировщик)
     * молча ничего не делает.
     */
    function trackGoal(goal) {
        if (typeof global.ym === 'function') {
            global.ym(115331271, 'reachGoal', goal);
        }
    }

    /**
     * Русское склонение существительного «раунд» для целого count.
     * 1 раунд, 2–4 раунда, 5–20 раундов, 21 раунд, 22 раунда, 11 раундов.
     */
    function roundsWord(count) {
        var abs = Math.abs(Math.trunc(count)) % 100;
        var last = abs % 10;
        if (abs > 10 && abs < 20) {
            return 'раундов';
        }
        if (last === 1) {
            return 'раунд';
        }
        if (last >= 2 && last <= 4) {
            return 'раунда';
        }
        return 'раундов';
    }

    function prefersReducedMotion() {
        return typeof global.matchMedia === 'function' &&
            global.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }

    function stopAnimation() {
        if (animationFrame !== null) {
            global.cancelAnimationFrame(animationFrame);
            animationFrame = null;
        }
    }

    function animateStats(before, after) {
        stopAnimation();

        if (prefersReducedMotion()) {
            KEYS.forEach(function (key) {
                var element = byId('current-' + key);
                if (element) {
                    element.textContent = String(after[key]);
                }
            });
            return;
        }

        var started = null;

        function step(now) {
            if (started === null) {
                started = now;
            }
            var progress = Math.min(1, (now - started) / REVEAL_DURATION);

            KEYS.forEach(function (key) {
                var element = byId('current-' + key);
                if (element) {
                    var value = before[key] + (after[key] - before[key]) * progress;
                    element.textContent = String(Math.round(value));
                }
            });

            if (progress < 1) {
                animationFrame = global.requestAnimationFrame(step);
            } else {
                animationFrame = null;
                KEYS.forEach(function (key) {
                    var element = byId('current-' + key);
                    if (element) {
                        element.textContent = String(after[key]);
                    }
                });
            }
        }

        animationFrame = global.requestAnimationFrame(step);
    }

    function flashStat(key, delta) {
        var cell = byId('stat-' + key);
        if (!cell) {
            return;
        }
        if (flashTimers[key]) {
            global.clearTimeout(flashTimers[key]);
        }

        cell.classList.remove('is-up', 'is-down', 'is-flat');
        if (delta > 0) {
            cell.classList.add('is-up');
        } else if (delta < 0) {
            cell.classList.add('is-down');
        } else {
            cell.classList.add('is-flat');
        }

        flashTimers[key] = global.setTimeout(function () {
            cell.classList.remove('is-up', 'is-down', 'is-flat');
            flashTimers[key] = null;
        }, FLASH_DURATION);
    }

    function bandClass(band) {
        if (band === 'low') {
            return 'is-low';
        }
        if (band === 'mid') {
            return 'is-mid';
        }
        return 'is-high';
    }

    function showScreen(screenId, focusId) {
        var target = screens[screenId];
        if (!target) {
            return;
        }
        Object.keys(screens).forEach(function (key) {
            screens[key].hidden = key !== screenId;
        });
        var focusTarget = byId(focusId || screenId);
        if (focusTarget) {
            if (!focusTarget.hasAttribute('tabindex')) {
                focusTarget.setAttribute('tabindex', '-1');
            }
            focusTarget.focus();
        }
    }

    /* Экран 1: роли */

    function renderRoles() {
        var list = byId('roles-list');
        list.textContent = '';

        data.ROLES.forEach(function (role) {
            var item = document.createElement('li');

            var button = document.createElement('button');
            button.type = 'button';
            button.className = 'role-btn';
            button.setAttribute('aria-pressed', 'false');
            button.dataset.roleId = role.id;

            var name = document.createElement('strong');
            name.textContent = role.name;

            var desc = document.createElement('span');
            desc.textContent = role.desc;

            button.appendChild(name);
            button.appendChild(desc);
            button.addEventListener('click', function () {
                selectRole(role.id);
            });

            item.appendChild(button);
            list.appendChild(item);
        });
    }

    function selectRole(roleId) {
        selectedRoleId = roleId;
        var role = logic.getRole(roleId);

        Array.prototype.forEach.call(document.querySelectorAll('.role-btn'), function (button) {
            button.setAttribute('aria-pressed', String(button.dataset.roleId === roleId));
        });

        byId('btn-to-intro').disabled = false;
        byId('role-status').textContent = 'Выбрана роль: ' + (role ? role.name : '');
    }

    function resetRoleSelection() {
        selectedRoleId = null;
        Array.prototype.forEach.call(document.querySelectorAll('.role-btn'), function (button) {
            button.setAttribute('aria-pressed', 'false');
        });
        byId('btn-to-intro').disabled = true;
        byId('role-status').textContent = 'Роль не выбрана';
    }

    /* Экран 2: стартовые ресурсы */

    function showIntro() {
        if (!selectedRoleId) {
            return;
        }
        var role = logic.getRole(selectedRoleId);
        var preview = logic.createGame(selectedRoleId);

        byId('intro-desc').textContent = role.name + ': ' + role.strength;
        KEYS.forEach(function (key) {
            byId('start-' + key).textContent = String(preview[key]);
        });
        updateTensionBadge(preview);
        showScreen('screen-intro', 'intro-title');
    }

    /* Экран 3: раунд */

    function paintTensionBadge(badgeId, levelId, currentState) {
        var badge = byId(badgeId);
        var level = byId(levelId);
        if (!badge || !level) {
            return;
        }
        badge.dataset.band = logic.rntBand(currentState);
        level.textContent = logic.rntLabel(currentState);
    }

    function updateTensionBadge(currentState) {
        document.body.dataset.band = logic.rntBand(currentState);
        paintTensionBadge('tension-badge', 'tension-level', currentState);
        paintTensionBadge('intro-tension', 'intro-tension-level', currentState);
    }

    function updateStatBars(currentState) {
        KEYS.forEach(function (key) {
            var bar = byId('bar-' + key);
            if (bar) {
                bar.max = logic.MAX_STAT;
                bar.value = currentState[key];
            }
        });
    }

    function renderRound() {
        revealing = false;
        stopAnimation();

        var round = logic.ROUNDS[state.round];
        var role = logic.getRole(state.roleId);
        var statuses = logic.getAvailableOptions(state);

        byId('round-title').textContent = round.title + ' · ' + role.name;
        byId('round-desc').textContent = logic.getRoundDesc(round.id, state.roleId);
        KEYS.forEach(function (key) {
            byId('current-' + key).textContent = String(state[key]);
            var cell = byId('stat-' + key);
            if (cell) {
                cell.classList.remove('is-up', 'is-down', 'is-flat');
            }
        });
        updateTensionBadge(state);
        updateStatBars(state);

        byId('round-progress-label').textContent = 'Раунд ' + (state.round + 1) + ' из ' + logic.ROUNDS.length;
        var progress = byId('round-progress');
        progress.max = logic.ROUNDS.length;
        progress.value = state.round + 1;

        byId('choice-status').textContent = 'Выберите вариант.';
        byId('reveal').hidden = true;
        var roundNote = byId('reveal-note');
        if (roundNote) {
            roundNote.hidden = true;
            roundNote.textContent = '';
        }
        byId('options-container').hidden = false;

        var container = byId('options-container');
        container.textContent = '';

        round.options.forEach(function (option, index) {
            var info = statuses[index];
            var locked = Boolean(info && info.locked);
            var isPilot = option.requiresFlag !== undefined;

            var card = document.createElement('button');
            card.type = 'button';
            card.className = 'option-card ' +
                (isPilot ? PILOT_COLOR : OPTION_COLORS[index % OPTION_COLORS.length]) +
                (isPilot ? ' option-card--pilot' : '') +
                (locked ? ' is-locked' : '');
            card.dataset.index = String(index);

            var head = document.createElement('span');
            head.className = 'option-card__head';

            if (isPilot) {
                var tag = document.createElement('span');
                tag.className = 'option-card__tag';
                tag.textContent = 'Особый шаг';
                head.appendChild(tag);
            }

            var text = document.createElement('span');
            text.className = 'option-card__text';
            text.textContent = option.text;

            var quote = document.createElement('span');
            quote.className = 'option-card__quote';
            quote.textContent = '\u00AB' + option.quote + '\u00BB';

            head.appendChild(text);
            head.appendChild(quote);

            card.appendChild(head);

            var describedBy = [];

            var footer = document.createElement('span');
            footer.className = 'option-card__footer';

            if (info && info.requirement) {
                var requirement = document.createElement('span');
                requirement.className = 'option-card__requirement';
                requirement.id = 'option-req-' + state.round + '-' + index;
                requirement.textContent = info.requirement;
                footer.appendChild(requirement);
                describedBy.push(requirement.id);
            }

            if (info && info.degraded && logic.CONDITION_TEXTS && logic.CONDITION_TEXTS.degradedHint) {
                var hint = document.createElement('span');
                hint.className = 'option-card__hint';
                hint.id = 'option-hint-' + state.round + '-' + index;
                hint.textContent = logic.CONDITION_TEXTS.degradedHint;
                footer.appendChild(hint);
                describedBy.push(hint.id);
            }

            if (locked) {
                var lock = document.createElement('span');
                lock.className = 'option-card__lock';
                lock.id = 'lock-reason-' + state.round + '-' + index;
                lock.textContent = info.lockReason || '';
                footer.appendChild(lock);
                describedBy.push(lock.id);
                card.setAttribute('aria-disabled', 'true');
            }

            if (footer.childNodes.length) {
                card.appendChild(footer);
            }

            if (describedBy.length) {
                card.setAttribute('aria-describedby', describedBy.join(' '));
            }

            card.addEventListener('click', function () {
                if (locked) {
                    return;
                }
                makeChoice(index);
            });

            container.appendChild(card);
        });

        showScreen('screen-round', 'round-title');
    }

    function describeApplied(applied, effect) {
        var parts = [];
        KEYS.forEach(function (key) {
            var delta = applied[key];
            var raw = effect[key] || 0;
            if (delta !== 0 || raw !== 0) {
                var text = FULL_LABELS[key].toLowerCase() + ' ' + signed(delta);
                if (raw !== 0 && delta !== raw) {
                    if (delta === 0) {
                        text += raw > 0 ? ' (уже на максимуме)' : ' (уже на минимуме)';
                    } else {
                        text += raw > 0 ? ' (максимум)' : ' (минимум)';
                    }
                }
                parts.push(text);
            }
        });
        return parts;
    }

    function makeChoice(optionIndex) {
        if (revealing || !state || state.finished) {
            return;
        }

        var round = logic.ROUNDS[state.round];
        var option = round.options[optionIndex];
        if (!option) {
            return;
        }

        revealing = true;
        var before = state;
        var checkInfo = logic.getCheckInfo(option, before);
        var degraded = Boolean(checkInfo && checkInfo.degraded);
        var after = logic.applyChoice(before, optionIndex);
        var applied = logic.diffStates(before, after);
        state = after;
        updateTensionBadge(after);

        Array.prototype.forEach.call(document.querySelectorAll('.option-card'), function (card) {
            card.disabled = true;
        });

        animateStats(before, after);
        updateStatBars(after);
        KEYS.forEach(function (key) {
            flashStat(key, applied[key]);
        });

        var rawEffect = degraded && option.fallback && option.fallback.effect
            ? option.fallback.effect
            : option.effect;
        var changes = describeApplied(applied, rawEffect);
        var prevFlags = Array.isArray(before.flags) ? before.flags : [];
        var nextFlags = Array.isArray(after.flags) ? after.flags : [];
        var newFlagLabels = [];
        nextFlags.forEach(function (flagId) {
            if (prevFlags.indexOf(flagId) !== -1) {
                return;
            }
            var flag = logic.FLAGS && logic.FLAGS[flagId];
            if (flag && typeof flag.label === 'string' && flag.label) {
                newFlagLabels.push(flag.label);
            } else if (typeof flagId === 'string' && flagId) {
                newFlagLabels.push(flagId);
            }
        });
        byId('reveal-title').textContent = 'Вы выбрали: ' + option.text;
        byId('reveal-quote').textContent = '\u00AB' + option.quote + '\u00BB';
        var revealNote = byId('reveal-note');
        if (revealNote) {
            if (degraded && logic.CONDITION_TEXTS && logic.CONDITION_TEXTS.degradedApplied) {
                revealNote.textContent = logic.CONDITION_TEXTS.degradedApplied;
                revealNote.hidden = false;
            } else {
                revealNote.textContent = '';
                revealNote.hidden = true;
            }
        }
        var bandChanged = logic.rntBand(before) !== logic.rntBand(after);
        var revealParts = changes.slice();
        if (bandChanged) {
            revealParts.push('состояние: ' + logic.rntLabel(after).toLowerCase());
        }
        newFlagLabels.forEach(function (label) {
            revealParts.push('открыто преимущество: ' + label);
        });
        byId('reveal-deltas').textContent = revealParts.length
            ? revealParts.join(', ')
            : 'Показатели не изменились.';
        var statusText = changes.length
            ? 'Принято: ' + changes.join(', ') + '.'
            : 'Принято: без изменений.';
        if (bandChanged) {
            statusText += ' Состояние: ' + logic.rntLabel(after) + '.';
        }
        newFlagLabels.forEach(function (label) {
            statusText += ' Открыто преимущество: ' + label + '.';
        });
        byId('choice-status').textContent = statusText;
        byId('btn-next').textContent = state.finished ? 'К итогам' : 'Следующий раунд';
        byId('reveal').hidden = false;
        byId('options-container').hidden = true;
        byId('reveal-title').focus();
    }

    function nextStep() {
        if (!state) {
            return;
        }
        if (state.finished) {
            showResults(state);
            return;
        }
        renderRound();
    }

    /* Экран 4: итоги */

    function renderOutcome(after) {
        var container = byId('outcome-container');
        container.textContent = '';

        var outcome = logic.getConclusion(after);

        var conclusion = document.createElement('section');
        conclusion.className = 'outcome__block';

        var conclusionTitle = document.createElement('h2');
        conclusionTitle.className = 'outcome__title';
        conclusionTitle.textContent = 'Ваш вывод';

        var conclusionTexts = outcome.texts.map(function (text) {
            var conclusionText = document.createElement('p');
            conclusionText.className = 'outcome__text';
            conclusionText.textContent = text;
            return conclusionText;
        });

        var strongLabels = outcome.strongs.map(function (item) {
            return item.label;
        });
        var weakLabels = outcome.weaks.map(function (item) {
            return item.label;
        });

        var stats = document.createElement('p');
        stats.className = 'outcome__stats';
        if (outcome.weak) {
            var strongTitle = strongLabels.length > 1 ? 'Сильные стороны' : 'Сильная сторона';
            var weakTitle = weakLabels.length > 1 ? 'Зоны роста' : 'Зона роста';
            stats.textContent = strongTitle + ': ' + strongLabels.join(', ') + ' ' +
                outcome.strong.value + ' / ' + logic.MAX_STAT +
                '. ' + weakTitle + ': ' + weakLabels.join(', ') + ' ' +
                outcome.weak.value + ' / ' + logic.MAX_STAT + '.';
        } else {
            stats.textContent = 'Профиль ровный: ' + strongLabels.join(', ') + ' ' +
                outcome.strong.value + ' / ' + logic.MAX_STAT + ' по всем навыкам.';
        }

        conclusion.appendChild(conclusionTitle);
        conclusionTexts.forEach(function (conclusionText) {
            conclusion.appendChild(conclusionText);
        });
        conclusion.appendChild(stats);
        container.appendChild(conclusion);

        if (outcome.cognitive) {
            var cognitive = outcome.cognitive;
            var cognitiveBlock = document.createElement('section');
            cognitiveBlock.className = 'outcome__block outcome__block--cognitive';

            var cognitiveTitle = document.createElement('h2');
            cognitiveTitle.className = 'outcome__title';
            cognitiveTitle.textContent = 'Когнитивное состояние';

            var cognitiveBadge = document.createElement('p');
            cognitiveBadge.className = 'tension-badge';
            cognitiveBadge.dataset.band = cognitive.band;

            var cognitiveBadgeLabel = document.createElement('span');
            cognitiveBadgeLabel.className = 'tension-badge__label';
            cognitiveBadgeLabel.textContent = 'Состояние:';

            var cognitiveBadgeLevel = document.createElement('span');
            cognitiveBadgeLevel.className = 'tension-badge__level';
            cognitiveBadgeLevel.textContent = cognitive.label;

            cognitiveBadge.appendChild(cognitiveBadgeLabel);
            cognitiveBadge.appendChild(cognitiveBadgeLevel);

            var cognitiveText = document.createElement('p');
            cognitiveText.className = 'outcome__text';
            cognitiveText.textContent = cognitive.text;

            cognitiveBlock.appendChild(cognitiveTitle);
            cognitiveBlock.appendChild(cognitiveBadge);
            cognitiveBlock.appendChild(cognitiveText);

            if (cognitive.barrierHit && cognitive.barrierNote) {
                var barrierNote = document.createElement('p');
                barrierNote.className = 'outcome__text outcome__text--barrier';
                barrierNote.textContent = cognitive.barrierNote;
                cognitiveBlock.appendChild(barrierNote);
            }

            container.appendChild(cognitiveBlock);
        }

        if (outcome.support && outcome.links.length) {
            var support = document.createElement('section');
            support.className = 'outcome__block outcome__block--support';

            var supportTitle = document.createElement('h2');
            supportTitle.className = 'outcome__title';
            supportTitle.textContent = 'Что подтянуть';

            var supportText = document.createElement('p');
            supportText.className = 'outcome__text';
            supportText.textContent = outcome.weak
                ? (weakLabels.length > 1 ? 'Слабые навыки — ' : 'Слабый навык — ') +
                    weakLabels.join(', ').toLowerCase() + '. Начните с бесплатных материалов:'
                : 'Пока все навыки на базовом уровне. Начните с бесплатных материалов:';

            support.appendChild(supportTitle);
            support.appendChild(supportText);

            outcome.links.forEach(function (item, i) {
                var link = document.createElement('a');
                link.className = 'support__link';
                link.href = outcome.links[i].url;
                link.target = '_blank';
                link.rel = 'noopener noreferrer';
                link.textContent = outcome.links[i].title;

                var sr = document.createElement('span');
                sr.className = 'sr-only';
                sr.textContent = ' (откроется в новой вкладке)';
                link.appendChild(sr);

                var note = document.createElement('p');
                note.className = 'outcome__note';
                note.textContent = outcome.links[i].note + ' Не реклама.';

                support.appendChild(link);
                support.appendChild(note);
            });

            container.appendChild(support);
        }

        var meme = document.createElement('section');
        meme.className = 'outcome__block outcome__block--meme';

        var memeTitle = document.createElement('h2');
        memeTitle.className = 'outcome__title';
        memeTitle.textContent = 'Корпоративная мудрость';

        var memeText = document.createElement('p');
        memeText.className = 'outcome__text';
        memeText.textContent = logic.getMeme(after);

        meme.appendChild(memeTitle);
        meme.appendChild(memeText);
        container.appendChild(meme);
    }

    function showResults(after) {
        revealing = false;
        stopAnimation();

        var container = byId('results-container');
        container.textContent = '';

        var role = logic.getRole(after.roleId);
        byId('end-desc').textContent = 'Роль: ' + role.name + '. Вы прошли все ' +
            logic.ROUNDS.length + ' ' + roundsWord(logic.ROUNDS.length) + '.';

        renderOutcome(after);

        logic.getResults(after).forEach(function (result) {
            var block = document.createElement('div');
            block.className = 'result';

            var label = document.createElement('p');
            label.className = 'result__label';
            label.textContent = result.label;

            var score = document.createElement('p');
            score.className = 'result__score';
            score.textContent = result.value + ' / ' + logic.MAX_STAT + ' ';

            var delta = document.createElement('span');
            delta.className = 'result__delta ' + (result.delta > 0 ? 'result__delta--up' : result.delta < 0 ? 'result__delta--down' : '');
            delta.textContent = '(' + signed(result.delta) + ' за игру)';
            score.appendChild(delta);

            var bar = document.createElement('progress');
            bar.className = 'result__bar ' + bandClass(result.band);
            bar.max = logic.MAX_STAT;
            bar.value = result.value;
            bar.setAttribute('aria-label', result.label + ': ' + result.value + ' из ' + logic.MAX_STAT);

            var verdict = document.createElement('p');
            verdict.className = 'result__verdict';
            verdict.textContent = result.verdict;

            block.appendChild(label);
            block.appendChild(score);
            block.appendChild(bar);
            block.appendChild(verdict);
            container.appendChild(block);
        });

        showScreen('screen-end', 'end-title');
        trackGoal('game_finish');
    }

    /* Сценарии */

    function startGame() {
        if (!selectedRoleId) {
            return;
        }
        revealing = false;
        stopAnimation();
        state = logic.createGame(selectedRoleId);
        trackGoal('game_start');
        renderRound();
    }

    function restart() {
        state = null;
        revealing = false;
        stopAnimation();
        document.body.dataset.band = 'calm';
        resetRoleSelection();
        showScreen('screen-start', 'screen-title');
    }

    function bind() {
        byId('btn-to-intro').addEventListener('click', showIntro);
        byId('btn-back').addEventListener('click', function () {
            document.body.dataset.band = 'calm';
            showScreen('screen-start', 'screen-title');
        });
        byId('btn-start').addEventListener('click', startGame);
        byId('btn-next').addEventListener('click', nextStep);
        byId('btn-restart').addEventListener('click', startGame);
        byId('btn-other-role').addEventListener('click', restart);
    }

    function init() {
        screens['screen-start'] = byId('screen-start');
        screens['screen-intro'] = byId('screen-intro');
        screens['screen-round'] = byId('screen-round');
        screens['screen-end'] = byId('screen-end');

        renderRoles();
        bind();
        showScreen('screen-start', 'screen-title');
    }

    global.GameUI = { start: init };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})(typeof globalThis !== 'undefined' ? globalThis : this);
