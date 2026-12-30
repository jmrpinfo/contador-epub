'use strict';

const $ = id => document.getElementById(id);
const number = new Intl.NumberFormat('pt-BR');
const list = new Intl.ListFormat('pt-BR');
const format = value => number.format(value);
const units = (count, singular, plural) => `${format(count)} ${count === 1 ? singular : plural}`;

const SMALL_BOOK_LIMIT = 135000;
const WORD_LIMIT = 270000;
const FREE_SLOTS = 2;
const SUPPORTER_PLANS = [
    { name: 'Apoiador', limit: 8, icon: '⭐' },
    { name: 'Super Apoiador', limit: 10, icon: '🌟' },
    { name: 'Super Apoiador+', limit: 16, icon: '👑' }
];
const STATUS_ICONS = { neutral: '–', ok: '✓', full: '✓', warning: '!', over: '!' };
const DEMOS = {
    standard: [
        ['O Jardim da Manhã', 84320],
        ['Cartas de Abril', 106740],
        ['A Casa do Lago', 71280]
    ],
    mixed: [
        ['O Jardim da Manhã', 84320],
        ['Cartas de Abril', 186740],
        ['A Casa do Lago', 71280, false],
        ['A Última Estação', 312480, false],
        ['Sombras na Janela', 231660, false],
        ['Além da Serra', 572910, false]
    ],
    supporter: [
        ['O Jardim da Manhã', 768320],
        ['Cartas de Abril', 720740],
        ['A Casa do Lago', 671280]
    ],
    over: [
        ['O Jardim da Manhã', 1568320],
        ['Cartas de Abril', 1420740],
        ['A Casa do Lago', 1171280]
    ]
};

let entries = [];
let realEntries = [];
let demoCase = '';
let wpm = 250;
let loading = false;
let feedbackTimer;
let fileMode = 'new';

function getRequests(words) {
    return Math.ceil(words / WORD_LIMIT);
}

function getSlots(words) {
    if (words > WORD_LIMIT) return null;
    return words <= SMALL_BOOK_LIMIT ? 1 : 2;
}

function evaluateFreeQuota(selected) {
    const bookCount = selected.length;
    if (bookCount === 0) {
        return { used: 0, state: 'neutral', title: 'Nenhum livro selecionado', message: 'Marque um livro na lista para conferir a cota.' };
    }

    const bookSlots = selected.map(entry => getSlots(entry.result.totalWords));
    const greens = bookSlots.filter(slots => slots === 1).length;
    const oranges = bookSlots.filter(slots => slots === FREE_SLOTS).length;
    const reds = bookCount - greens - oranges;
    const used = greens + oranges * FREE_SLOTS;
    const tooManyBooks = bookCount > FREE_SLOTS;
    if (reds || used > FREE_SLOTS) {
        let title = tooManyBooks ? 'Cota ultrapassada' : 'Livro laranja ocupa as duas vagas';
        if (reds) {
            title = reds === 1
                ? '1 livro vermelho marcado, exclusivo para apoiadores'
                : `${format(reds)} livros vermelhos marcados, exclusivos para apoiadores`;
        }
        const guidance = getFreeQuotaGuidance(greens, oranges, reds);
        const context = tooManyBooks && !reds ? `Com ${format(bookCount)} livros, a seleção é só para apoiadores.` : '';
        return {
            used,
            state: reds || tooManyBooks ? 'over' : 'warning',
            title,
            message: [context, guidance.message].filter(Boolean).join(' '),
            tips: guidance.tips,
            hideMeter: reds > 0
        };
    }
    if (used === FREE_SLOTS) {
        return {
            used, state: 'ok', title: 'Pode enviar · cota cheia',
            message: bookCount === 1
                ? 'O livro laranja sozinho ocupa as duas vagas do dia.'
                : 'Os dois livros verdes ocupam as duas vagas do dia.'
        };
    }
    return { used, state: 'ok', title: 'Pode enviar', message: 'Ainda cabe mais um livro de até 135.000 palavras.' };
}

