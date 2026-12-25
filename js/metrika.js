/**
 * Счётчик Яндекс.Метрики (ID 115331271) для онлайн-версии.
 * Запускается только по http(s): локальный запуск по file:// данные не отправляет.
 * CSP в index.html разрешает запросы только к mc.yandex.ru.
 */
(function (global) {
    'use strict';

    if (!global || typeof document === 'undefined' || !global.location) {
        return;
    }

    var protocol = global.location.protocol;
    if (protocol !== 'http:' && protocol !== 'https:') {
        return;
    }

    var COUNTER_ID = 115331271;
    var TAG_URL = 'https://mc.yandex.ru/metrika/tag.js?id=' + COUNTER_ID;

    global.ym = global.ym || function () {
        (global.ym.a = global.ym.a || []).push(arguments);
    };
    global.ym.l = 1 * new Date();

    var alreadyLoaded = false;
    for (var j = 0; j < document.scripts.length; j++) {
        if (document.scripts[j].src === TAG_URL) {
            alreadyLoaded = true;
            break;
        }
    }

    if (!alreadyLoaded) {
        var first = document.getElementsByTagName('script')[0];
        if (first && first.parentNode) {
            var script = document.createElement('script');
            script.async = 1;
            script.src = TAG_URL;
            first.parentNode.insertBefore(script, first);
        }
    }

    global.ym(COUNTER_ID, 'init', {
        clickmap: true,
        referrer: document.referrer,
        url: global.location.href,
        accurateTrackBounce: true,
        trackLinks: true
    });
})(typeof globalThis !== 'undefined' ? globalThis : this);
