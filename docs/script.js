'use strict';

const $ = id => document.getElementById(id);
const number = new Intl.NumberFormat('pt-BR');
const format = value => number.format(value);
const units = (count, singular, plural) => `${format(count)} ${count === 1 ? singular : plural}`;

const SMALL_BOOK_LIMIT = 135000;
const WORD_LIMIT = 270000;
const DEMOS = {
    standard: [
        ['O Jardim da Manhã', 84320],
        ['Cartas de Abril', 106740],
        ['A Casa do Lago', 71280]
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
let realProfile = '0';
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

function evaluateQuota(selected, profile) {
    const limit = profile || 2;
    const singular = profile ? 'pedido' : 'vaga';
    const plural = profile ? 'pedidos' : 'vagas';
    const used = selected.reduce((total, entry) => {
        const { totalWords } = entry.result;
        return total + (profile ? getRequests(totalWords) : getSlots(totalWords));
    }, 0);
    const remaining = limit - used;
    const usage = { used, limit, singular, plural };
    if (selected.length === 0) {
        return { ...usage, state: 'neutral', title: 'Nenhum livro selecionado', message: 'Marque um livro da lista para conferir a cota.' };
    }

    const tooLong = selected.filter(entry => getSlots(entry.result.totalWords) === null).length;
    if (!profile && tooLong) {
        const description = tooLong === 1 ? 'Um livro passa de 270.000 palavras.' : `${format(tooLong)} livros passam de 270.000 palavras.`;
        return {
            ...usage, state: 'over', title: tooLong === 1 ? 'Livro acima do limite' : 'Livros acima do limite',
            message: `${description} Desmarque ${tooLong === 1 ? 'esse livro' : 'esses livros'} ou escolha um perfil de apoiador.`,
            hideMeter: true
        };
    }
    if (remaining < 0) {
        const excess = units(-remaining, singular, plural);
        let action = 'Desmarque livros na lista para liberar espaço.';
        if (!profile && selected.some(entry => getSlots(entry.result.totalWords) === 2)) {
            action = 'Para enviar um livro acima de 135.000 palavras, deixe só ele marcado.';
        } else if (!profile && remaining === -1) {
            action = 'Desmarque um livro abaixo para caber na cota.';
        }
        return { ...usage, state: 'over', title: 'Cota ultrapassada', message: `Excesso de ${excess}. ${action}` };
    }
    if (remaining === 0) {
        return {
            ...usage, state: 'full', title: 'Pode enviar · cota cheia',
            message: !profile && selected.length === 1
                ? 'Este livro sozinho ocupa as duas vagas do dia.'
                : `A seleção usa ${profile ? 'todos os pedidos' : 'as duas vagas do dia'}.`
        };
    }
    return {
        ...usage, state: 'ok', title: 'Pode enviar',
        message: profile
            ? `${remaining === 1 ? 'Sobra' : 'Sobram'} ${units(remaining, singular, plural)} na cota.`
            : 'Ainda cabe mais um livro de até 135.000 palavras.'
    };
}

function selectedBooks() {
    return entries.filter(entry => entry.result && entry.selected);
}

function getProfile() {
    return Number($('profile').value);
}

function updateSelection() {
    const selected = selectedBooks();
    const validCount = entries.filter(entry => entry.result).length;
    const words = selected.reduce((total, entry) => total + entry.result.totalWords, 0);
    const profile = getProfile();
    const quota = evaluateQuota(selected, profile);
    const { state, title, message, used, limit, plural } = quota;
    const counts = `${format(used)} de ${format(limit)}`;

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

    $('quota-result').dataset.state = state;
    $('status-icon').textContent = { neutral: '–', ok: '✓', full: '✓', over: '!' }[state];
    $('quota-status').textContent = title;
    $('quota-message').textContent = message;
    $('quota-graphic').hidden = Boolean(quota.hideMeter);
    $('meter-unit').textContent = profile ? 'Pedidos necessários' : 'Vagas necessárias';
    $('meter-count').textContent = counts;
    $('meter-over').hidden = used <= limit;
    $('meter-slots').replaceChildren(...Array.from({ length: limit }, (_, index) => {
        const slot = document.createElement('span');
        slot.className = index < used ? 'meter-slot filled' : 'meter-slot';
        return slot;
    }));
    $('quota-note').textContent = profile
        ? 'Considere também os pedidos que você já usou.'
        : 'Considere também as vagas que você já usou hoje.';
    $('quota-announcement').textContent = `${title}. ${message} ${quota.hideMeter ? '' : `${counts} ${plural}.`}`;

    for (const [index, entry] of entries.entries()) {
        if (entry.result) {
            const row = $('book-list').children[index];
            row.querySelector('.book-check input').checked = entry.selected;
            const value = profile ? getRequests(entry.result.totalWords) : getSlots(entry.result.totalWords);
            row.querySelector('.book-units').textContent = value === null
                ? 'Só para apoiadores'
                : profile ? units(value, 'pedido', 'pedidos') : units(value, 'vaga', 'vagas');
        }
    }
    updateReadingStats(selected);
    return quota;
}

function refreshAfterSelection() {
    const quota = updateSelection();
    const heading = $('quota-status').getBoundingClientRect();
    if (heading.top < 0 || heading.bottom > window.innerHeight) {
        const count = quota.hideMeter ? '' : ` · ${format(quota.used)} de ${format(quota.limit)} ${quota.plural}`;
        notify(`${quota.title}${count}`);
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
            <div class="book-count"><span class="book-words"></span><small class="book-units"></small></div>
        </div>`;
        const check = item.querySelector('.book-check input');
        check.addEventListener('change', () => {
            entry.selected = check.checked;
            refreshAfterSelection();
        });
        if (!demoCase) item.append(createBookDetails(entry, item));
        updateBookWords(entry, item);
        return item;
    }));
    updateFileNames();
    updateSelection();
}

function updateBookWords(entry, item) {
    item.querySelector('.book-words').textContent = units(entry.result.totalWords, 'palavra', 'palavras');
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
        updateBookWords(entry, item);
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
    $('profile').value = realProfile;
    $('demo-banner').hidden = true;
    $('extra-options').hidden = false;
    createBookList();
    showView('results', true);
}

function showDemo(key, save = false) {
    if (loading) return;
    demoCase = key;
    entries = DEMOS[key].map(([title, words]) => ({
        result: { bookTitle: title, totalWords: words, chapters: [] },
        selected: true
    }));
    $('upload-error').hidden = true;
    $('demo-banner').hidden = false;
    $('extra-options').hidden = true;
    $('demo-case').value = key;
    $('profile').value = key === 'standard' ? '0' : key === 'supporter' ? '8' : '16';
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
    $('rules').open = false;
    $('progress').value = 0;
    showView('processing');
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
    const quota = evaluateQuota(selected, getProfile());
    const profile = $('profile').selectedOptions[0].textContent;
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
        `${profile}: ${quota.title}${quota.hideMeter ? '' : ` (${quota.used} de ${quota.limit} ${quota.plural})`}`,
        quota.message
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
    $('rules').open = !$('rules').open;
    if ($('rules').open) {
        const summary = $('rules').querySelector('summary');
        summary.focus({ preventScroll: true });
        summary.scrollIntoView({ block: 'start' });
    }
});
$('choose-files').addEventListener('click', () => openPicker('new'));
$('add-files').addEventListener('click', () => openPicker(demoCase ? 'new' : 'append'));
$('file-input').addEventListener('change', event => {
    if (event.target.files.length) readFiles(event.target.files, fileMode === 'append');
});
$('try-demo').addEventListener('click', () => showDemo('standard', true));
$('demo-case').addEventListener('change', event => showDemo(event.target.value, true));
$('profile').addEventListener('change', event => {
    if (!demoCase) realProfile = event.target.value;
    updateSelection();
});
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