function describeBookRemovals(greens, oranges, reds) {
    return list.format([
        reds ? units(reds, 'livro vermelho', 'livros vermelhos') : '',
        greens ? units(greens, 'livro verde', 'livros verdes') : '',
        oranges ? units(oranges, 'livro laranja', 'livros laranjas') : ''
    ].filter(Boolean));
}

function getFreeQuotaGuidance(greens, oranges, reds) {
    const extraGreens = Math.max(0, greens - FREE_SLOTS);
    const extraOranges = Math.max(0, oranges - 1);
    if (greens && oranges) {
        return {
            message: reds ? `Desmarque ${describeBookRemovals(0, 0, reds)}. Depois, escolha:` : '',
            tips: [
                `Até 2 verdes: desmarque ${describeBookRemovals(extraGreens, oranges, 0)}.`,
                `1 laranja sozinho: desmarque ${describeBookRemovals(greens, extraOranges, 0)}.`
            ]
        };
    }
    return {
        message: `Desmarque ${describeBookRemovals(extraGreens, extraOranges, reds)} na lista abaixo.`,
        tips: ['Na cota cabem até 2 livros verdes ou 1 laranja sozinho.']
    };
}

function getPlanStatus(requests, limit, hasSelection) {
    const difference = limit - requests;
    if (!hasSelection) return { state: 'neutral', text: 'Sem seleção' };
    if (difference < 0) return { state: 'over', text: `Excesso de ${units(-difference, 'pedido', 'pedidos')}` };
    if (difference === 0) return { state: 'full', text: 'Cota cheia' };
    return { state: 'ok', text: difference === 1 ? 'Sobra 1' : `Sobram ${format(difference)}` };
}

function highlightQuotaColors(text) {
    return escapeHtml(text).replace(/\b(verde|laranja|vermelho)s?\b/gi, (word, color) => {
        const tier = color[0].toUpperCase() + color.slice(1).toLowerCase();
        return `<strong class="quota-tier" data-tier="${tier}">${word}</strong>`;
    });
}

function renderFreeQuota({ used, state, title, message, tips = [], hideMeter }) {
    $('quota-result').dataset.state = state;
    $('status-icon').textContent = STATUS_ICONS[state];
    $('quota-status').innerHTML = highlightQuotaColors(title);
    $('quota-message').innerHTML = highlightQuotaColors(message);
    $('quota-message').hidden = !message;
    $('quota-guidance').hidden = !tips.length;
    $('quota-guidance').innerHTML = tips.map(tip => `<li>${highlightQuotaColors(tip)}</li>`).join('');
    $('quota-graphic').hidden = Boolean(hideMeter);
    $('meter-count').textContent = hideMeter ? '' : `${format(used)} de ${FREE_SLOTS}`;
    $('meter-over').hidden = Boolean(hideMeter) || used <= FREE_SLOTS;
    $('meter-slots').replaceChildren(...Array.from({ length: FREE_SLOTS }, (_, index) => {
        const slot = document.createElement('span');
        const filled = index < used;
        slot.className = filled ? 'meter-slot filled' : 'meter-slot';
        slot.textContent = filled ? '✓' : 'Livre';
        return slot;
    }));
}

function renderSupporterPlans(requests, hasSelection) {
    $('request-total').textContent = units(requests, 'pedido', 'pedidos');
    $('plan-list').innerHTML = SUPPORTER_PLANS.map(({ name, limit, icon }) => {
        const { state, text } = getPlanStatus(requests, limit, hasSelection);
        const tickets = Array.from({ length: limit }, (_, index) =>
            `<span class="ticket${index < requests ? ' filled' : ''}"></span>`
        ).join('');
        return `<li class="plan-row" data-state="${state}">
            <h3><span class="plan-icon" aria-hidden="true">${icon}</span><span>${name}</span></h3>
            <span class="plan-status"><span aria-hidden="true">${STATUS_ICONS[state]}</span> ${text}</span>
            <div class="plan-meter">
                <div class="plan-tickets" aria-hidden="true">${tickets}${state === 'over' ? '<span class="ticket extra"></span>' : ''}</div>
                <span class="plan-count">${format(requests)} de ${limit}<span class="sr-only"> pedidos</span></span>
            </div>
        </li>`;
    }).join('');
}

