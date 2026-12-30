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
