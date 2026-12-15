/*
 * LaunchScale form emails
 *
 * Every form on the site (the 2-minute audit, the contact form, the newsletter sign-ups
 * and the article sign-ups) sends its answers to the LaunchScale inbox through a free form
 * service (Formspree when FORMSPREE_ID is set, otherwise FormSubmit). This file adds a short "what they did on the site" summary to each email:
 * how the visitor found the site, any ad or campaign tags, the pages they looked at,
 * the boxes and FAQ questions they opened, and the buttons they clicked.
 *
 * Nothing here is stored on a server. It lives in the visitor's browser tab for the length
 * of the visit (sessionStorage) and is only sent when they choose to send a form.
 */
(function () {
    'use strict';

    var INBOX = 'mike@launchscale.ca';
    // Formspree form ID (the letters after formspree.io/f/). When filled in, every form sends
    // through Formspree first, and through FormSubmit only if Formspree can't take it.
    var FORMSPREE_ID = 'myejwbwy';
    // Web address of the "LaunchScale audit backup" Google script in Mike's Google account.
    // When filled in, each finished 2-minute audit is also sent there: it adds a row to the
    // form submissions sheet and emails Mike from his own Gmail, so no outside spam filter can drop it.
    var BACKUP_URL = 'https://script.google.com/macros/s/AKfycbyaqaX_Y6xWampP45jD57kRznLc53VvfvP8SAmGl7du2h-ncQQ4fTg1ggUaKz9J0Cbp/exec';
    var STORE_KEY = 'ls_visit_v1';
    var TRACKED_TAGS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'fbclid', 'msclkid'];
    var SECTION_NAMES = {
        services: 'Marketing, sales or both section',
        method: 'How the audit works section',
        ongoing: 'After the audit section',
        about: 'About section',
        faq: 'FAQ section',
        blog: 'Articles section',
        contact: 'Bottom of the page'
    };

    function clean(text, max) {
        return String(text || '').replace(/\s+/g, ' ').trim().slice(0, max || 160);
    }

    function load() {
        try { return JSON.parse(window.sessionStorage.getItem(STORE_KEY)) || null; } catch (e) { return null; }
    }

    function save() {
        try { window.sessionStorage.setItem(STORE_KEY, JSON.stringify(visit)); } catch (e) { /* private mode: keep it in memory only */ }
    }

    // ---- What we know about this visit ----
    var visit = load();
    if (!visit || typeof visit !== 'object') {
        var referrer = '';
        try {
            if (document.referrer && new URL(document.referrer).host !== window.location.host) referrer = document.referrer;
        } catch (e) { /* ignore a malformed referrer */ }
        visit = { started: Date.now(), referrer: clean(referrer, 300), landing: window.location.pathname, tags: {}, pages: [], opened: [], faq: [], clicks: [] };
    }
    try {
        var params = new URLSearchParams(window.location.search);
        TRACKED_TAGS.forEach(function (tag) {
            var value = params.get(tag);
            if (value) visit.tags[tag] = clean(value, 120);
        });
    } catch (e) { /* very old browser: no tags */ }
    if (visit.pages[visit.pages.length - 1] !== window.location.pathname) visit.pages.push(window.location.pathname);
    visit.pages = visit.pages.slice(-15);
    save();

    function remember(list, text) {
        text = clean(text);
        if (!text) return;
        if (list === 'clicks') {
            if (visit.clicks[visit.clicks.length - 1] !== text) visit.clicks.push(text);
        } else if (visit[list].indexOf(text) === -1) {
            visit[list].push(text);
        }
        visit[list] = visit[list].slice(-20);
        save();
    }

    // Where on the page something is, in plain words.
    function whereOnPage(el) {
        var dialog = el.closest('[role="dialog"]');
        if (dialog) {
            var heading = dialog.querySelector('h3');
            return heading ? clean(heading.textContent, 60) + ' pop-up' : 'a pop-up';
        }
        if (el.closest('header')) return 'Top menu';
        if (el.closest('footer')) return 'Footer';
        var section = el.closest('section');
        if (section && section.id && SECTION_NAMES[section.id]) return SECTION_NAMES[section.id];
        var main = document.querySelector('main');
        if (section && main && section === main.querySelector('section')) return 'Top of the page';
        if (section && section.querySelector('.problem-card')) return 'Problems section ("Anything sound familiar here?")';
        if (el.closest('article, main')) return window.location.pathname.indexOf('/insights/') === 0 ? 'Article page' : 'Page';
        return '';
    }

    // Problem boxes (01 to 06), the Marketing / Sales / Both boxes, and FAQ questions.
    // The "toggle" event does not bubble, so it is caught on the way down instead.
    document.addEventListener('toggle', function (e) {
        var box = e.target;
        if (!box || box.tagName !== 'DETAILS' || !box.open) return;
        if (box.classList.contains('service-card')) {
            var pill = box.querySelector('summary div');
            remember('opened', (pill ? clean(pill.textContent, 40) : 'Service') + ' box');
        } else if (box.classList.contains('problem-card')) {
            var number = box.querySelector('summary div');
            var title = box.querySelector('summary h3');
            remember('opened', 'Box ' + (number ? clean(number.textContent, 4) : '') + ': ' + (title ? clean(title.textContent, 120) : ''));
        } else {
            var question = box.querySelector('summary');
            if (question) remember('faq', clean(question.textContent.replace(/\+\s*$/, ''), 140));
        }
    }, true);

    // Buttons and links they click: which call to action, and where it sits on the page.
    var SKIP = /^(close|back|next|see my results|sending.*|show less|open or close the menu|×|\+)$/i;
    document.addEventListener('click', function (e) {
        var el = e.target && e.target.closest ? e.target.closest('button, a') : null;
        if (!el || el.closest('summary')) return;
        var label = clean(el.getAttribute('aria-label') || el.textContent, 70).replace(/[→›]+$/, '').trim();
        if (!label || SKIP.test(label)) return;
        var where = whereOnPage(el);
        remember('clicks', '\u201C' + label + '\u201D' + (where ? ' (' + where + ')' : ''));
    }, true);

    function deviceType() {
        var w = Math.min(window.screen && window.screen.width || window.innerWidth, window.innerWidth || 9999);
        if (w < 640) return 'Phone';
        if (w < 1024) return 'Tablet';
        return 'Computer';
    }

    function torontoTime() {
        try {
            return new Date().toLocaleString('en-CA', { timeZone: 'America/Toronto', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
        } catch (e) {
            return new Date().toString();
        }
    }

    function describeReferrer() {
        if (!visit.referrer) return 'No referring site (they typed the address, used a bookmark, or tapped a link in an app or email)';
        var host = '';
        try { host = new URL(visit.referrer).host.replace(/^www\./, ''); } catch (e) { /* ignore */ }
        var kind = '';
        if (/google\./.test(host)) kind = 'Google';
        else if (/bing\.|duckduckgo|yahoo\.|ecosia|brave/.test(host)) kind = 'A search engine';
        else if (/facebook|fb\.|instagram/.test(host)) kind = 'Facebook or Instagram';
        else if (/linkedin|lnkd\.in/.test(host)) kind = 'LinkedIn';
        else if (/t\.co$|twitter|x\.com/.test(host)) kind = 'X (Twitter)';
        else if (/chatgpt|openai|perplexity|claude\.ai|gemini/.test(host)) kind = 'An AI assistant';
        return (kind ? kind + ': ' : '') + visit.referrer;
    }

    function describeTags() {
        var names = { utm_source: 'source', utm_medium: 'medium', utm_campaign: 'campaign', utm_term: 'keyword', utm_content: 'ad or link', gclid: 'Google Ads click', fbclid: 'Facebook click', msclkid: 'Microsoft Ads click' };
        var parts = Object.keys(visit.tags || {}).map(function (k) {
            var v = visit.tags[k];
            if (k === 'gclid' || k === 'fbclid' || k === 'msclkid') return names[k] + ' (yes)';
            return names[k] + ': ' + v;
        });
        return parts.length ? parts.join(', ') : 'None';
    }

    function minutesOnSite() {
        var mins = Math.round((Date.now() - (visit.started || Date.now())) / 60000);
        return mins < 1 ? 'Less than a minute' : mins + (mins === 1 ? ' minute' : ' minutes');
    }

    function joinOr(list, empty) {
        return list && list.length ? list.join(' | ') : empty;
    }

    // The "what they did on the site" part of every email, in the order it is shown.
    function visitFields() {
        return {
            'Sent from page': window.location.origin + window.location.pathname,
            'How they found the site': describeReferrer(),
            'Ad or campaign tags': describeTags(),
            'First page they landed on': visit.landing || window.location.pathname,
            'Pages they viewed': joinOr(visit.pages, window.location.pathname),
            'Boxes they opened': joinOr(visit.opened, 'None'),
            'FAQ questions they opened': joinOr(visit.faq, 'None'),
            'Buttons they clicked, in order': joinOr(visit.clicks, 'None'),
            'Time on the site before sending': minutesOnSite(),
            'Device': deviceType(),
            'Sent at (Toronto time)': torontoTime()
        };
    }

    function wait(ms) {
        return new Promise(function (resolve) { setTimeout(resolve, ms); });
    }

    // Sends one email to the LaunchScale inbox. Tries a second time if the first try fails.
    // Resolves { ok: true } once FormSubmit accepts it.
    async function send(fields) {
        var body = {};
        Object.keys(fields).forEach(function (k) { if (fields[k] !== undefined && fields[k] !== null && fields[k] !== '') body[k] = String(fields[k]); });
        var tags = visitFields();
        Object.keys(tags).forEach(function (k) { if (!(k in body)) body[k] = tags[k]; });
        var lastMessage = '';
        window.LSForms.lastDebug = '';
        if (FORMSPREE_ID) {
            for (var tryNo = 0; tryNo < 2; tryNo++) {
                try {
                    var fsRes = await fetch('https://formspree.io/f/' + FORMSPREE_ID, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
                        body: JSON.stringify(body)
                    });
                    var fsJson = {};
                    try { fsJson = await fsRes.json(); } catch (e) { fsJson = {}; }
                    window.LSForms.lastDebug = 'Formspree replied ' + fsRes.status + ': ' + clean(JSON.stringify(fsJson), 300);
                    if (fsRes.ok && fsJson.ok !== false) return { ok: true };
                    lastMessage = clean((fsJson.errors && fsJson.errors[0] && fsJson.errors[0].message) || fsJson.error || ('Formspree HTTP ' + fsRes.status), 300);
                } catch (err) {
                    lastMessage = clean(err && err.message, 300);
                }
                if (tryNo === 0) await wait(1500);
            }
        }
        body._captcha = 'false';
        body._template = 'table';
        for (var attempt = 0; attempt < 2; attempt++) {
            try {
                var response = await fetch('https://formsubmit.co/ajax/' + INBOX, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
                    body: JSON.stringify(body)
                });
                var result = {};
                try { result = await response.json(); } catch (e) { result = { message: 'HTTP ' + response.status }; }
                if (response.ok && (result.success === true || result.success === 'true')) return { ok: true };
                lastMessage = clean(result && result.message, 300);
                if (/activat/i.test(lastMessage)) window.LSForms.lastError = lastMessage;
                if (/activat/i.test(lastMessage)) return { ok: false, needsActivation: true, message: lastMessage };
            } catch (err) {
                lastMessage = clean(err && err.message, 300);
            }
            if (attempt === 0) await wait(1500);
        }
        window.LSForms.lastError = lastMessage;
        return { ok: false, message: lastMessage };
    }

    // Sends the same details to the Google script backup. Resolves true once the request goes out.
    async function sendBackup(fields) {
        if (!BACKUP_URL) return false;
        var body = {};
        Object.keys(fields).forEach(function (k) { if (fields[k] !== undefined && fields[k] !== null && fields[k] !== '') body[k] = String(fields[k]); });
        var tags = visitFields();
        Object.keys(tags).forEach(function (k) { if (!(k in body)) body[k] = tags[k]; });
        try {
            // text/plain with no-cors keeps the browser from blocking the request; the reply can't be read.
            await fetch(BACKUP_URL, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) });
            window.LSForms.backupDebug = 'Backup sent';
            return true;
        } catch (err) {
            window.LSForms.backupDebug = 'Backup failed: ' + clean(err && err.message, 200);
            return false;
        }
    }

    window.LSForms = {
        send: send,
        sendBackup: sendBackup,
        visitFields: visitFields,
        remember: function (text) { remember('clicks', text); }
    };
})();