function selectedBooks() {
    return entries.filter(entry => entry.result && entry.selected);
}

function updateSelection() {
    const selected = selectedBooks();
    const validCount = entries.filter(entry => entry.result).length;
    const words = selected.reduce((total, entry) => total + entry.result.totalWords, 0);
    const requests = selected.reduce((total, entry) => total + getRequests(entry.result.totalWords), 0);
    const quota = evaluateFreeQuota(selected);

    $('summary-words').textContent = format(words);
    $('summary-word-label').textContent = words === 1 ? 'palavra no total' : 'palavras no total';
    $('summary-books').textContent = `${units(selected.length, 'livro selecionado', 'livros selecionados')}`;
    $('copy-summary').disabled = selected.length === 0;
    $('export-list').disabled = selected.length === 0 && !entries.some(entry => entry.error);
    $('select-all-label').hidden = validCount < 2;
    $('select-all').checked = validCount > 0 && selected.length === validCount;
    $('select-all').indeterminate = selected.length > 0 && selected.length < validCount;
    const duplicates = entries.filter(entry => entry.duplicateOf);
    $('duplicates').hidden = duplicates.length === 0;
    $('duplicate-message').textContent = duplicates.length === 1
        ? 'Há 1 arquivo repetido na lista.'
        : `Há ${format(duplicates.length)} arquivos repetidos na lista.`;
    $('uncheck-duplicates').hidden = !duplicates.some(entry => entry.selected);

    renderFreeQuota(quota);
    renderSupporterPlans(requests, selected.length > 0);
    const count = quota.hideMeter ? '' : `${format(quota.used)} de ${FREE_SLOTS} vagas. `;
    const plans = SUPPORTER_PLANS.map(({ name, limit }) =>
        `${name}: ${getPlanStatus(requests, limit, selected.length > 0).text}.`
    );
    const guidance = [quota.message, ...(quota.tips || [])].filter(Boolean).join(' ');
    $('quota-announcement').textContent = `Não apoiador: ${quota.title}. ${guidance} ${count}Apoiadores: ${units(requests, 'pedido', 'pedidos')}. ${plans.join(' ')}`;

    for (const [index, entry] of entries.entries()) {
        if (entry.result) {
            $('book-list').children[index].querySelector('.book-check input').checked = entry.selected;
        }
    }
    updateReadingStats(selected);
    return { quota, requests };
}

function refreshAfterSelection() {
    const { quota, requests } = updateSelection();
    const heading = $('quota-status').getBoundingClientRect();
    if (heading.top < 0 || heading.bottom > window.innerHeight) {
        notify(`Não apoiador: ${quota.title} · ${units(requests, 'pedido', 'pedidos')} para apoiadores.`);
    }
}

function duration(words) {
    const minutes = Math.ceil(words / wpm);
    const hours = Math.floor(minutes / 60);
    return hours ? `${hours} h ${minutes % 60} min` : `${minutes} min`;
}

function updateReadingStats(selected = selectedBooks()) {
    const words = selected.reduce((total, entry) => total + entry.result.totalWords, 0);
    const chapters = selected.reduce((total, entry) => total + entry.result.chapters.length, 0);
    const pages = words ? Math.max(1, Math.round(words / 275)) : 0;
    $('more-stats').textContent = `${units(chapters, 'capítulo', 'capítulos')} · cerca de ${units(pages, 'página', 'páginas')} · estimativa de leitura de ${duration(words)}`;
}

function bookName(entry) {
    return entry.result.bookTitle || entry.result.fileName;
}

function friendlyError(error) {
    if (error.code === 'EPUB_DRM') return 'Este EPUB tem proteção de leitura. As palavras não puderam ser contadas.';
    return 'Não foi possível ler este EPUB. Confira se o arquivo abre no seu leitor de livros.';
}

