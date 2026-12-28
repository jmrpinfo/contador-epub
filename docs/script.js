document.addEventListener('DOMContentLoaded', () => {
    const dropZone = document.getElementById('drop-zone');
    const fileInput = document.getElementById('file-input');
    const addMoreInput = document.getElementById('add-more-input');
    const uploadSection = document.getElementById('upload-section');
    const processingSection = document.getElementById('processing-section');
    const resultsSection = document.getElementById('results-section');
    const librarySection = document.getElementById('library-section');
    const libraryBody = document.getElementById('library-body');
    const libraryBackLink = document.getElementById('library-back-link');
    const libraryCsvBtn = document.getElementById('library-csv-btn');
    const libraryAddBtn = document.getElementById('library-add-btn');
    const libraryCopyBtn = document.getElementById('library-copy-btn');
    const librarySelectAll = document.getElementById('library-select-all');
    const libraryFilenamesToggle = document.getElementById('library-filenames-toggle');
    const libraryDuplicateAlert = document.getElementById('library-duplicate-alert');
    const libraryDuplicateText = document.getElementById('library-duplicate-text');
    const libraryUncheckDuplicatesBtn = document.getElementById('library-uncheck-duplicates-btn');
    const detailCsvBtn = document.getElementById('detail-csv-btn');
    const detailAddBtn = document.getElementById('detail-add-btn');
    const detailCopyBtn = document.getElementById('detail-copy-btn');
    const detailDuplicateBadge = document.getElementById('detail-duplicate-badge');
    const progressBar = document.getElementById('progress-bar');
    const statusText = document.getElementById('status-text');
    const resultsBody = document.getElementById('results-body');
    const resetBtn = document.getElementById('reset-btn');
    const backLink = document.getElementById('back-link');
    const runningToggle = document.getElementById('running-toggle');
    const extrasToggleWrapper = document.getElementById('extras-toggle-wrapper');
    const extrasToggle = document.getElementById('extras-toggle');
    const countHeader = document.getElementById('count-header');
    const readingTimeEl = document.getElementById('reading-time');
    const readingTimeLabel = document.getElementById('reading-time-label');
    const wpmControl = document.getElementById('wpm-control');
    const wpmInput = document.getElementById('wpm-input');
    const wpmApply = document.getElementById('wpm-apply');
    const toastEl = document.getElementById('toast');
    const toastTitleEl = document.getElementById('toast-title');
    const toastBodyEl = document.getElementById('toast-body');

    // library: [{ file, results?, error?, selected: true }, ...] — populated by handleFiles,
    // survives library ⇄ detail navigation so back-button restores the table.
    let library = [];
    let baseResults = null;
    let currentResults = null;
    let cameFromLibrary = false;
    let wpm = 250;
    let showRunningTotals = false;
    let includeExtras = false;
    let showLibraryFilenames = false;
    let toastTimer = null;

    const WORD_TIER_GREEN_MAX = 135000;
    const WORD_TIER_ORANGE_MAX = 270000;
    const SUPPORTER_REQUEST_WORD_LIMIT = 270000;
    const WORDS_PER_PAGE = 275;
    const WORD_TIER_CLASSES = ['word-tier-green', 'word-tier-orange', 'word-tier-red'];
    const BORDER_TIER_CLASSES = ['border-tier-green', 'border-tier-orange', 'border-tier-red'];

    function getWordTier(words) {
        if (words <= WORD_TIER_GREEN_MAX) {
            return {
                className: 'word-tier-green',
                borderClass: 'border-tier-green',
                pillClass: 'tier-pill-green',
                name: 'Verde',
                range: '≤ 135K',
                shortLabel: 'Até 135K',
                label: 'Até 135K palavras',
                dot: '🟢'
            };
        }
        if (words <= WORD_TIER_ORANGE_MAX) {
            return {
                className: 'word-tier-orange',
                borderClass: 'border-tier-orange',
                pillClass: 'tier-pill-orange',
                name: 'Laranja',
                range: '135K–270K',
                shortLabel: '135K a 270K',
                label: 'De 135K a 270K palavras',
                dot: '🟠'
            };
        }
        return {
            className: 'word-tier-red',
            borderClass: 'border-tier-red',
            pillClass: 'tier-pill-red',
            name: 'Vermelho',
            range: '+270K',
            shortLabel: 'Acima de 270K',
            label: 'Acima de 270K palavras',
            dot: '🔴'
        };
    }

    function applyWordTierClass(el, words) {
        el.classList.remove(...WORD_TIER_CLASSES);
        const tier = getWordTier(words);
        el.classList.add(tier.className);
        return tier;
    }

    function setTierClass(el, className) {
        el.classList.remove(...WORD_TIER_CLASSES);
        if (className) el.classList.add(className);
    }

    function setBorderTierClass(el, borderClass) {
        el.classList.remove(...BORDER_TIER_CLASSES);
        if (borderClass) el.classList.add(borderClass);
    }

    function getSupporterRequests(words) {
        if (!Number.isFinite(words) || words <= 0) return 0;
        return Math.ceil(words / SUPPORTER_REQUEST_WORD_LIMIT);
    }

    function formatSupporterRequests(count) {
        return `${count.toLocaleString('pt-BR')} ${count === 1 ? 'pedido' : 'pedidos'}`;
    }

    function estimatePages(words) {
        if (!Number.isFinite(words) || words <= 0) return 0;
        return Math.max(1, Math.round(words / WORDS_PER_PAGE));
    }

    function evaluateNonSupporter(wordList) {
        const greens = wordList.filter(w => w <= WORD_TIER_GREEN_MAX);
        const oranges = wordList.filter(w => w > WORD_TIER_GREEN_MAX && w <= WORD_TIER_ORANGE_MAX);
        const reds = wordList.filter(w => w > WORD_TIER_ORANGE_MAX);

        if (wordList.length === 0) {
            return { val: '0 / 2', sub: 'até 2 verdes ou 1 laranja', colorClass: '', borderClass: '' };
        }
        if (reds.length > 0) {
            return { val: 'Só Apoiador', sub: 'livro acima de 270K', colorClass: 'word-tier-red', borderClass: 'border-tier-red' };
        }
        if (oranges.length > 1 || (oranges.length === 1 && greens.length > 0)) {
            return { val: 'Excede', sub: '1 laranja já ocupa tudo', colorClass: 'word-tier-red', borderClass: 'border-tier-red' };
        }
        if (oranges.length === 1) {
            return { val: '2 / 2', sub: 'Permitido · 1 laranja (cota cheia)', colorClass: 'word-tier-orange', borderClass: 'border-tier-orange' };
        }
        if (greens.length === 2) {
            return { val: '2 / 2', sub: 'Permitido · 2 verdes (cota cheia)', colorClass: 'word-tier-green', borderClass: 'border-tier-green' };
        }
        return { val: '1 / 2', sub: 'Permitido · cabe +1 verde (≤135K)', colorClass: 'word-tier-green', borderClass: 'border-tier-green' };
    }

    function renderVerdictPanel(prefix, books) {
        const grid = document.getElementById(`${prefix}-verdict-grid`);
        const nonSupCard = document.getElementById(`${prefix}-non-supporter-card`);
        const pillEl = document.getElementById(`${prefix}-nonsup-pill`);
        const slotLabelEl = document.getElementById(`${prefix}-nonsup-slot-label`);
        const slotsEl = document.getElementById(`${prefix}-nonsup-slots`);
        const nonSupExplainEl = document.getElementById(`${prefix}-nonsup-explain`);
        const ticketsEl = document.getElementById(`${prefix}-sup-tickets`);
        const supExplainEl = document.getElementById(`${prefix}-sup-explain`);
        const supModeNoteEl = document.getElementById(`${prefix}-sup-mode-note`);

        const totalReq = books.reduce((sum, b) => sum + getSupporterRequests(b.words), 0);
        const greens = books.filter(b => b.words <= WORD_TIER_GREEN_MAX);
        const oranges = books.filter(b => b.words > WORD_TIER_GREEN_MAX && b.words <= WORD_TIER_ORANGE_MAX);
        const reds = books.filter(b => b.words > WORD_TIER_ORANGE_MAX);

        // Always keep both cards visible so Non-Supporters clearly see when quota is exceeded
        nonSupCard.classList.remove('hidden');
        grid.classList.add('verdict-grid-2');
        grid.classList.remove('verdict-grid-1');

        pillEl.className = 'verdict-pill';
        setBorderTierClass(nonSupCard, '');

        let nonSupAllowed = true;

        if (books.length === 0) {
            pillEl.textContent = '0 / 2 VAGAS';
            slotLabelEl.textContent = '0 de 2 usadas';
            slotsEl.className = 'slots-grid slots-grid-2';
            slotsEl.innerHTML = `
                <div class="slot-bar slot-bar-empty">⬜ Vaga 1 livre</div>
                <div class="slot-bar slot-bar-empty">⬜ Vaga 2 livre</div>
            `;
            nonSupExplainEl.innerHTML = 'Marque um livro na lista abaixo para ver se cabe na cota de <strong>Não Apoiador</strong>.';
        } else if (
            books.length >= 3 ||
            reds.length > 0 ||
            oranges.length > 1 ||
            (oranges.length === 1 && greens.length > 0)
        ) {
            nonSupAllowed = false;
            setBorderTierClass(nonSupCard, 'border-tier-red');
            pillEl.classList.add('verdict-pill-red');

            const onlyReds = reds.length === books.length;
            const extraBooks = Math.max(0, books.length - 2);

            if (onlyReds) {
                pillEl.textContent = '🚫 SÓ APOIADOR';
                slotLabelEl.textContent = reds.length === 1 ? 'Livro vermelho (+270K)' : `${reds.length} livros vermelhos`;
            } else if (books.length >= 3) {
                pillEl.textContent = '🚫 EXCEDE · SÓ APOIADOR';
                slotLabelEl.textContent = `${books.length} livros (máx. 2)`;
            } else if (reds.length > 0) {
                pillEl.textContent = '🚫 SÓ APOIADOR';
                slotLabelEl.textContent = 'Contém livro vermelho';
            } else {
                pillEl.textContent = '🚫 EXCEDE A COTA';
                slotLabelEl.textContent = 'Excedeu em +1 livro';
            }

            const bars = [];
            if (books.length >= 3 && !onlyReds) {
                bars.push(
                    `<div class="slot-bar slot-bar-red">🚫 ${books.length} livros marcados — excedeu em +${extraBooks} ${extraBooks === 1 ? 'livro' : 'livros'} o limite</div>`
                );
            }
            if (reds.length > 0) {
                const redMsg = reds.length === 1
                    ? '1 livro vermelho (+270K) — só Apoiadores podem enviar'
                    : `${reds.length} livros vermelhos (+270K) — só Apoiadores podem enviar`;
                bars.push(`<div class="slot-bar slot-bar-red">🔴 ${redMsg}</div>`);
            }
            if (oranges.length > 0) {
                const orangeMsg = oranges.length === 1
                    ? '1 livro laranja na lista — sozinho já gasta toda a cota do dia'
                    : `${oranges.length} livros laranjas na lista — 1 sozinho já gasta toda a cota do dia`;
                bars.push(`<div class="slot-bar slot-bar-orange">🟠 ${orangeMsg}</div>`);
            }

            slotsEl.className = 'slots-grid slots-grid-1';
            slotsEl.innerHTML = bars.join('');

            const reasons = [];
            if (books.length >= 3) {
                reasons.push(
                    `• <strong>Quantidade:</strong> Não Apoiador pode mandar no máximo <strong class="word-tier-green">2 verdes</strong> ou <strong class="word-tier-orange">1 laranja</strong>.`
                );
            }
            if (reds.length > 0) {
                reasons.push(
                    `• <strong class="word-tier-red">🔴 Vermelho (+270K):</strong> exclusivo para <strong>Apoiadores</strong>.`
                );
            }
            if (oranges.length > 0) {
                reasons.push(
                    `• <strong class="word-tier-orange">🟠 Laranja (135K–270K):</strong> <strong class="word-tier-orange">1 livro laranja</strong> ocupa <strong>as 2 vagas do dia</strong> (não pode mandar outro junto).`
                );
            }

            nonSupExplainEl.innerHTML = `
                <strong class="word-tier-red">Não permitido para Não Apoiador:</strong>
                <ul class="verdict-reasons">${reasons.map(r => `<li>${r}</li>`).join('')}</ul>
                <span class="verdict-closing">👉 Envio liberado apenas para Apoiadores.</span>
            `;
        } else if (oranges.length === 1) {
            setBorderTierClass(nonSupCard, 'border-tier-orange');
            pillEl.classList.add('verdict-pill-orange');
            pillEl.textContent = '✅ PODE ENVIAR · COTA CHEIA';
            slotLabelEl.textContent = '2 de 2 usadas (1 laranja)';
            slotsEl.className = 'slots-grid slots-grid-1';
            slotsEl.innerHTML = `
                <div class="slot-bar slot-bar-orange">🟠 1 livro laranja ocupa as 2 vagas do dia (cota completa)</div>
            `;
            nonSupExplainEl.innerHTML = '<strong class="word-tier-orange">Pode enviar!</strong> Como é <strong class="word-tier-orange">laranja</strong> (135K a 270K), este livro sozinho já usa <strong>toda a sua cota do dia</strong> — não dá para mandar outro livro junto.';
        } else if (greens.length === 2) {
            setBorderTierClass(nonSupCard, 'border-tier-green');
            pillEl.classList.add('verdict-pill-green');
            pillEl.textContent = '✅ PODE ENVIAR · COTA CHEIA';
            slotLabelEl.textContent = '2 de 2 usadas';
            slotsEl.className = 'slots-grid slots-grid-2';
            slotsEl.innerHTML = `
                <div class="slot-bar slot-bar-green">🟢 Vaga 1 usada</div>
                <div class="slot-bar slot-bar-green">🟢 Vaga 2 usada</div>
            `;
            nonSupExplainEl.innerHTML = '<strong class="word-tier-green">Pode enviar!</strong> Sua cota do dia está <strong>completa</strong> (<strong class="word-tier-green">2 de 2 livros verdes</strong>).';
        } else {
            setBorderTierClass(nonSupCard, 'border-tier-green');
            pillEl.classList.add('verdict-pill-green');
            pillEl.textContent = '✅ PODE ENVIAR';
            slotLabelEl.textContent = '1 de 2 usadas';
            slotsEl.className = 'slots-grid slots-grid-2';
            slotsEl.innerHTML = `
                <div class="slot-bar slot-bar-green">🟢 Vaga 1 usada</div>
                <div class="slot-bar slot-bar-free">➕ Vaga 2 livre (≤135K)</div>
            `;
            nonSupExplainEl.innerHTML = '<strong class="word-tier-green">Pode enviar!</strong> Você ainda pode mandar <strong class="word-tier-green">+1 livro verde</strong> (até 135K palavras) hoje.';
        }

        if (!nonSupAllowed) {
            supModeNoteEl.textContent = 'Exclusivo para Apoiador';
            supModeNoteEl.classList.remove('hidden');
        } else {
            supModeNoteEl.classList.add('hidden');
        }

        // Supporter 3-tier status (Apoiador 8 / Super Apoiador 10 / Super Apoiador+ 16)
        const SUPPORTER_TIERS = [
            { icon: '⭐', name: 'Apoiador', limit: 8 },
            { icon: '🌟', name: 'Super Apoiador', limit: 10 },
            { icon: '👑', name: 'Super Apoiador+', limit: 16 }
        ];

        const supCard = document.getElementById(`${prefix}-supporter-card`);
        const supPillEl = document.getElementById(`${prefix}-sup-pill`);
        const supTiersEl = document.getElementById(`${prefix}-sup-tiers`);

        setBorderTierClass(supCard, totalReq > 16 ? 'border-tier-red' : '');
        supPillEl.className = 'verdict-pill';

        if (totalReq === 0) {
            supPillEl.classList.add('verdict-pill-blue');
            supPillEl.textContent = '0 PEDIDOS';
        } else if (totalReq <= 8) {
            supPillEl.classList.add('verdict-pill-green');
            supPillEl.textContent = '⭐ APOIADOR';
        } else if (totalReq <= 10) {
            supPillEl.classList.add('verdict-pill-green');
            supPillEl.textContent = '🌟 SUPER APOIADOR';
        } else if (totalReq <= 16) {
            supPillEl.classList.add('verdict-pill-green');
            supPillEl.textContent = '👑 SUPER APOIADOR+';
        } else {
            supPillEl.classList.add('verdict-pill-red');
            supPillEl.textContent = '🚫 EXCEDE TODOS';
        }

        // Supporter ticket chips
        if (totalReq === 0) {
            ticketsEl.innerHTML = '<span class="stats-muted">Nenhum selecionado</span>';
        } else if (totalReq <= 8) {
            ticketsEl.innerHTML = Array.from({ length: totalReq }, () => '<span class="ticket-chip" aria-hidden="true">🎫</span>').join('');
        } else {
            ticketsEl.innerHTML = `<span class="ticket-chip-count">🎫 × ${totalReq.toLocaleString('pt-BR')}</span>`;
        }

        // Render 3 tier tiles
        supTiersEl.innerHTML = SUPPORTER_TIERS.map(t => {
            if (totalReq === 0) {
                return `
                    <div class="sup-tier-tile">
                        <span class="sup-tier-name">${t.icon} ${t.name}</span>
                        <span class="sup-tier-limit">até ${t.limit} pedidos</span>
                        <span class="sup-tier-status stats-muted">0 / ${t.limit}</span>
                    </div>
                `;
            }
            if (totalReq < t.limit) {
                const left = t.limit - totalReq;
                return `
                    <div class="sup-tier-tile sup-tier-ok">
                        <span class="sup-tier-name">${t.icon} ${t.name}</span>
                        <span class="sup-tier-limit">${totalReq} / ${t.limit} pedidos</span>
                        <span class="sup-tier-status">✅ ${left === 1 ? 'sobra 1' : `sobram ${left}`}</span>
                    </div>
                `;
            }
            if (totalReq === t.limit) {
                return `
                    <div class="sup-tier-tile sup-tier-full">
                        <span class="sup-tier-name">${t.icon} ${t.name}</span>
                        <span class="sup-tier-limit">${totalReq} / ${t.limit} pedidos</span>
                        <span class="sup-tier-status">✅ Cota cheia</span>
                    </div>
                `;
            }
            const over = totalReq - t.limit;
            return `
                <div class="sup-tier-tile sup-tier-over">
                    <span class="sup-tier-name">${t.icon} ${t.name}</span>
                    <span class="sup-tier-limit">${totalReq} / ${t.limit} pedidos</span>
                    <span class="sup-tier-status">🚫 +${over} acima</span>
                </div>
            `;
        }).join('');

        const overBooks = books.filter(b => b.words > SUPPORTER_REQUEST_WORD_LIMIT);
        let overWordNote = '';
        if (overBooks.length === 1 && books.length === 1) {
            const b = overBooks[0];
            const reqB = getSupporterRequests(b.words);
            const over = b.words - (reqB - 1) * SUPPORTER_REQUEST_WORD_LIMIT;
            overWordNote = `<li>• <strong class="word-tier-red">Livro +270K:</strong> passa de ${((reqB - 1) * SUPPORTER_REQUEST_WORD_LIMIT).toLocaleString('pt-BR')} (+${over.toLocaleString('pt-BR')} pal.) e conta como <strong class="word-tier-red">${formatSupporterRequests(reqB)}</strong>.</li>`;
        } else if (overBooks.length > 0) {
            const b = overBooks[0];
            const reqB = getSupporterRequests(b.words);
            const over = b.words - (reqB - 1) * SUPPORTER_REQUEST_WORD_LIMIT;
            const extraMsg = overBooks.length > 1 ? ` (e mais ${overBooks.length - 1} acima de 270K)` : '';
            overWordNote = `<li>• <strong class="word-tier-red">Livro +270K:</strong> <strong>${escapeHtml(b.title)}</strong> passa de ${((reqB - 1) * SUPPORTER_REQUEST_WORD_LIMIT).toLocaleString('pt-BR')} (+${over.toLocaleString('pt-BR')} pal.) e conta como <strong class="word-tier-red">${formatSupporterRequests(reqB)}</strong>${extraMsg}.</li>`;
        }

        if (books.length === 0) {
            supExplainEl.innerHTML = 'Marque ao menos um livro na lista abaixo para calcular seus pedidos.';
        } else if (totalReq < 8) {
            supExplainEl.innerHTML = `
                <strong class="word-tier-green">Liberado para todos os planos de Apoiador!</strong>
                <ul class="verdict-reasons">
                    <li>• <strong>⭐ Apoiador (8):</strong> <strong class="word-tier-green">liberado</strong> (${totalReq} de 8 usados).</li>
                    <li>• <strong>🌟 Super Apoiador (10):</strong> <strong class="word-tier-green">liberado</strong> (${totalReq} de 10 usados).</li>
                    <li>• <strong>👑 Super Apoiador+ (16):</strong> <strong class="word-tier-green">liberado</strong> (${totalReq} de 16 usados).</li>
                    ${overWordNote}
                </ul>
            `;
        } else if (totalReq === 8) {
            supExplainEl.innerHTML = `
                <strong class="word-tier-orange">8 pedidos usados:</strong>
                <ul class="verdict-reasons">
                    <li>• <strong>⭐ Apoiador (8):</strong> <strong class="word-tier-orange">cota cheia</strong> (8 de 8 usados).</li>
                    <li>• <strong>🌟 Super Apoiador (10):</strong> <strong class="word-tier-green">liberado</strong> (sobram 2).</li>
                    <li>• <strong>👑 Super Apoiador+ (16):</strong> <strong class="word-tier-green">liberado</strong> (sobram 8).</li>
                    ${overWordNote}
                </ul>
            `;
        } else if (totalReq <= 10) {
            const over8 = totalReq - 8;
            const superStatus = totalReq === 10
                ? '<strong class="word-tier-orange">cota cheia (10 de 10)</strong>'
                : `<strong class="word-tier-green">liberado (sobra ${10 - totalReq})</strong>`;
            supExplainEl.innerHTML = `
                <strong class="word-tier-orange">${totalReq} pedidos usados:</strong>
                <ul class="verdict-reasons">
                    <li>• <strong class="word-tier-red">⭐ Apoiador (8):</strong> passou em <strong class="word-tier-red">+${over8} ${over8 === 1 ? 'pedido' : 'pedidos'}</strong> — precisa remover <strong>${over8} ${over8 === 1 ? 'pedido' : 'pedidos'}</strong> para caber.</li>
                    <li>• <strong>🌟 Super Apoiador (10):</strong> ${superStatus}.</li>
                    <li>• <strong>👑 Super Apoiador+ (16):</strong> <strong class="word-tier-green">liberado (sobram ${16 - totalReq})</strong>.</li>
                    ${overWordNote}
                </ul>
            `;
        } else if (totalReq <= 16) {
            const over8 = totalReq - 8;
            const over10 = totalReq - 10;
            const superPlusStatus = totalReq === 16
                ? '<strong class="word-tier-orange">cota cheia (16 de 16)</strong>'
                : `<strong class="word-tier-green">liberado (${16 - totalReq === 1 ? 'sobra 1' : `sobram ${16 - totalReq}`})</strong>`;
            supExplainEl.innerHTML = `
                <strong class="word-tier-orange">${totalReq} pedidos usados:</strong>
                <ul class="verdict-reasons">
                    <li>• <strong class="word-tier-red">⭐ Apoiador (8):</strong> passou em <strong class="word-tier-red">+${over8} pedidos</strong> — precisa remover <strong>${over8} pedidos</strong>.</li>
                    <li>• <strong class="word-tier-red">🌟 Super Apoiador (10):</strong> passou em <strong class="word-tier-red">+${over10} ${over10 === 1 ? 'pedido' : 'pedidos'}</strong> — precisa remover <strong>${over10} ${over10 === 1 ? 'pedido' : 'pedidos'}</strong>.</li>
                    <li>• <strong>👑 Super Apoiador+ (16):</strong> ${superPlusStatus}.</li>
                    ${overWordNote}
                </ul>
            `;
        } else {
            const over16 = totalReq - 16;
            supExplainEl.innerHTML = `
                <strong class="word-tier-red">🚫 ${totalReq} pedidos usados — excede todos os planos!</strong>
                <ul class="verdict-reasons">
                    <li>• <strong class="word-tier-red">⭐ Apoiador (8):</strong> passou em <strong class="word-tier-red">+${totalReq - 8} pedidos</strong>.</li>
                    <li>• <strong class="word-tier-red">🌟 Super Apoiador (10):</strong> passou em <strong class="word-tier-red">+${totalReq - 10} pedidos</strong>.</li>
                    <li>• <strong class="word-tier-red">👑 Super Apoiador+ (16):</strong> passou em <strong class="word-tier-red">+${over16} ${over16 === 1 ? 'pedido' : 'pedidos'}</strong> — remova pelo menos <strong>${over16} ${over16 === 1 ? 'pedido' : 'pedidos'}</strong> para enviar.</li>
                    ${overWordNote}
                </ul>
            `;
        }

        return { nonSupAllowed, totalReq };
    }

    function showToast(title, body = '') {
        toastTitleEl.textContent = title;
        toastBodyEl.textContent = body;
        toastBodyEl.classList.toggle('hidden', !body);
        toastEl.classList.remove('hidden');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 4200);
    }

    dropZone.addEventListener('click', () => fileInput.click());

    dropZone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropZone.classList.add('drag-over');
    });

    dropZone.addEventListener('dragleave', () => {
        dropZone.classList.remove('drag-over');
    });

    dropZone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropZone.classList.remove('drag-over');
        if (e.dataTransfer.files.length > 0) {
            handleFiles(e.dataTransfer.files, false);
        }
    });

    fileInput.addEventListener('change', (e) => {
        if (e.target.files.length > 0) {
            handleFiles(e.target.files, false);
        }
    });

    addMoreInput.addEventListener('change', (e) => {
        if (e.target.files.length > 0) {
            handleFiles(e.target.files, true);
            addMoreInput.value = '';
        }
    });

    libraryAddBtn.addEventListener('click', () => addMoreInput.click());
    detailAddBtn.addEventListener('click', () => addMoreInput.click());
    libraryCopyBtn.addEventListener('click', copyLibrarySummary);
    detailCopyBtn.addEventListener('click', copyDetailSummary);

    librarySelectAll.addEventListener('change', () => {
        const checked = librarySelectAll.checked;
        library.forEach(entry => {
            if (entry.results) entry.selected = checked;
        });
        renderLibrary();
    });

    libraryUncheckDuplicatesBtn.addEventListener('click', () => {
        let count = 0;
        library.forEach(entry => {
            if (entry.results && entry.duplicateInfo && entry.selected !== false) {
                entry.selected = false;
                count += 1;
            }
        });
        renderLibrary();
        if (count > 0) {
            showToast(
                `${count === 1 ? '1 livro repetido desmarcado' : `${count} livros repetidos desmarcados`}`,
                'Os totais e pedidos foram recalculados sem os arquivos repetidos.'
            );
        }
    });

    resetBtn.addEventListener('click', () => history.back());
    backLink.addEventListener('click', () => history.back());
    libraryBackLink.addEventListener('click', () => history.back());
    libraryCsvBtn.addEventListener('click', exportLibraryCSV);
    libraryFilenamesToggle.addEventListener('change', () => {
        showLibraryFilenames = libraryFilenamesToggle.checked;
        renderLibrary();
    });
    detailCsvBtn.addEventListener('click', exportDetailCSV);

    window.addEventListener('popstate', (e) => {
        const state = e.state;
        if (!state) {
            showUploadView();
            return;
        }
        if (state.view === 'library') {
            cameFromLibrary = false;
            showLibraryView();
        } else if (state.view === 'detail') {
            const idx = state.bookIndex;
            if (idx != null && library[idx] && library[idx].results) {
                cameFromLibrary = true;
                showDetailView(library[idx].results, false);
            } else if (library.length === 1 && library[0].results) {
                cameFromLibrary = false;
                showDetailView(library[0].results, false);
            } else {
                showUploadView();
            }
        }
    });

    runningToggle.addEventListener('change', () => {
        showRunningTotals = runningToggle.checked;
        if (currentResults) {
            renderTable(currentResults);
        }
    });

    extrasToggle.addEventListener('change', () => {
        includeExtras = extrasToggle.checked;
        refreshResultsView(false);
    });

    readingTimeEl.addEventListener('click', () => {
        wpmControl.classList.toggle('hidden');
        if (!wpmControl.classList.contains('hidden')) {
            wpmInput.focus();
            wpmInput.select();
        }
    });

    wpmApply.addEventListener('click', () => {
        const nextValue = Number.parseInt(wpmInput.value, 10);
        if (!Number.isFinite(nextValue) || nextValue <= 0) {
            return;
        }
        wpm = Math.min(Math.max(nextValue, 100), 1000);
        wpmInput.value = wpm;
        updateReadingTime();
        if (library.length > 1) renderLibrary();
        wpmControl.classList.add('hidden');
    });

    wpmInput.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
            wpmApply.click();
        }
    });

    function showUploadView() {
        fileInput.value = '';
        resultsSection.classList.add('hidden');
        librarySection.classList.add('hidden');
        uploadSection.classList.remove('hidden');
        progressBar.style.width = '0%';
        wpmControl.classList.add('hidden');
        cameFromLibrary = false;
        // Leave library/baseResults intact so forward-nav still works.
    }

    function showLibraryView() {
        uploadSection.classList.add('hidden');
        resultsSection.classList.add('hidden');
        librarySection.classList.remove('hidden');
        renderLibrary();
    }

    function showDetailView(results, animate) {
        uploadSection.classList.add('hidden');
        librarySection.classList.add('hidden');
        backLink.textContent = cameFromLibrary ? '← Voltar para os livros' : '← Escolher outro livro';
        resetBtn.textContent = cameFromLibrary ? 'Voltar para os livros' : 'Analisar outro livro';
        displayResults(results, animate);
    }

    window.handleFile = (file) => handleFiles([file], false);
    window.handleFiles = (files) => handleFiles(files, false);

    document.getElementById('try-example').addEventListener('click', async (e) => {
        e.preventDefault();
        try {
            const res = await fetch('example/The Bat (1920).epub');
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const blob = await res.blob();
            const file = new File([blob], 'The Bat (1920).epub', { type: 'application/epub+zip' });
            handleFiles([file], false);
        } catch (err) {
            console.error(err);
            alert('Não foi possível carregar o livro de exemplo.');
        }
    });

    async function handleFiles(fileList, append = false) {
        const epubs = Array.from(fileList).filter(
            f => f.type === 'application/epub+zip' || f.name.toLowerCase().endsWith('.epub')
        );
        if (epubs.length === 0) {
            alert('Por favor, selecione ou arraste um ou mais arquivos EPUB (.epub).');
            return;
        }

        uploadSection.classList.add('hidden');
        resultsSection.classList.add('hidden');
        librarySection.classList.add('hidden');
        processingSection.classList.remove('hidden');
        statusText.textContent = 'Descompactando arquivo...';
        progressBar.style.width = '0%';

        if (!append) {
            library = [];
        }
        const multi = epubs.length > 1 || append;

        for (let i = 0; i < epubs.length; i++) {
            const file = epubs[i];
            const prefix = epubs.length > 1 ? `(${i + 1}/${epubs.length}) ` : '';
            try {
                const parser = new EPubParser();
                await parser.parse(file, (progress, message) => {
                    const overall = epubs.length > 1
                        ? ((i + progress / 100) / epubs.length) * 100
                        : progress;
                    progressBar.style.width = `${overall}%`;
                    statusText.textContent = prefix + message;
                });
                library.push({ file, results: parser.results, selected: true });
            } catch (err) {
                console.error(err);
                if (!multi) {
                    const errPrefix = err.code === 'EPUB_DRM' ? '' : 'Erro ao analisar o EPUB: ';
                    alert(errPrefix + err.message);
                    processingSection.classList.add('hidden');
                    showUploadView();
                    return;
                }
                library.push({ file, error: err, selected: false });
            }
        }

        processingSection.classList.add('hidden');

        const successful = library.filter(b => b.results);
        if (successful.length === 1 && library.length === 1) {
            cameFromLibrary = false;
            showDetailView(library[0].results, true);
            history.pushState({ view: 'detail', bookIndex: null }, '');
        } else {
            cameFromLibrary = false;
            showLibraryView();
            history.pushState({ view: 'library' }, '');
            if (append) {
                showToast(
                    `${epubs.length === 1 ? '1 livro adicionado' : `${epubs.length} livros adicionados`} à lista`
                );
            }
        }
    }

    function detectLibraryDuplicates() {
        const seen = [];
        let duplicateCount = 0;
        let selectedDuplicateCount = 0;

        library.forEach((entry, idx) => {
            entry.duplicateInfo = null;
            if (!entry.results) return;

            for (const prev of seen) {
                const match = EPubParser.matchDuplicateResults(prev.entry.results, entry.results);
                if (match) {
                    const ofNumber = String(prev.idx + 1).padStart(2, '0');
                    entry.duplicateInfo = {
                        ofIndex: prev.idx,
                        ofNumber,
                        ofTitle: prev.entry.results.bookTitle || prev.entry.results.fileName,
                        matchType: match.type,
                        reason: match.reason
                    };
                    duplicateCount += 1;
                    if (entry.selected !== false) {
                        selectedDuplicateCount += 1;
                    }
                    break;
                }
            }

            if (!entry.duplicateInfo) {
                seen.push({ entry, idx });
            }
        });

        return { duplicateCount, selectedDuplicateCount };
    }

    function renderLibrary() {
        const { duplicateCount, selectedDuplicateCount } = detectLibraryDuplicates();

        if (duplicateCount > 0) {
            libraryDuplicateAlert.classList.remove('hidden');
            libraryDuplicateText.textContent = duplicateCount === 1
                ? '1 arquivo repetido detectado na lista (mesmo arquivo/conteúdo) — marcado em vermelho.'
                : `${duplicateCount} arquivos repetidos detectados na lista (mesmo arquivo/conteúdo) — marcados em vermelho.`;
            libraryUncheckDuplicatesBtn.classList.toggle('hidden', selectedDuplicateCount === 0);
        } else {
            libraryDuplicateAlert.classList.add('hidden');
        }

        libraryBody.innerHTML = '';
        let totalWords = 0;
        let totalRequests = 0;
        let totalChapters = 0;
        const validEntries = library.filter(e => e.results);
        const selectedEntries = validEntries.filter(e => e.selected !== false);

        library.forEach((entry, idx) => {
            const tr = document.createElement('tr');
            const rowNum = String(idx + 1).padStart(2, '0');
            if (entry.error) {
                tr.classList.add('error-row');
                const msg = entry.error.code === 'EPUB_DRM'
                    ? 'Protegido por DRM'
                    : (entry.error.message || 'Falha ao analisar');
                tr.innerHTML = `
                    <td class="col-checkbox"></td>
                    <td>
                        <div class="book-cell-title"><span class="book-row-num">#${rowNum}</span>${escapeHtml(entry.file.name)}</div>
                        <div class="book-cell-filename">${escapeHtml(msg)}</div>
                    </td>
                    <td></td>
                    <td class="text-right">&mdash;</td>
                    <td class="text-right">&mdash;</td>
                    <td class="text-right col-hide-sm">&mdash;</td>
                    <td class="text-right col-hide-md">&mdash;</td>
                `;
            } else {
                const r = entry.results;
                const isSelected = entry.selected !== false;
                const dup = entry.duplicateInfo;
                const words = r.totalWords;
                const requests = getSupporterRequests(words);
                const chapters = r.chapters.length;
                if (dup) {
                    tr.classList.add('duplicate-row');
                }
                if (isSelected) {
                    totalWords += words;
                    totalRequests += requests;
                    totalChapters += chapters;
                } else {
                    tr.classList.add('row-unselected');
                }
                const title = r.bookTitle || r.fileName;
                const showFilename = showLibraryFilenames && r.bookTitle && r.fileName && r.fileName !== r.bookTitle;
                const tier = getWordTier(words);
                const extraOver = requests > 1 ? words - (requests - 1) * SUPPORTER_REQUEST_WORD_LIMIT : 0;
                const reqSub = requests > 1
                    ? `<span class="cell-subtext word-tier-red">+${extraOver.toLocaleString('pt-BR')} acima de ${((requests - 1) * SUPPORTER_REQUEST_WORD_LIMIT).toLocaleString('pt-BR')}</span>`
                    : `<span class="cell-subtext">1 pedido normal</span>`;
                const dupBadge = dup
                    ? `<div><span class="duplicate-badge" title="${escapeHtml(dup.reason)}">🔁 REPETIDO · igual ao #${dup.ofNumber}</span></div>`
                    : '';
                const tierPillHtml = dup
                    ? `<span class="tier-pill tier-pill-red">🔴 Repetido</span>`
                    : `<span class="tier-pill ${tier.pillClass}">${tier.dot} ${tier.name} (${tier.range})</span>`;

                tr.innerHTML = `
                    <td class="col-checkbox" data-cb-cell="1">
                        <input type="checkbox" class="book-select-cb" ${isSelected ? 'checked' : ''} aria-label="Selecionar ${escapeHtml(title)}">
                    </td>
                    <td>
                        <div class="book-cell-title"><span class="book-row-num">#${rowNum}</span>${escapeHtml(title)}</div>
                        ${dupBadge}
                        ${showFilename ? `<div class="book-cell-filename">${escapeHtml(r.fileName)}</div>` : ''}
                    </td>
                    <td>${escapeHtml(r.bookAuthor || '')}</td>
                    <td class="text-right word-count-cell ${dup ? 'word-tier-red' : tier.className}">
                        <div>${words.toLocaleString('pt-BR')}</div>
                        ${tierPillHtml}
                    </td>
                    <td class="text-right supporter-requests-cell">
                        ${formatSupporterRequests(requests)}
                        ${reqSub}
                    </td>
                    <td class="text-right col-hide-sm">${chapters.toLocaleString('pt-BR')}</td>
                    <td class="text-right col-hide-md">${formatReadingTime(Math.ceil(words / wpm))}</td>
                `;

                const cb = tr.querySelector('.book-select-cb');
                cb.addEventListener('change', (e) => {
                    entry.selected = e.target.checked;
                    renderLibrary();
                });

                tr.addEventListener('click', (e) => {
                    if (e.target.closest('[data-cb-cell="1"]')) return;
                    openBookFromLibrary(idx);
                });
            }
            libraryBody.appendChild(tr);
        });

        // Header pill & select-all checkbox
        document.getElementById('library-count-pill').textContent = `${selectedEntries.length}/${validEntries.length}`;
        librarySelectAll.checked = validEntries.length > 0 && selectedEntries.length === validEntries.length;

        // Footer totals
        const libraryTotalWordsEl = document.getElementById('library-total-words');
        libraryTotalWordsEl.textContent = totalWords.toLocaleString('pt-BR');
        if (selectedEntries.length > 0) {
            applyWordTierClass(libraryTotalWordsEl, totalWords);
        } else {
            setTierClass(libraryTotalWordsEl, '');
        }
        document.getElementById('library-total-requests').textContent = formatSupporterRequests(totalRequests);
        document.getElementById('library-total-chapters').textContent = totalChapters.toLocaleString('pt-BR');
        document.getElementById('library-total-time').textContent = formatReadingTime(Math.ceil(totalWords / wpm));

        // Top compact stats strip
        document.getElementById('library-stat-books').textContent = `${selectedEntries.length}`;
        const kpiWordsEl = document.getElementById('library-kpi-words');
        kpiWordsEl.textContent = totalWords.toLocaleString('pt-BR');
        if (selectedEntries.length > 0) {
            applyWordTierClass(kpiWordsEl, totalWords);
        } else {
            setTierClass(kpiWordsEl, '');
        }
        document.getElementById('library-kpi-pages').textContent = `(~${estimatePages(totalWords).toLocaleString('pt-BR')} págs.)`;
        document.getElementById('library-kpi-requests').textContent = formatSupporterRequests(totalRequests);
        document.getElementById('library-kpi-time').textContent = `Leitura: ${formatReadingTime(Math.ceil(totalWords / wpm))} · ${wpm} ppm`;

        // Didactic 2-Card Verdict Panel
        const verdictBooks = selectedEntries.map(e => ({
            title: e.results.bookTitle || e.results.fileName,
            words: e.results.totalWords
        }));
        const { nonSupAllowed } = renderVerdictPanel('library', verdictBooks);

        document.getElementById('library-smart-hint').textContent = nonSupAllowed
            ? 'Dentro da cota de Não Apoiador · liberado para Apoiador'
            : `${formatSupporterRequests(totalRequests)} (${selectedEntries.length} ${selectedEntries.length === 1 ? 'livro' : 'livros'}): excede a cota de Não Apoiador · liberado somente para Apoiadores`;
    }

    function openBookFromLibrary(idx) {
        const entry = library[idx];
        if (!entry || !entry.results) return;
        cameFromLibrary = true;
        showDetailView(entry.results, true);
        history.pushState({ view: 'detail', bookIndex: idx }, '');
    }

    function displayResults(results, animate = true) {
        baseResults = results;
        // If the TOC has only 1–2 entries against a much larger spine, it's
        // almost certainly broken (e.g. points only at the titlepage) —
        // default to including extras so the user sees the real chapters.
        const tocLooksBroken = results.tocAvailable
            && results.uniqueTocEntries < 3
            && results.spineItemCount >= 5;
        includeExtras = !results.tocAvailable || tocLooksBroken;
        extrasToggle.checked = includeExtras;
        if (results.tocAvailable && results.hasNonTocItems) {
            extrasToggleWrapper.classList.remove('hidden');
        } else {
            extrasToggleWrapper.classList.add('hidden');
        }

        const titleEl = document.getElementById('book-title');
        const authorEl = document.getElementById('book-author');
        const filenameEl = document.getElementById('book-filename');

        titleEl.textContent = results.bookTitle || '';
        titleEl.classList.toggle('hidden', !results.bookTitle);

        authorEl.textContent = results.bookAuthor ? `por ${results.bookAuthor}` : '';
        authorEl.classList.toggle('hidden', !results.bookAuthor);

        filenameEl.textContent = results.fileName || '';
        filenameEl.classList.toggle('hidden', !results.fileName);

        const matchingEntry = library.find(e => e.results === results);
        if (matchingEntry && matchingEntry.duplicateInfo) {
            const d = matchingEntry.duplicateInfo;
            detailDuplicateBadge.textContent = `🔁 Arquivo repetido — igual ao #${d.ofNumber} da lista (${d.reason})`;
            detailDuplicateBadge.classList.remove('hidden');
        } else {
            detailDuplicateBadge.textContent = '';
            detailDuplicateBadge.classList.add('hidden');
        }

        resultsSection.classList.remove('hidden');
        refreshResultsView(animate);
    }

    function refreshResultsView(animate) {
        currentResults = getActiveResults();
        if (!currentResults) return;
        updateSummary(currentResults, animate);
        updateReadingTime();
        renderTable(currentResults);
    }

    function getActiveResults() {
        if (!baseResults) return null;
        if (!baseResults.tocAvailable || !includeExtras) {
            return baseResults;
        }
        return {
            ...baseResults,
            chapters: baseResults.chaptersAll,
            totalWords: baseResults.totalWordsAll
        };
    }

    function updateSummary(results, animate) {
        const totalWordsEl = document.getElementById('total-words');
        const totalPagesEl = document.getElementById('total-pages');
        const totalRequestsEl = document.getElementById('total-requests');
        const badgeEl = document.getElementById('word-tier-badge');

        const words = results.totalWords;
        const tier = applyWordTierClass(totalWordsEl, words);
        const requests = getSupporterRequests(words);

        applyWordTierClass(badgeEl, words);
        badgeEl.textContent = `${tier.dot} ${tier.name} (${tier.range})`;
        badgeEl.classList.remove('hidden');
        totalPagesEl.textContent = `(~${estimatePages(words).toLocaleString('pt-BR')} págs.)`;
        totalRequestsEl.textContent = formatSupporterRequests(requests);

        renderVerdictPanel('detail', [{
            title: results.bookTitle || results.fileName || 'Livro',
            words
        }]);

        // Visual range gauge (0 -> 540K+)
        const gaugeNote = document.getElementById('detail-gauge-note');
        gaugeNote.textContent = `${words.toLocaleString('pt-BR')} palavras · ${formatSupporterRequests(requests)}`;
        setTierClass(gaugeNote, tier.className);
        const gaugePct = Math.min(98, Math.max(2, (words / 540000) * 100));
        document.getElementById('detail-gauge-marker').style.left = `${gaugePct}%`;

        if (animate) {
            animateValue('total-words', 0, words, 1000);
            animateValue('total-chapters', 0, results.chapters.length, 1000);
            return;
        }
        totalWordsEl.textContent = words.toLocaleString('pt-BR');
        document.getElementById('total-chapters').textContent = results.chapters.length.toLocaleString('pt-BR');
    }

    function updateReadingTime() {
        if (!currentResults) return;
        readingTimeEl.textContent = formatReadingTime(Math.ceil(currentResults.totalWords / wpm));
        readingTimeLabel.textContent = `Leitura (${wpm} ppm):`;
    }

    function formatReadingTime(minutes) {
        const hours = Math.floor(minutes / 60);
        const rem = minutes % 60;
        return hours > 0 ? `${hours}h ${rem}min` : `${minutes}min`;
    }

    function escapeHtml(s) {
        return String(s).replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[c]));
    }

    function copyTextToClipboard(text) {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).catch(() => {});
        }
    }

    function buildSummaryText(items) {
        let totalW = 0;
        let totalReq = 0;
        let dupCount = 0;
        const wordsList = [];

        const lines = [
            '📚 CONFERÊNCIA EPUB — M TRADUÇÕES',
            '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
            '#  │ Livro',
            '   │ Palavras        │ Pedidos (Apoiador)',
            '───┼─────────────────┼───────────────────'
        ];

        items.forEach((item, index) => {
            const num = String(index + 1).padStart(2, '0');
            const tier = getWordTier(item.totalWords);
            const req = getSupporterRequests(item.totalWords);
            totalW += item.totalWords;
            totalReq += req;
            wordsList.push(item.totalWords);

            const authorPart = item.author ? ` — ${item.author}` : '';
            const wordsCol = `${item.totalWords.toLocaleString('pt-BR')} pal.`.padEnd(15, ' ');
            const reqCol = `🎫 ${formatSupporterRequests(req)}`;
            if (item.duplicateOfNumber) {
                dupCount += 1;
                lines.push(`${num} │ 🔴 🔁 [REPETIDO — igual ao #${item.duplicateOfNumber}] ${item.title}${authorPart}`);
            } else {
                lines.push(`${num} │ ${tier.dot} ${item.title}${authorPart}`);
            }
            lines.push(`   │ ${wordsCol} │ ${reqCol}`);
        });

        const showNonSupporter = items.length <= 2 && totalReq <= 2;
        const reqLabelUpper = `${totalReq.toLocaleString('pt-BR')} ${totalReq === 1 ? 'PEDIDO' : 'PEDIDOS'}`;

        lines.push('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
        lines.push('📊 RESUMO FINAL');
        lines.push(`📚 Livros: ${items.length} ${items.length === 1 ? 'livro' : 'livros'}`);
        lines.push(`📝 Total de palavras: ${totalW.toLocaleString('pt-BR')}`);
        if (dupCount > 0) {
            lines.push(`🔴 ⚠️ Atenção: ${dupCount} ${dupCount === 1 ? 'arquivo repetido' : 'arquivos repetidos'} na lista`);
        }
        lines.push('');
        lines.push(`🔥 🎫 TOTAL DE PEDIDOS USADOS: ${reqLabelUpper} (Apoiador)`);

        if (showNonSupporter) {
            const ns = evaluateNonSupporter(wordsList);
            if (ns.val === 'Só Apoiador') {
                lines.push('👤 Perfil: ⭐ EXCLUSIVO PARA APOIADOR (livro acima de 270K)');
            } else if (ns.val === 'Excede') {
                lines.push(`👤 Não Apoiador: ⚠️ EXCEDE A COTA (${ns.sub}) · ⭐ Liberado para Apoiador`);
            } else {
                lines.push(`👤 Não Apoiador: ✅ ${ns.val} — ${ns.sub}`);
                lines.push('👤 Apoiador: ⭐ Liberado (até 270K por pedido)');
            }
        } else if (totalReq <= 8) {
            lines.push('👤 Perfil: ⭐ EXCLUSIVO PARA APOIADOR (Apoiador 8 / Super 10 / Super+ 16)');
        } else if (totalReq <= 10) {
            lines.push(`👤 Perfil: 🌟 SUPER APOIADOR (10) ou 👑 SUPER APOIADOR+ (16) · ⚠️ Apoiador (8) passou em +${totalReq - 8}`);
        } else if (totalReq <= 16) {
            lines.push(`👤 Perfil: 👑 EXCLUSIVO SUPER APOIADOR+ (16) · ⚠️ Excede Apoiador (8) e Super Apoiador (10)`);
        } else {
            lines.push(`👤 Perfil: 🚫 EXCEDE TODOS OS PLANOS (+${totalReq - 16} acima do limite máximo de 16 pedidos)`);
        }
        lines.push('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

        return lines.join('\n');
    }

    function copyLibrarySummary() {
        detectLibraryDuplicates();
        const selected = library.filter(e => e.results && e.selected !== false);
        if (selected.length === 0) {
            showToast('Nenhum livro selecionado para copiar');
            return;
        }
        const items = selected.map(entry => ({
            title: entry.results.bookTitle || entry.results.fileName,
            author: entry.results.bookAuthor || '',
            totalWords: entry.results.totalWords,
            duplicateOfNumber: entry.duplicateInfo ? entry.duplicateInfo.ofNumber : null
        }));
        const text = buildSummaryText(items);
        copyTextToClipboard(text);
        showToast('Resumo copiado para colar no grupo!', text);
    }

    function copyDetailSummary() {
        if (!currentResults) return;
        const r = currentResults;
        const matchingEntry = library.find(e => e.results === baseResults);
        const text = buildSummaryText([{
            title: r.bookTitle || r.fileName || 'Livro',
            author: r.bookAuthor || '',
            totalWords: r.totalWords,
            duplicateOfNumber: matchingEntry && matchingEntry.duplicateInfo ? matchingEntry.duplicateInfo.ofNumber : null
        }]);
        copyTextToClipboard(text);
        showToast('Resumo copiado para colar no grupo!', text);
    }

    function toCSV(rows) {
        return rows.map(row => row.map(cell => {
            const s = cell == null ? '' : String(cell);
            return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
        }).join(',')).join('\r\n');
    }

    function downloadCSV(filename, csvText) {
        const blob = new Blob(['\uFEFF' + csvText], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }

    function safeFilename(s) {
        return String(s).replace(/[/\\?%*:|"<>]/g, '_').trim() || 'exportacao';
    }

    function exportLibraryCSV() {
        if (library.length === 0) return;
        detectLibraryDuplicates();
        const rows = [['Arquivo', 'Título', 'Autor', 'Palavras', 'Pedidos (Apoiador)', 'Capítulos', 'Tempo de leitura (min)', 'Repetido']];
        let totalW = 0, totalReq = 0, totalC = 0;
        library.forEach(entry => {
            if (entry.error) {
                rows.push([entry.file.name, '', '', 'ERRO', '', entry.error.message || '', '', '']);
                return;
            }
            if (entry.selected === false) return;
            const r = entry.results;
            const req = getSupporterRequests(r.totalWords);
            totalW += r.totalWords;
            totalReq += req;
            totalC += r.chapters.length;
            const dupLabel = entry.duplicateInfo ? `Sim (igual ao #${entry.duplicateInfo.ofNumber})` : 'Não';
            rows.push([
                r.fileName,
                r.bookTitle || '',
                r.bookAuthor || '',
                r.totalWords,
                req,
                r.chapters.length,
                Math.ceil(r.totalWords / wpm),
                dupLabel
            ]);
        });
        rows.push(['Total', '', '', totalW, totalReq, totalC, Math.ceil(totalW / wpm), '']);
        downloadCSV('biblioteca-epub.csv', toCSV(rows));
    }

    function exportDetailCSV() {
        if (!baseResults) return;
        // Always export every spine item with words, regardless of the
        // include-extras toggle or the running-total view: the CSV is the
        // raw data, not the current view.
        const rows = [['Capítulo', 'Palavras', 'No sumário']];
        let total = 0;
        baseResults.chaptersAll.forEach(ch => {
            total += ch.wordCount;
            rows.push([ch.title, ch.wordCount, ch.inToc ? 'Sim' : 'Não']);
        });
        rows.push(['Total', total, '']);
        const base = baseResults.bookTitle || baseResults.fileName || 'livro';
        downloadCSV(`${safeFilename(base)}.csv`, toCSV(rows));
    }

    function renderTable(results) {
        resultsBody.innerHTML = '';
        countHeader.textContent = showRunningTotals ? 'Total acumulado' : 'Palavras';
        let runningTotal = 0;

        results.chapters.forEach(chapter => {
            runningTotal += chapter.wordCount;
            const displayCount = showRunningTotals ? runningTotal : chapter.wordCount;
            const percentage = results.totalWords > 0
                ? ((displayCount / results.totalWords) * 100).toFixed(1).replace('.', ',')
                : '0,0';
            const tr = document.createElement('tr');

            tr.innerHTML = `
                <td>${escapeHtml(chapter.title)}</td>
                <td class="text-right">${displayCount.toLocaleString('pt-BR')}</td>
                <td class="text-right">${percentage}%</td>
            `;
            resultsBody.appendChild(tr);
        });
    }

    function animateValue(id, start, end, duration) {
        const obj = document.getElementById(id);
        let startTimestamp = null;
        const step = (timestamp) => {
            if (!startTimestamp) startTimestamp = timestamp;
            const progress = Math.min((timestamp - startTimestamp) / duration, 1);
            obj.innerHTML = Math.floor(progress * (end - start) + start).toLocaleString('pt-BR');
            if (progress < 1) {
                window.requestAnimationFrame(step);
            }
        };
        window.requestAnimationFrame(step);
    }
});

class EPubParser {
    constructor() {
        this.zip = null;
        this.results = {
            totalWords: 0,
            chapters: []
        };
    }

    async readText(zipEntry) {
        // Strip a leading UTF-8 BOM — DOMParser treats U+FEFF before <?xml as
        // a stray character and produces a parsererror, which then makes
        // querySelector return null and downstream getAttribute throw.
        const text = await zipEntry.async('text');
        return text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text;
    }

    async computeFileHash(file) {
        const buffer = await file.arrayBuffer();
        if (typeof crypto !== 'undefined' && crypto.subtle && crypto.subtle.digest) {
            const digest = await crypto.subtle.digest('SHA-256', buffer);
            return Array.from(new Uint8Array(digest))
                .map(b => b.toString(16).padStart(2, '0'))
                .join('');
        }
        // Fallback dual 32-bit FNV-1a over raw bytes
        const bytes = new Uint8Array(buffer);
        let h1 = 0x811c9dc5;
        let h2 = 0x9e3779b9;
        for (let i = 0; i < bytes.length; i++) {
            const b = bytes[i];
            h1 ^= b;
            h1 = Math.imul(h1, 0x01000193);
            h2 ^= b;
            h2 = Math.imul(h2, 0x85ebca6b);
        }
        return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
    }

    static normalizeCompareText(value) {
        return String(value || '')
            .normalize('NFKD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/\s+/g, ' ')
            .trim();
    }

    static matchDuplicateResults(a, b) {
        if (!a || !b) return null;

        // 1. Byte-for-byte identical EPUB file (SHA-256 + file size)
        if (a.fileHash && b.fileHash && a.fileHash === b.fileHash && a.fileSize === b.fileSize) {
            return { type: 'exact_file', reason: 'mesmo arquivo (idêntico byte a byte)' };
        }

        // 2. Identical book content & structure (handles re-saved/re-zipped copies of the exact same EPUB)
        if (a.totalWords <= 0 || b.totalWords <= 0) return null;
        if (a.totalWords !== b.totalWords) return null;
        if (a.totalWordsAll !== b.totalWordsAll) return null;
        if ((a.chapters ? a.chapters.length : 0) !== (b.chapters ? b.chapters.length : 0)) return null;
        if (a.spineItemCount !== b.spineItemCount) return null;
        if (!a.chapterWordSignature || a.chapterWordSignature !== b.chapterWordSignature) return null;
        if (!a.textHash || !b.textHash || a.textHash !== b.textHash) return null;

        const titleA = EPubParser.normalizeCompareText(a.bookTitle);
        const titleB = EPubParser.normalizeCompareText(b.bookTitle);
        const authorA = EPubParser.normalizeCompareText(a.bookAuthor);
        const authorB = EPubParser.normalizeCompareText(b.bookAuthor);
        if (titleA !== titleB || authorA !== authorB) return null;

        return {
            type: 'exact_content',
            reason: 'mesmo conteúdo (título, autor, texto, capítulos e palavras idênticos)'
        };
    }

    async parse(file, onProgress) {
        onProgress(5, 'Verificando assinatura do arquivo...');
        const fileHash = await this.computeFileHash(file);

        onProgress(10, 'Lendo estrutura do arquivo...');
        this.zip = await JSZip.loadAsync(file);

        // Detect DRM before trying to read scrambled chapters (which would fail)
        // Font-only obfuscation leaves text readable,
        // so only flag when an actual content file is encrypted.
        const encFile = this.zip.file('META-INF/encryption.xml');
        if (encFile) {
            const encXml = await this.readText(encFile);
            const encryptsContent = /CipherReference\s+URI="[^"]*\.(x?html?|opf|ncx)"/i.test(encXml);
            if (encryptsContent) {
                const isAdept = encXml.includes('http://ns.adobe.com/adept');
                const flavor = isAdept ? 'Adobe Adept DRM' : 'DRM';
                const err = new Error(
                    `Este EPUB está protegido por ${flavor}: o conteúdo do texto está criptografado, ` +
                    `então não é possível contar as palavras. Remova o DRM primeiro ` +
                    `(por exemplo, abrindo-o em uma ferramenta que descriptografe sua cópia adquirida).`
                );
                err.code = 'EPUB_DRM';
                throw err;
            }
        }

        const containerFile = this.zip.file('META-INF/container.xml');
        if (!containerFile) {
            throw new Error('Arquivo EPUB inválido (META-INF/container.xml não encontrado).');
        }
        const containerXml = await this.readText(containerFile);
        const opfPath = this.getOpfPath(containerXml);

        onProgress(20, 'Lendo metadados...');
        const opfContent = await this.readText(this.zip.file(opfPath));
        const opfDoc = new DOMParser().parseFromString(opfContent, 'application/xml');
        const metadata = this.parseMetadata(opfDoc);
        const { spine, manifest, tocId } = this.parseOpf(opfContent, opfPath);

        // Try to get chapter titles from TOC if available
        let tocMap = {};
        let tocOrder = [];
        if (tocId && manifest[tocId]) {
            try {
                const tocPath = this.resolvePath(opfPath, manifest[tocId].href);
                const tocContent = await this.readText(this.zip.file(tocPath));
                const tocData = this.parseToc(tocContent, tocPath);
                tocMap = tocData.map;
                tocOrder = tocData.order;
            } catch (e) {
                console.warn('Could not parse TOC', e);
            }
        }

        onProgress(30, 'Contando palavras...');
        const totalItems = spine.length;
        const spineMap = new Map();
        const spineOrder = [];
        // Incremental dual 32-bit FNV-1a hash of normalized text across all spine items
        let textH1 = 0x811c9dc5;
        let textH2 = 0x9e3779b9;

        for (let i = 0; i < totalItems; i++) {
            const itemId = spine[i];
            const item = manifest[itemId];
            if (!item) continue;

            const itemPath = this.resolvePath(opfPath, item.href);
            const normalizedPath = this.normalizePath(itemPath);
            const zipEntry = this.zip.file(itemPath);

            if (zipEntry) {
                const content = await this.readText(zipEntry);
                const bodyText = this.extractBodyText(content);
                const normalizedBody = bodyText.trim().replace(/\s+/g, ' ');
                const wordCount = normalizedBody ? normalizedBody.split(' ').length : 0;

                for (let j = 0; j < normalizedBody.length; j++) {
                    const code = normalizedBody.charCodeAt(j);
                    textH1 ^= code;
                    textH1 = Math.imul(textH1, 0x01000193);
                    textH2 ^= code;
                    textH2 = Math.imul(textH2, 0x85ebca6b);
                }
                textH1 ^= 0x1e;
                textH1 = Math.imul(textH1, 0x01000193);
                textH2 ^= 0x1e;
                textH2 = Math.imul(textH2, 0x85ebca6b);

                const title = tocMap[normalizedPath] || `Capítulo ${i + 1}`;

                spineMap.set(normalizedPath, {
                    title,
                    wordCount,
                    href: item.href
                });
                spineOrder.push(normalizedPath);
            }

            const percent = 30 + Math.floor(((i + 1) / totalItems) * 70);
            onProgress(percent, `Analisando capítulo ${i + 1} de ${totalItems}...`);
        }

        // Walk spine in order. TOC entries define chapter boundaries; any
        // spine item NOT in the TOC folds into the preceding TOC chapter
        // (e.g. Calibre splits chapters into a heading file + body file but
        // only links the heading from the TOC — without folding, the body
        // would orphan into extras and the TOC chapter would show 1 word).
        const tocPathSet = new Set(tocOrder);
        const tocChapters = [];
        const allChapters = [];
        let currentTocChapter = null;

        for (const path of spineOrder) {
            const item = spineMap.get(path);
            if (!item) continue;

            const inToc = tocPathSet.has(path);

            if (inToc) {
                if (currentTocChapter && currentTocChapter.wordCount > 0) {
                    tocChapters.push(currentTocChapter);
                }
                currentTocChapter = {
                    title: tocMap[path] || item.title,
                    wordCount: item.wordCount,
                    href: item.href
                };
            } else if (currentTocChapter) {
                currentTocChapter.wordCount += item.wordCount;
            }

            if (item.wordCount > 0) {
                // Non-TOC items inherit the preceding TOC chapter's title so
                // the CSV (and the include-extras view) shows which TOC
                // chapter the split-off file belongs to, instead of an
                // opaque "Capítulo N".
                const allTitle = inToc
                    ? (tocMap[path] || item.title)
                    : (currentTocChapter ? currentTocChapter.title : item.title);
                allChapters.push({
                    title: allTitle,
                    wordCount: item.wordCount,
                    href: item.href,
                    inToc
                });
            }
        }
        if (currentTocChapter && currentTocChapter.wordCount > 0) {
            tocChapters.push(currentTocChapter);
        }

        const totalWordsToc = tocChapters.reduce((sum, chapter) => sum + chapter.wordCount, 0);
        const totalWordsAll = allChapters.reduce((sum, chapter) => sum + chapter.wordCount, 0);
        const tocAvailable = tocOrder.length > 0;
        const uniqueTocEntries = new Set(tocOrder).size;
        const textHash = `${(textH1 >>> 0).toString(16).padStart(8, '0')}${(textH2 >>> 0).toString(16).padStart(8, '0')}`;
        const chapterWordSignature = allChapters.map(ch => ch.wordCount).join(',');

        this.results = {
            fileName: file.name,
            fileSize: file.size || 0,
            fileHash,
            textHash,
            chapterWordSignature,
            bookTitle: metadata.title || null,
            bookAuthor: metadata.author || null,
            totalWords: tocAvailable ? totalWordsToc : totalWordsAll,
            totalWordsAll,
            chapters: tocAvailable ? tocChapters : allChapters,
            chaptersAll: allChapters,
            tocAvailable,
            uniqueTocEntries,
            spineItemCount: spineOrder.length,
            hasNonTocItems: tocAvailable && allChapters.length > tocChapters.length
        };

        onProgress(100, 'Concluído!');
    }

    getOpfPath(containerXml) {
        const parser = new DOMParser();
        const doc = parser.parseFromString(containerXml, 'application/xml');
        return doc.querySelector('rootfile').getAttribute('full-path');
    }

    normalizeSingleAuthor(name) {
        const cleaned = String(name || '').trim().replace(/\s+/g, ' ');
        if (!cleaned || !cleaned.includes(',')) return cleaned;

        const parts = cleaned.split(',').map(p => p.trim()).filter(Boolean);
        if (parts.length < 2) return cleaned;

        const suffixRe = /^(jr\.?|sr\.?|ii|iii|iv|v|ph\.?\s*d\.?|m\.?\s*d\.?)$/i;

        // Ex: "King, Martin Luther, Jr." -> "Martin Luther King, Jr."
        if (parts.length === 3 && suffixRe.test(parts[2])) {
            return `${parts[1]} ${parts[0]}, ${parts[2]}`;
        }

        if (parts.length !== 2) return cleaned;

        const [left, right] = parts;
        // Ex: "Martin Luther King, Jr." -> keep as-is
        if (suffixRe.test(right)) return cleaned;

        // Distinguish inverted "Surname, First Name(s)" from "Author One, Author Two"
        const leftWords = left.split(/\s+/);
        const particleRe = /^(da|das|de|del|della|di|do|dos|du|el|la|le|lo|mac|mc|o'|san|santa|st\.?|van|von)$/i;
        const looksLikeSurname = leftWords.length === 1
            || (leftWords.length <= 3 && particleRe.test(leftWords[0]));

        return looksLikeSurname ? `${right} ${left}` : cleaned;
    }

    normalizeAuthorName(raw) {
        if (!raw) return null;
        const text = String(raw).trim();
        if (!text) return null;

        if (text.includes(';')) {
            return text.split(';').map(s => this.normalizeSingleAuthor(s)).filter(Boolean).join(', ');
        }
        if (/\s+&\s+/.test(text)) {
            return text.split(/\s+&\s+/).map(s => this.normalizeSingleAuthor(s)).filter(Boolean).join(' & ');
        }
        return this.normalizeSingleAuthor(text);
    }

    parseMetadata(opfDoc) {
        const meta = {};
        // Try namespace-aware lookup first, fall back to getElementsByTagName
        const getTag = (tag) => {
            const els = opfDoc.getElementsByTagNameNS('http://purl.org/dc/elements/1.1/', tag);
            return els.length > 0 ? els[0].textContent.trim() : null;
        };
        meta.title = getTag('title');
        // Fallback: non-namespaced search (some EPUBs use plain tags)
        if (!meta.title) {
            const t = opfDoc.getElementsByTagName('dc:title')[0];
            if (t) meta.title = t.textContent.trim();
        }

        let creatorEls = Array.from(opfDoc.getElementsByTagNameNS('http://purl.org/dc/elements/1.1/', 'creator'));
        if (creatorEls.length === 0) {
            creatorEls = Array.from(opfDoc.getElementsByTagName('dc:creator'));
        }
        const authors = creatorEls
            .map(el => this.normalizeAuthorName(el.textContent.trim()))
            .filter(Boolean);
        meta.author = authors.length > 0 ? authors.join(', ') : null;

        return meta;
    }

    parseOpf(opfContent, opfPath) {
        const parser = new DOMParser();
        const doc = parser.parseFromString(opfContent, 'application/xml');

        // Use namespace-wildcard lookup: some EPUBs prefix manifest/spine tags
        // (e.g. <opf:item>), which getElementsByTagName won't match in XML mode.
        const manifestItems = Array.from(doc.getElementsByTagNameNS('*', 'item'))
            .filter(el => el.parentNode && el.parentNode.localName === 'manifest');
        const manifest = {};
        let tocId = null;

        manifestItems.forEach(item => {
            const id = item.getAttribute('id');
            const href = item.getAttribute('href');
            const mediaType = item.getAttribute('media-type');
            const properties = item.getAttribute('properties') || '';

            manifest[id] = { href, mediaType };

            if (properties.includes('nav')) {
                tocId = id; // EPUB 3 Navigation Document
            }
        });

        // Fallback for EPUB 2 NCX
        if (!tocId) {
            const spine = doc.getElementsByTagNameNS('*', 'spine')[0];
            if (spine) tocId = spine.getAttribute('toc');
        }

        const spineItems = Array.from(doc.getElementsByTagNameNS('*', 'itemref'));
        const spine = spineItems.map(item => item.getAttribute('idref'));

        return { spine, manifest, tocId };
    }

    resolvePath(base, relative) {
        const stack = base.split('/');
        stack.pop(); // Remove filename

        const parts = relative.split('/');
        for (const part of parts) {
            if (part === '.') continue;
            if (part === '..') {
                stack.pop();
            } else {
                stack.push(part);
            }
        }
        return stack.join('/');
    }

    parseToc(tocContent, tocPath) {
        const parser = new DOMParser();
        const map = {};
        const order = [];

        // Handle NCX (EPUB 2). Try XML first; if the NCX is malformed
        // (mismatched/duplicate navPoint tags happen in the wild), fall back
        // to the forgiving HTML parser so we don't lose chapter titles.
        const ncxXmlDoc = parser.parseFromString(tocContent, 'application/xml');
        const ncxHasError = ncxXmlDoc.getElementsByTagName('parsererror').length > 0;
        const ncxDoc = ncxHasError
            ? parser.parseFromString(tocContent, 'text/html')
            : ncxXmlDoc;
        // HTML parser lowercases tag names; XML preserves case.
        const navPointTag = ncxHasError ? 'navpoint' : 'navPoint';
        const navPoints = Array.from(ncxDoc.getElementsByTagName(navPointTag));
        if (navPoints.length > 0) {
            navPoints.forEach(point => {
                const labelNode = point.querySelector(ncxHasError ? 'navlabel > text' : 'navLabel > text');
                const contentNode = point.querySelector('content');
                if (!labelNode || !contentNode) return;
                let src = contentNode.getAttribute('src') || '';
                src = src.split('#')[0];
                const resolved = this.resolvePath(tocPath, src);
                const normalized = this.normalizePath(resolved);
                map[normalized] = labelNode.textContent.trim();
                order.push(normalized);
            });
            return { map, order };
        }

        // Handle HTML Nav (EPUB 3)
        const navDoc = parser.parseFromString(tocContent, 'text/html');
        let anchors = Array.from(navDoc.querySelectorAll('nav[epub\\:type~="toc"] a, nav[role="doc-toc"] a'));
        if (anchors.length === 0) {
            // Some parsers don't match the colon-in-attribute selector; fall back to manual scan.
            const navs = Array.from(navDoc.getElementsByTagName('nav'));
            const tocNav = navs.find(n => {
                const epubType = n.getAttribute('epub:type') || '';
                if (epubType.split(/\s+/).includes('toc')) return true;
                if (n.getAttribute('role') === 'doc-toc') return true;
                return false;
            }) || (navs.length === 1 ? navs[0] : null);
            if (tocNav) {
                anchors = Array.from(tocNav.getElementsByTagName('a'));
            }
        }
        anchors.forEach(a => {
            let href = a.getAttribute('href') || '';
            href = href.split('#')[0];
            if (!href) return;
            const resolved = this.resolvePath(tocPath, href);
            const normalized = this.normalizePath(resolved);
            map[normalized] = a.textContent.trim();
            order.push(normalized);
        });

        return { map, order };
    }

    normalizePath(path) {
        let normalized = path.replace(/\\/g, '/');
        try {
            normalized = decodeURIComponent(normalized);
        } catch (e) {
            // ignore decode errors
        }
        return normalized.replace(/\/+/g, '/');
    }

    countWordsInHtml(htmlContent) {
        const text = this.extractBodyText(htmlContent);
        const words = text.trim().split(/\s+/);
        return words.length === 1 && words[0] === '' ? 0 : words.length;
    }

    extractBodyText(content) {
        const parser = new DOMParser();
        // Try XML first: XHTML chapters often use self-closing tags like <title/>,
        // which the HTML parser misinterprets as a rawtext opener that swallows
        // the rest of the document.
        const xmlDoc = parser.parseFromString(content, 'application/xhtml+xml');
        if (!xmlDoc.getElementsByTagName('parsererror').length) {
            const body = xmlDoc.getElementsByTagName('body')[0];
            if (body) return body.textContent || '';
            return xmlDoc.documentElement ? (xmlDoc.documentElement.textContent || '') : '';
        }
        // Fall back to HTML parser for content that isn't well-formed XML.
        const htmlDoc = parser.parseFromString(content, 'text/html');
        return htmlDoc.body ? (htmlDoc.body.textContent || '') : '';
    }
}
