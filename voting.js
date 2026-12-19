/* Голосование каталога. Счётчики и выбор всегда приходят с сервера. */
(function () {
    'use strict';

    var panel = document.getElementById('voting');
    if (!panel) return;

    var status = document.getElementById('voting-status');
    var total = document.getElementById('voting-total');
    var retry = document.getElementById('voting-retry');
    var mainLink = document.getElementById('voting-main-link');
    var controls = Array.from(document.querySelectorAll('[data-vote-project]'));
    var projects = controls.map(function (item) { return item.dataset.voteProject; });
    var buttons = controls.map(function (item) { return item.querySelector('.vote-button'); });
    var hostname = window.location.hostname.toLowerCase();
    var supportedHost = ['kodvsem.ru', 'www.kodvsem.ru', 'localhost', '127.0.0.1', '[::1]'].includes(hostname);

    // Голосование доступно из каталога основного сайта; зеркало ведёт на него.
    if (!supportedHost) {
        status.textContent = 'Голосование открыто на основном сайте проекта.';
        mainLink.hidden = false;
        controls.forEach(function (item) { item.hidden = true; });
        return;
    }

    var current = null;
    var available = false;
    var busy = false;
    var pendingProject = null;
    var refreshQueued = false;
    var storageReady = false;
    var apiUrl = 'https://sieiviens-peremena-crm-91c0.twc1.net/api/kodvsem-voting';
    var tokenKey = 'kodvsem.voting.browser.v1';
    var updatedKey = tokenKey + '.updated';
    var storageMessage = 'Браузер не позволяет сохранить ваш выбор. Разрешите хранение данных для kodvsem.ru и нажмите «Обновить голосование».';
    if (!navigator.locks) storageMessage = 'Чтобы голосовать, обновите браузер или откройте сайт в актуальной версии Chrome, Safari, Firefox или Edge.';

    function failure(code) {
        var error = new Error(code);
        error.code = code;
        return error;
    }

    function checkStorage() {
        if (!navigator.locks) return false;
        try {
            var probe = tokenKey + '.check';
            window.localStorage.setItem(probe, '1');
            window.localStorage.removeItem(probe);
            return true;
        } catch (error) {
            return false;
        }
    }

    function readToken() {
        try {
            var token = window.localStorage.getItem(tokenKey);
            if (token && !/^[a-f0-9]{64}$/.test(token)) {
                window.localStorage.removeItem(tokenKey);
                return null;
            }
            return token;
        } catch (error) {
            storageReady = false;
            throw failure('storage-disabled');
        }
    }

    function forgetToken(expected) {
        try {
            if (window.localStorage.getItem(tokenKey) === expected) window.localStorage.removeItem(tokenKey);
        } catch (error) {
            storageReady = false;
            throw failure('storage-disabled');
        }
    }

    function voteWord(number) {
        var lastTwo = number % 100;
        var last = number % 10;
        if (lastTwo >= 11 && lastTwo <= 14) return 'голосов';
        if (last === 1) return 'голос';
        if (last >= 2 && last <= 4) return 'голоса';
        return 'голосов';
    }

    function showStatus(message, isError) {
        status.textContent = message;
        status.classList.toggle('is-error', Boolean(isError));
    }

    function selectionMessage() {
        if (!current) return 'Загружаем голосование…';
        if (!current.open) return 'Голосование завершено. Спасибо за поддержку ребят!';
        var used = current.selected.length;
        var remaining = current.limit - used;
        var message = 'Выбрано ' + used + ' из ' + current.limit + '.';
        if (remaining === 0) {
            return message + ' Чтобы выбрать другую работу, отмените один из своих голосов.';
        }
        return message + ' Можно поддержать ещё ' + remaining + (remaining === 1 ? ' работу.' : ' работы.');
    }

    function applyState(data) {
        if (!data || !data.counts || !Array.isArray(data.selected) ||
            typeof data.open !== 'boolean' ||
            !Number.isInteger(data.limit) || data.limit < 1 || data.limit > projects.length ||
            !Number.isInteger(data.totalVotes) || data.totalVotes < 0 ||
            data.selected.length > data.limit || new Set(data.selected).size !== data.selected.length ||
            data.selected.some(function (id) { return !projects.includes(id); }) ||
            projects.some(function (id) { return !Number.isInteger(data.counts[id]) || data.counts[id] < 0; })) {
            throw new Error('invalid-response');
        }
        current = data;
        available = true;
        total.hidden = false;
        total.textContent = 'Всего ' + data.totalVotes + ' ' + voteWord(data.totalVotes);
        retry.hidden = true;
    }

    function render() {
        buttons.forEach(function (button) {
            var id = button.dataset.project;
            var selected = Boolean(current && current.selected.includes(id));
            var atLimit = Boolean(current && current.selected.length >= current.limit);
            var card = button.closest('.student-card');
            var projectName = card.querySelector('h2').textContent.trim();
            var authorName = card.querySelector('.student-author').textContent.trim();
            var feedback = document.getElementById('vote-feedback-' + id);
            var count = document.getElementById('vote-count-' + id);
            button.disabled = !available || !storageReady || busy || !current || !current.open || (atLimit && !selected);
            button.setAttribute('aria-pressed', String(selected));
            button.setAttribute('aria-busy', String(busy && pendingProject === id));
            button.setAttribute('aria-label', (selected ? 'Отменить голос за проект «' : 'Поддержать проект «') + projectName + '» — ' + authorName);
            button.querySelector('.vote-icon').textContent = selected ? '♥' : '♡';
            button.querySelector('.vote-button-text').textContent = busy && pendingProject === id ? 'Сохраняем…' : (selected ? 'Отменить голос' : 'Поддержать');
            button.title = atLimit && !selected ? 'Сначала отмените один из своих голосов' : '';
            feedback.classList.remove('is-error');
            feedback.textContent = selected ? 'Ваш голос учтён. Спасибо!' : '';
            if (current) {
                var votes = current.counts[id];
                count.textContent = votes + ' ' + voteWord(votes);
                count.setAttribute('aria-label', 'За эту работу: ' + count.textContent);
            }
        });
        retry.disabled = busy;
        panel.setAttribute('aria-busy', String(busy));
    }

    async function request(method, body, token, suffix) {
        var controller = new AbortController();
        var timer = window.setTimeout(function () { controller.abort(); }, 15000);
        var options = {
            method: method,
            credentials: 'omit',
            cache: 'no-store',
            headers: { Accept: 'application/json' },
            signal: controller.signal
        };
        if (token) options.headers.Authorization = 'Bearer ' + token;
        if (body) {
            options.headers['Content-Type'] = 'application/json';
            options.body = JSON.stringify(body);
        }
        try {
            var response = await fetch(apiUrl + (suffix || ''), options);
            var data = await response.json();
            return { response: response, data: data };
        } finally {
            window.clearTimeout(timer);
        }
    }

    async function readState() {
        var token = storageReady ? readToken() : null;
        var result = await request('GET', null, token);
        var identityReset = false;
        if (result.response.status === 401 && token) {
            forgetToken(token);
            identityReset = true;
            result = await request('GET');
        }
        if (!result.response.ok || result.data.ok !== true) throw new Error('unavailable');
        applyState(result.data);
        return identityReset;
    }

    async function registerBrowser() {
        var existing = readToken();
        if (existing) return existing;
        var result = await request('POST', {}, null, '/browser');
        if (!result.response.ok || !result.data || result.data.ok !== true ||
            typeof result.data.token !== 'string' || !/^[a-f0-9]{64}$/.test(result.data.token)) {
            throw failure('registration-failed');
        }
        // Если другая вкладка уже получила токен, продолжаем с общим сохранённым токеном.
        existing = readToken();
        if (existing) return existing;
        try {
            window.localStorage.setItem(tokenKey, result.data.token);
            if (window.localStorage.getItem(tokenKey) !== result.data.token) throw failure('storage-disabled');
        } catch (error) {
            storageReady = false;
            throw failure('storage-disabled');
        }
        return result.data.token;
    }

    async function browserToken() {
        // Получаем идентификатор только при первом голосе, а не при каждом просмотре.
        var existing = readToken();
        if (existing) return existing;
        if (!navigator.locks) throw failure('storage-disabled');
        var controller = new AbortController();
        var timer = window.setTimeout(function () { controller.abort(); }, 20000);
        try {
            return await navigator.locks.request(tokenKey, { signal: controller.signal }, registerBrowser);
        } finally {
            window.clearTimeout(timer);
        }
    }

    async function loadState() {
        if (busy) return;
        busy = true;
        storageReady = checkStorage();
        showStatus(current ? 'Обновляем голосование…' : 'Загружаем голосование…');
        render();
        try {
            var identityReset = await readState();
            showStatus(storageReady ? (identityReset ? 'Данные этого браузера обновлены. ' : '') + selectionMessage() : storageMessage, !storageReady);
            if (!storageReady) retry.hidden = false;
        } catch (error) {
            available = false;
            retry.hidden = false;
            showStatus(error.code === 'storage-disabled' ? storageMessage : 'Не удалось загрузить голосование. Проверьте соединение и нажмите «Обновить голосование».', true);
        } finally {
            busy = false;
            render();
            refreshAfterPendingChange();
        }
    }

    async function changeVote(button) {
        if (busy || !available || !storageReady || !current || button.disabled) return;
        var id = button.dataset.project;
        var action = current.selected.includes(id) ? 'remove' : 'add';
        var message = '';
        var isError = false;
        var writeAttempted = false;
        var token = null;
        busy = true;
        pendingProject = id;
        render();
        try {
            token = await browserToken();
            writeAttempted = true;
            var result = await request('POST', { project: id, action: action }, token);
            if (result.response.status === 401) {
                forgetToken(token);
                await readState();
                message = 'Данные этого браузера обновлены. Если хотите поддержать работу, нажмите кнопку ещё раз.';
                isError = true;
            } else if (result.response.ok && result.data.ok === true) {
                applyState(result.data);
                message = action === 'add' ? 'Спасибо! Ваш голос учтён.' : 'Голос отменён. Можно выбрать другую работу.';
                try { window.localStorage.setItem(updatedKey, String(Date.now())); } catch (storageError) { /* Голос уже сохранён на сервере. */ }
            } else {
                // Ошибка может содержать актуальное состояние: например, если другая вкладка исчерпала лимит.
                if (result.data && result.data.counts && result.data.selected) applyState(result.data);
                else await readState();
                message = result.data && typeof result.data.error === 'string' ? result.data.error.slice(0, 300) : 'Не удалось сохранить голос. Попробуйте ещё раз.';
                isError = true;
            }
        } catch (error) {
            // После обрыва связи POST мог уже выполниться. Не отправляем его повторно вслепую.
            if (error.code === 'storage-disabled') {
                storageReady = false;
                retry.hidden = false;
                message = storageMessage;
                isError = true;
            } else try {
                var identityReset = await readState();
                var saved = writeAttempted && !identityReset && token === readToken() && current.selected.includes(id) === (action === 'add');
                message = saved ? (action === 'add' ? 'Ваш голос учтён. Спасибо!' : 'Голос отменён.') : 'Связь прервалась. Данные обновлены, попробуйте ещё раз.';
                isError = !saved;
            } catch (refreshError) {
                available = false;
                retry.hidden = false;
                message = 'Не удалось проверить результат. Нажмите «Обновить голосование», прежде чем голосовать снова.';
                isError = true;
            }
        } finally {
            busy = false;
            pendingProject = null;
            render();
            var feedback = document.getElementById('vote-feedback-' + id);
            feedback.textContent = message;
            feedback.classList.toggle('is-error', isError);
            showStatus(isError ? message : selectionMessage(), isError);
            refreshAfterPendingChange();
        }
    }

    function refreshAfterPendingChange() {
        if (refreshQueued && !busy) {
            refreshQueued = false;
            loadState();
        }
    }

    buttons.forEach(function (button) {
        button.addEventListener('click', function () { changeVote(button); });
    });
    retry.addEventListener('click', loadState);
    window.addEventListener('pageshow', function (event) {
        if (event.persisted) loadState();
    });
    window.addEventListener('storage', function (event) {
        if (event.key === tokenKey || event.key === updatedKey || event.key === null) {
            if (busy) refreshQueued = true;
            else loadState();
        }
    });
    loadState();
})();