function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, character => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[character]);
}

function detectDuplicates(list) {
    const originals = [];
    for (const entry of list) {
        if (!entry.base) continue;
        entry.duplicateOf = originals.find(other => EPubParser.matchDuplicateResults(entry.base, other.base));
        if (!entry.duplicateOf) originals.push(entry);
    }
}

function createBookList() {
    $('book-list').replaceChildren(...entries.map(entry => {
        const item = document.createElement('li');
        item.className = 'book-item';
        if (entry.error) {
            item.innerHTML = `<div class="book-row"><span class="book-check" aria-hidden="true">!</span>
                <div class="book-name">${escapeHtml(entry.fileName)}
                    <p class="book-meta book-error">${friendlyError(entry.error)}</p>
                </div></div>`;
            return item;
        }

        const title = bookName(entry);
        const author = entry.result.bookAuthor;
        item.innerHTML = `<div class="book-row">
            <label class="book-check"><input type="checkbox" aria-label="Incluir ${escapeHtml(title)} na cota"></label>
            <div>
                <div class="book-name">${escapeHtml(title)}</div>
                ${author ? `<p class="book-meta">${escapeHtml(author)}</p>` : ''}
                ${entry.duplicateOf ? '<p class="book-meta book-duplicate">Arquivo repetido</p>' : ''}
                <p class="book-meta file-name" hidden>${escapeHtml(entry.result.fileName)}</p>
            </div>
            <div class="book-count">
                <span class="book-words"></span>
                <small class="book-units">
                    <span class="book-tier tier-label"></span><span class="book-slots"></span><span class="book-requests"></span>
                </small>
            </div>
        </div>`;
        const check = item.querySelector('.book-check input');
        check.addEventListener('change', () => {
            entry.selected = check.checked;
            refreshAfterSelection();
        });
        if (!demoCase) item.append(createBookDetails(entry, item));
        updateBookStats(entry, item);
        return item;
    }));
    updateFileNames();
    updateSelection();
}

function updateBookStats(entry, item) {
    const words = entry.result.totalWords;
    const slots = getSlots(words);
    const tier = slots === null ? 'Vermelho' : slots === FREE_SLOTS ? 'Laranja' : 'Verde';
    item.querySelector('.book-words').textContent = units(words, 'palavra', 'palavras');
    item.querySelector('.book-count').dataset.tier = tier;
    item.querySelector('.book-tier').textContent = tier;
    item.querySelector('.book-slots').textContent = slots === null ? 'Só para apoiadores' : units(slots, 'vaga', 'vagas');
    item.querySelector('.book-requests').textContent = units(getRequests(words), 'pedido', 'pedidos');
}

function createBookDetails(entry, item) {
    const details = document.createElement('details');
    details.className = 'book-details';
    details.innerHTML = `<summary>Ver capítulos<span class="sr-only"> de ${escapeHtml(bookName(entry))}</span></summary>
        <div class="details-body">
            <div class="detail-controls">
                <label class="check-label"><input class="running" type="checkbox"> Mostrar totais acumulados</label>
                <label class="check-label" ${entry.base.tocAvailable && entry.base.hasNonTocItems ? '' : 'hidden'}><input class="extras" type="checkbox"> Incluir trechos fora do sumário</label>
                <button class="button button-outline button-small" type="button">Baixar capítulos em CSV</button>
            </div>
            <table class="chapter-table">
                <thead><tr><th scope="col">Capítulo</th><th class="chapter-count" scope="col">Palavras</th><th scope="col">% do total</th></tr></thead>
                <tbody></tbody>
            </table>
        </div>`;
    const extras = details.querySelector('.extras');
    const running = details.querySelector('.running');
    extras.checked = entry.includeExtras;
    running.checked = entry.running;
    details.open = Boolean(entry.detailsOpen);
    details.addEventListener('toggle', () => {
        entry.detailsOpen = details.open;
        if (details.open) renderChapters(details, entry);
    });
    running.addEventListener('change', () => {
        entry.running = running.checked;
        renderChapters(details, entry);
    });
    extras.addEventListener('change', () => {
        entry.includeExtras = extras.checked;
        updateCountSource(entry);
        updateBookStats(entry, item);
        renderChapters(details, entry);
        updateSelection();
    });
    details.querySelector('button').addEventListener('click', () => exportChapters(entry));
    if (details.open) renderChapters(details, entry);
    return details;
}

function updateCountSource(entry) {
    const source = entry.base;
    entry.result = entry.includeExtras
        ? { ...source, chapters: source.chaptersAll, totalWords: source.totalWordsAll }
        : source;
}

function renderChapters(details, entry) {
    const { chapters, totalWords } = entry.result;
    let runningTotal = 0;
    details.querySelector('.chapter-count').textContent = entry.running ? 'Acumulado' : 'Palavras';
    details.querySelector('tbody').innerHTML = chapters.map(chapter => {
        runningTotal += chapter.wordCount;
        const count = entry.running ? runningTotal : chapter.wordCount;
        const percentage = totalWords ? count / totalWords * 100 : 0;
        return `<tr><td>${escapeHtml(chapter.title)}</td><td>${format(count)}</td><td>${percentage.toFixed(1).replace('.', ',')}%</td></tr>`;
    }).join('') || '<tr><td colspan="3">Nenhum capítulo com texto foi encontrado.</td></tr>';
}

function updateFileNames() {
    for (const name of $('book-list').querySelectorAll('.file-name')) {
        name.hidden = demoCase !== '' || !$('show-filenames').checked;
    }
    $('show-filenames-label').hidden = demoCase !== '';
}

function showView(view, focus = false) {
    for (const id of ['home', 'results', 'processing']) $(id).hidden = view !== id;
    if (focus) {
        $(view === 'home' ? 'home-title' : 'result-title').focus({ preventScroll: true });
        window.scrollTo(0, 0);
    }
}

function recordLocation(view, example = '', replace = false) {
    const url = new URL(location.href);
    if (example) url.searchParams.set('exemplo', example);
    else url.searchParams.delete('exemplo');
    history[replace ? 'replaceState' : 'pushState']({ view }, '', url);
}

function showLive() {
    demoCase = '';
    entries = realEntries;
    $('demo-banner').hidden = true;
    $('extra-options').hidden = false;
    createBookList();
    showView('results', true);
}

function showDemo(key, save = false) {
    if (loading) return;
    demoCase = key;
    entries = DEMOS[key].map(([title, words, selected = true]) => ({
        result: { bookTitle: title, totalWords: words, chapters: [] },
        selected
    }));
    $('upload-error').hidden = true;
    $('demo-banner').hidden = false;
    $('extra-options').hidden = true;
    $('demo-case').value = key;
    if (save) recordLocation('demo', key, history.state?.view === 'demo');
    createBookList();
    showView('results', save && !document.activeElement?.matches('#demo-case'));
}

function goHome() {
    if (loading) return;
    $('upload-error').hidden = true;
    if (history.state?.view !== 'home') recordLocation('home');
    showView('home', true);
}

function openPicker(mode) {
    fileMode = mode;
    $('file-input').value = '';
    $('file-input').click();
}

async function readFiles(files, append = false) {
    if (loading) return;
    const epubs = Array.from(files).filter(file => file.type === 'application/epub+zip' || /\.epub$/i.test(file.name));
    if (epubs.length === 0) {
        showUploadError('Escolha um arquivo com a extensão .epub.');
        return;
    }
    loading = true;
    $('upload-error').hidden = true;
    $('progress').value = 0;
    showView('processing');
    $('processing').scrollIntoView({ block: 'nearest' });
    const next = append ? [...realEntries] : [];
    for (const [index, file] of epubs.entries()) {
        $('processing-text').textContent = `Lendo ${index + 1} de ${epubs.length}: ${file.name}`;
        try {
            const parser = new EPubParser();
            await parser.parse(file, progress => {
                $('progress').value = (index * 100 + progress) / epubs.length;
            });
            const base = parser.results;
            const includeExtras = !base.tocAvailable || (base.uniqueTocEntries < 3 && base.spineItemCount >= 5);
            const entry = { base, includeExtras, selected: true };
            updateCountSource(entry);
            next.push(entry);
        } catch (error) {
            next.push({ error, fileName: file.name });
        }
    }
    loading = false;

    if (next.length === 1 && next[0].error && !append) {
        showView('home', true);
        showUploadError(friendlyError(next[0].error));
        return;
    }

    realEntries = next;
    detectDuplicates(realEntries);
    recordLocation('live', '', history.state?.view === 'live');
    showLive();
    if (epubs.length < files.length) notify('Foram analisados apenas os arquivos EPUB da seleção.');
}

function showUploadError(message) {
    $('upload-error').textContent = message;
    $('upload-error').hidden = false;
    $('upload-error').scrollIntoView({ block: 'nearest' });
}

function notify(message) {
    clearTimeout(feedbackTimer);
    $('feedback').textContent = message;
    $('feedback').hidden = false;
    feedbackTimer = setTimeout(() => { $('feedback').hidden = true; }, 4500);
}

async function copySummary() {
    const selected = selectedBooks();
    const quota = evaluateFreeQuota(selected);
    const requests = selected.reduce((sum, entry) => sum + getRequests(entry.result.totalWords), 0);
    const total = selected.reduce((sum, entry) => sum + entry.result.totalWords, 0);
    const records = selected.map(entry => {
        const words = entry.result.totalWords;
        const count = units(getRequests(words), 'pedido', 'pedidos');
        const duplicate = entry.duplicateOf ? ' · arquivo repetido' : '';
        return `• ${bookName(entry)}: ${units(words, 'palavra', 'palavras')} · ${count} de apoiador${duplicate}`;
    });
    const text = [
        demoCase ? 'M Traduções · Exemplo interativo' : 'M Traduções · Contagem EPUB',
        ...records,
        `Total: ${units(total, 'palavra', 'palavras')}`,
        `Não apoiador: ${quota.title}${quota.hideMeter ? '' : ` (${format(quota.used)} de ${FREE_SLOTS} vagas)`}`,
        ...[quota.message, ...(quota.tips || [])].filter(Boolean),
        `Apoiadores: ${units(requests, 'pedido', 'pedidos')} na seleção`,
        ...SUPPORTER_PLANS.map(({ name, limit }) =>
            `${name}: ${format(requests)} de ${limit} · ${getPlanStatus(requests, limit, selected.length > 0).text}`
        )
    ].join('\n');
    try {
        await navigator.clipboard.writeText(text);
        notify('Resumo copiado.');
    } catch {
        notify('Não foi possível copiar. Verifique a permissão da área de transferência.');
    }
}

function downloadCsv(filename, rows) {
    const csv = rows.map(row => row.map(value => {
        const text = String(value);
        const safe = typeof value === 'string' && /^[\s]*[=+@-]/.test(text) ? "'" + text : text;
        return '"' + safe.replace(/"/g, '""') + '"';
    }).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportList() {
    const rows = [['Arquivo', 'Título', 'Autor', 'Palavras', 'Pedidos (Apoiador)', 'Capítulos', 'Tempo de leitura (min)', 'Repetido']];
    let totalWords = 0;
    let totalRequests = 0;
    let totalChapters = 0;
    for (const entry of entries) {
        if (entry.error) {
            rows.push([entry.fileName, '', '', 'ERRO', '', friendlyError(entry.error), '', '']);
        } else if (entry.selected) {
            const r = entry.result;
            const requests = getRequests(r.totalWords);
            totalWords += r.totalWords;
            totalRequests += requests;
            totalChapters += r.chapters.length;
            rows.push([
                r.fileName || '', bookName(entry), r.bookAuthor || '', r.totalWords,
                requests, r.chapters.length, Math.ceil(r.totalWords / wpm), entry.duplicateOf ? 'Sim' : 'Não'
            ]);
        }
    }
    rows.push(['Total', '', '', totalWords, totalRequests, totalChapters, Math.ceil(totalWords / wpm), '']);
    downloadCsv(demoCase ? 'exemplo-contagem-epub.csv' : 'contagem-epub.csv', rows);
}

function exportChapters(entry) {
    const chapters = entry.base.chaptersAll;
    const filename = bookName(entry).replace(/[<>:"/\\|?*]/g, '_');
    downloadCsv(`${filename}.csv`, [
        ['Capítulo', 'Palavras', 'No sumário'],
        ...chapters.map(ch => [ch.title, ch.wordCount, ch.inToc ? 'Sim' : 'Não']),
        ['Total', chapters.reduce((sum, ch) => sum + ch.wordCount, 0), '']
    ]);
}

$('brand-home').addEventListener('click', goHome);
$('start-over').addEventListener('click', goHome);
$('open-help').addEventListener('click', () => {
    $('rules-title').focus({ preventScroll: true });
    $('rules').scrollIntoView({ block: 'start' });
});
$('choose-files').addEventListener('click', () => openPicker('new'));
$('add-files').addEventListener('click', () => openPicker(demoCase ? 'new' : 'append'));
$('file-input').addEventListener('change', event => {
    if (event.target.files.length) readFiles(event.target.files, fileMode === 'append');
});
$('try-demo').addEventListener('click', () => showDemo('mixed', true));
$('demo-case').addEventListener('change', event => showDemo(event.target.value, true));
$('select-all').addEventListener('change', event => {
    for (const entry of entries) if (entry.result) entry.selected = event.target.checked;
    refreshAfterSelection();
});
$('uncheck-duplicates').addEventListener('click', () => {
    for (const entry of entries) if (entry.duplicateOf) entry.selected = false;
    refreshAfterSelection();
    $('select-all').focus();
});
$('show-filenames').addEventListener('change', updateFileNames);
$('reading-form').addEventListener('submit', event => {
    event.preventDefault();
    wpm = $('reading-speed').valueAsNumber;
    updateReadingStats();
});
$('copy-summary').addEventListener('click', copySummary);
$('export-list').addEventListener('click', exportList);

$('try-real').addEventListener('click', async () => {
    if (loading || $('try-real').disabled) return;
    $('try-real').disabled = true;
    try {
        const response = await fetch('example/The Bat (1920).epub');
        if (!response.ok) throw new Error('Arquivo de exemplo indisponível');
        const file = new File([await response.blob()], 'The Bat (1920).epub', { type: 'application/epub+zip' });
        await readFiles([file]);
    } catch {
        showUploadError('O livro de exemplo não abriu. Tente novamente ou escolha um EPUB do seu dispositivo.');
    } finally {
        $('try-real').disabled = false;
    }
});

const dropZone = $('drop-zone');
dropZone.addEventListener('dragover', event => {
    event.preventDefault();
    dropZone.classList.add('is-dragging');
});
dropZone.addEventListener('dragleave', event => {
    if (!dropZone.contains(event.relatedTarget)) dropZone.classList.remove('is-dragging');
});
dropZone.addEventListener('drop', event => {
    event.preventDefault();
    dropZone.classList.remove('is-dragging');
    readFiles(event.dataTransfer.files);
});

function restoreView() {
    const key = new URL(location.href).searchParams.get('exemplo');
    if (Object.hasOwn(DEMOS, key)) {
        showDemo(key);
    } else if (history.state?.view === 'live' && realEntries.length) {
        showLive();
    } else {
        showView('home');
    }
}
window.addEventListener('popstate', () => {
    if (!loading) restoreView();
});
if (!history.state) {
    const key = new URL(location.href).searchParams.get('exemplo');
    if (Object.hasOwn(DEMOS, key)) recordLocation('demo', key, true);
    else recordLocation('home', '', true);
}
restoreView();
