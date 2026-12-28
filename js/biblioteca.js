(() => {
    'use strict';

    const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
    const PAGE_SIZE = 1000;

    const state = {
        areas: [],
        books: [],
        searchQuery: '',
        selectedAreaId: 'all',
        viewMode: 'trilha',
        alphaSort: 'titulo',
        collapsedAreaIds: new Set(),
        isLoading: true,
        errorMessage: ''
    };

    function getSupabaseClient() {
        return window.DavimSupabase && window.DavimSupabase.client
            ? window.DavimSupabase.client
            : null;
    }

    function normalizeText(value) {
        return String(value || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .trim();
    }

    function sanitizeColor(hex) {
        const value = String(hex || '').trim();
        return HEX_COLOR_RE.test(value) ? value : '#00B4D8';
    }

    function formatOrderNumber(ordem, fallbackIndex) {
        const num = Number.isFinite(Number(ordem)) && Number(ordem) > 0
            ? Number(ordem)
            : fallbackIndex + 1;
        return String(num).padStart(2, '0');
    }

    function getAreaMap() {
        const map = new Map();
        state.areas.forEach((area) => {
            map.set(String(area.id), area);
        });
        return map;
    }

    function getAlphaGroupKey(rawText) {
        const cleaned = normalizeText(rawText);
        if (!cleaned) return '#';
        const first = cleaned.charAt(0).toUpperCase();
        return /^[A-Z]$/.test(first) ? first : '#';
    }

    function comparePtBr(a, b) {
        return String(a || '').localeCompare(String(b || ''), 'pt-BR', {
            sensitivity: 'base',
            numeric: true
        });
    }

    async function fetchAllRows(supabase, table, columns, orderColumn) {
        const rows = [];
        let from = 0;

        while (true) {
            const { data, error } = await supabase
                .from(table)
                .select(columns)
                .order(orderColumn, { ascending: true })
                .range(from, from + PAGE_SIZE - 1);

            if (error) {
                throw error;
            }

            if (!Array.isArray(data) || data.length === 0) {
                break;
            }

            rows.push(...data);

            if (data.length < PAGE_SIZE) {
                break;
            }

            from += PAGE_SIZE;
        }

        return rows;
    }

    function initYear() {
        const yearEl = document.getElementById('currentYear');
        if (yearEl) {
            yearEl.textContent = String(new Date().getFullYear());
        }
    }

    function updateStats() {
        const statsWrap = document.getElementById('libraryStats');
        const booksEl = document.getElementById('statTotalBooks');
        const areasEl = document.getElementById('statTotalAreas');
        const subareasEl = document.getElementById('statTotalSubareas');

        if (!statsWrap) return;

        const subareaKeys = new Set();
        state.books.forEach((book) => {
            const sub = String(book.subarea || '').trim();
            if (sub) {
                subareaKeys.add(`${book.area_id}::${normalizeText(sub)}`);
            }
        });

        if (booksEl) booksEl.textContent = String(state.books.length);
        if (areasEl) areasEl.textContent = String(state.areas.length);
        if (subareasEl) subareasEl.textContent = String(subareaKeys.size);

        statsWrap.classList.toggle('is-hidden', state.books.length === 0 && state.areas.length === 0);
    }

    function getFilteredBooks() {
        const areaMap = getAreaMap();
        const queryTokens = normalizeText(state.searchQuery)
            .split(/\s+/)
            .filter(Boolean);

        return state.books.filter((book) => {
            if (state.selectedAreaId !== 'all' && String(book.area_id) !== state.selectedAreaId) {
                return false;
            }

            if (queryTokens.length === 0) {
                return true;
            }

            const area = areaMap.get(String(book.area_id));
            const searchable = normalizeText([
                book.titulo,
                book.autor,
                book.subarea,
                area ? area.nome : '',
                area ? area.subtitulo : ''
            ].join(' '));

            return queryTokens.every((token) => searchable.includes(token));
        });
    }

    function hasActiveFilters() {
        return state.searchQuery.trim().length > 0 || state.selectedAreaId !== 'all';
    }

    function resetFilters() {
        state.searchQuery = '';
        state.selectedAreaId = 'all';

        const searchInput = document.getElementById('librarySearchInput');
        if (searchInput) {
            searchInput.value = '';
        }

        updateSearchClearVisibility();
        renderAreaChips();
        renderCatalog();
    }

    function updateSearchClearVisibility() {
        const clearBtn = document.getElementById('librarySearchClearBtn');
        if (clearBtn) {
            clearBtn.classList.toggle('is-hidden', state.searchQuery.trim().length === 0);
        }
    }

    function updateViewControlsUI() {
        const modeButtons = document.querySelectorAll('[data-view-mode]');
        modeButtons.forEach((btn) => {
            const isActive = btn.dataset.viewMode === state.viewMode;
            btn.classList.toggle('active', isActive);
            btn.setAttribute('aria-pressed', String(isActive));
        });

        const alphaGroup = document.getElementById('alphaSortGroup');
        if (alphaGroup) {
            alphaGroup.classList.toggle('is-hidden', state.viewMode !== 'alfabetica');
        }

        const alphaButtons = document.querySelectorAll('[data-alpha-sort]');
        alphaButtons.forEach((btn) => {
            const isActive = btn.dataset.alphaSort === state.alphaSort;
            btn.classList.toggle('active', isActive);
            btn.setAttribute('aria-pressed', String(isActive));
        });
    }

    function updateCollapseAllButton(visibleAreaIds) {
        const wrap = document.getElementById('collapseAllWrap');
        const btn = document.getElementById('toggleAllAreasBtn');
        if (!wrap || !btn) return;

        const shouldShow = state.viewMode === 'trilha' && visibleAreaIds.length > 1;
        wrap.classList.toggle('is-hidden', !shouldShow);

        if (!shouldShow) return;

        const allCollapsed = visibleAreaIds.every((id) => state.collapsedAreaIds.has(id));
        const icon = btn.querySelector('i');
        const label = btn.querySelector('span');

        btn.setAttribute('aria-pressed', String(allCollapsed));
        if (icon) {
            icon.className = allCollapsed
                ? 'ph ph-arrows-out-line-vertical'
                : 'ph ph-arrows-in-line-vertical';
        }
        if (label) {
            label.textContent = allCollapsed ? 'Expandir áreas' : 'Recolher áreas';
        }
    }

    function renderAreaChips() {
        const container = document.getElementById('areaFilterChips');
        if (!container) return;

        container.textContent = '';

        const countByArea = new Map();
        state.books.forEach((book) => {
            const key = String(book.area_id);
            countByArea.set(key, (countByArea.get(key) || 0) + 1);
        });

        const allBtn = document.createElement('button');
        allBtn.type = 'button';
        allBtn.className = state.selectedAreaId === 'all' ? 'library-chip active' : 'library-chip';
        allBtn.setAttribute('aria-pressed', String(state.selectedAreaId === 'all'));

        const allLabel = document.createElement('span');
        allLabel.textContent = 'Todas';

        const allCount = document.createElement('span');
        allCount.className = 'library-chip-count';
        allCount.textContent = String(state.books.length);

        allBtn.appendChild(allLabel);
        allBtn.appendChild(allCount);
        allBtn.addEventListener('click', () => {
            state.selectedAreaId = 'all';
            renderAreaChips();
            renderCatalog();
        });
        container.appendChild(allBtn);

        state.areas.forEach((area, index) => {
            const areaKey = String(area.id);
            const isSelected = state.selectedAreaId === areaKey;
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = isSelected ? 'library-chip active' : 'library-chip';
            btn.setAttribute('aria-pressed', String(isSelected));
            btn.style.setProperty('--area-accent', sanitizeColor(area.cor));

            const dot = document.createElement('span');
            dot.className = 'library-chip-dot';
            dot.setAttribute('aria-hidden', 'true');

            const nameSpan = document.createElement('span');
            nameSpan.textContent = `${formatOrderNumber(area.ordem, index)}. ${area.nome}`;

            const countSpan = document.createElement('span');
            countSpan.className = 'library-chip-count';
            countSpan.textContent = String(countByArea.get(areaKey) || 0);

            btn.appendChild(dot);
            btn.appendChild(nameSpan);
            btn.appendChild(countSpan);

            btn.addEventListener('click', () => {
                state.selectedAreaId = isSelected ? 'all' : areaKey;
                state.collapsedAreaIds.delete(areaKey);
                renderAreaChips();
                renderCatalog();
            });

            container.appendChild(btn);
        });
    }

    function renderStateBox(container, options) {
        container.textContent = '';

        const box = document.createElement('div');
        box.className = options.isError ? 'library-state library-state--error' : 'library-state';

        const icon = document.createElement('i');
        icon.className = `ph ${options.iconClass}`;
        icon.setAttribute('aria-hidden', 'true');
        box.appendChild(icon);

        if (options.title) {
            const heading = document.createElement('h2');
            heading.className = 'library-state-title';
            heading.textContent = options.title;
            box.appendChild(heading);
        }

        const desc = document.createElement('p');
        desc.className = 'library-state-desc';
        desc.textContent = options.description;
        box.appendChild(desc);

        if (options.actionLabel && typeof options.onAction === 'function') {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'library-action-btn';
            if (options.actionIcon) {
                const btnIcon = document.createElement('i');
                btnIcon.className = `ph ${options.actionIcon}`;
                btnIcon.setAttribute('aria-hidden', 'true');
                btn.appendChild(btnIcon);
            }
            const btnText = document.createElement('span');
            btnText.textContent = options.actionLabel;
            btn.appendChild(btnText);
            btn.addEventListener('click', options.onAction);
            box.appendChild(btn);
        }

        container.appendChild(box);
    }

    function groupBooksBySubarea(areaBooks) {
        const subareas = [];
        const byKey = new Map();

        const sorted = [...areaBooks].sort((a, b) => {
            const orderDiff = (Number(a.ordem) || 0) - (Number(b.ordem) || 0);
            if (orderDiff !== 0) return orderDiff;
            return comparePtBr(a.titulo, b.titulo);
        });

        sorted.forEach((book) => {
            const label = String(book.subarea || '').trim() || 'Geral';
            const key = normalizeText(label);
            let group = byKey.get(key);
            if (!group) {
                group = { name: label, books: [] };
                byKey.set(key, group);
                subareas.push(group);
            }
            group.books.push(book);
        });

        return subareas;
    }

    function renderProgressiveView(container, filteredBooks) {
        const booksByArea = new Map();
        filteredBooks.forEach((book) => {
            const key = String(book.area_id);
            if (!booksByArea.has(key)) {
                booksByArea.set(key, []);
            }
            booksByArea.get(key).push(book);
        });

        const visibleAreas = state.areas.filter((area) => booksByArea.has(String(area.id)));
        const forceExpanded = state.searchQuery.trim().length > 0 || state.selectedAreaId !== 'all';

        const visibleAreaIds = visibleAreas.map((area) => String(area.id));
        updateCollapseAllButton(visibleAreaIds);

        container.textContent = '';

        visibleAreas.forEach((area) => {
            const areaKey = String(area.id);
            const areaBooks = booksByArea.get(areaKey) || [];
            const areaIndex = state.areas.findIndex((item) => String(item.id) === areaKey);
            const isCollapsed = !forceExpanded && state.collapsedAreaIds.has(areaKey);

            const card = document.createElement('article');
            card.className = isCollapsed ? 'library-area-card is-collapsed' : 'library-area-card';
            card.style.setProperty('--area-accent', sanitizeColor(area.cor));

            const bodyId = `library-area-body-${areaKey}`;

            const headerBtn = document.createElement('button');
            headerBtn.type = 'button';
            headerBtn.className = 'library-area-header';
            headerBtn.setAttribute('aria-expanded', String(!isCollapsed));
            headerBtn.setAttribute('aria-controls', bodyId);

            const heading = document.createElement('div');
            heading.className = 'library-area-heading';

            const orderBadge = document.createElement('span');
            orderBadge.className = 'library-area-order';
            orderBadge.textContent = formatOrderNumber(area.ordem, areaIndex);

            const titles = document.createElement('div');
            titles.className = 'library-area-titles';

            const h2 = document.createElement('h2');
            h2.className = 'library-area-title';
            h2.textContent = area.nome || 'Área sem nome';
            titles.appendChild(h2);

            if (area.subtitulo) {
                const sub = document.createElement('p');
                sub.className = 'library-area-sub';
                sub.textContent = area.subtitulo;
                titles.appendChild(sub);
            }

            heading.appendChild(orderBadge);
            heading.appendChild(titles);

            const headerRight = document.createElement('div');
            headerRight.className = 'library-area-header-right';

            const countBadge = document.createElement('span');
            countBadge.className = 'library-area-count';
            countBadge.textContent = `${areaBooks.length} ${areaBooks.length === 1 ? 'título' : 'títulos'}`;

            const chevronWrap = document.createElement('span');
            chevronWrap.className = 'library-area-chevron';
            chevronWrap.setAttribute('aria-hidden', 'true');
            const chevronIcon = document.createElement('i');
            chevronIcon.className = 'ph ph-caret-down';
            chevronWrap.appendChild(chevronIcon);

            headerRight.appendChild(countBadge);
            headerRight.appendChild(chevronWrap);

            headerBtn.appendChild(heading);
            headerBtn.appendChild(headerRight);

            headerBtn.addEventListener('click', () => {
                const nowCollapsed = card.classList.toggle('is-collapsed');
                headerBtn.setAttribute('aria-expanded', String(!nowCollapsed));
                if (nowCollapsed) {
                    state.collapsedAreaIds.add(areaKey);
                } else {
                    state.collapsedAreaIds.delete(areaKey);
                }
                updateCollapseAllButton(visibleAreaIds);
            });

            const body = document.createElement('div');
            body.id = bodyId;
            body.className = 'library-area-body';

            const subareas = groupBooksBySubarea(areaBooks);

            subareas.forEach((subarea) => {
                const subSection = document.createElement('div');
                subSection.className = 'library-subarea';

                const subHeader = document.createElement('div');
                subHeader.className = 'library-subarea-header';

                const subTitle = document.createElement('h3');
                subTitle.className = 'library-subarea-title';
                subTitle.textContent = subarea.name;

                const subCount = document.createElement('span');
                subCount.className = 'library-subarea-count';
                subCount.textContent = `${subarea.books.length} ${subarea.books.length === 1 ? 'livro' : 'livros'}`;

                subHeader.appendChild(subTitle);
                subHeader.appendChild(subCount);

                const ul = document.createElement('ul');
                ul.className = 'library-book-list';

                subarea.books.forEach((book) => {
                    const li = document.createElement('li');
                    li.className = 'library-book-item';

                    const titleEl = document.createElement('span');
                    titleEl.className = 'library-book-title';
                    titleEl.textContent = book.titulo || 'Título não informado';
                    li.appendChild(titleEl);

                    const authorText = String(book.autor || '').trim();
                    if (authorText) {
                        const authorEl = document.createElement('span');
                        authorEl.className = 'library-book-author';
                        authorEl.textContent = authorText;
                        li.appendChild(authorEl);
                    }

                    ul.appendChild(li);
                });

                subSection.appendChild(subHeader);
                subSection.appendChild(ul);
                body.appendChild(subSection);
            });

            card.appendChild(headerBtn);
            card.appendChild(body);
            container.appendChild(card);
        });
    }

    function renderAlphabeticalView(container, filteredBooks) {
        updateCollapseAllButton([]);

        const areaMap = getAreaMap();
        const sortByAuthor = state.alphaSort === 'autor';

        const sorted = [...filteredBooks].sort((a, b) => {
            if (sortByAuthor) {
                const authA = String(a.autor || '').trim();
                const authB = String(b.autor || '').trim();
                if (!authA && authB) return 1;
                if (authA && !authB) return -1;
                const authCmp = comparePtBr(authA, authB);
                if (authCmp !== 0) return authCmp;
            }
            return comparePtBr(a.titulo, b.titulo);
        });

        const groups = [];
        const groupMap = new Map();

        sorted.forEach((book) => {
            const keySource = sortByAuthor
                ? (String(book.autor || '').trim() ? getAlphaGroupKey(book.autor) : 'Sem autor especificado')
                : getAlphaGroupKey(book.titulo);

            let group = groupMap.get(keySource);
            if (!group) {
                group = { label: keySource, books: [] };
                groupMap.set(keySource, group);
                groups.push(group);
            }
            group.books.push(book);
        });

        container.textContent = '';

        groups.forEach((group) => {
            const section = document.createElement('section');
            section.className = 'library-alpha-group';

            const heading = document.createElement('div');
            heading.className = 'library-alpha-heading';

            const letter = document.createElement('h2');
            letter.className = 'library-alpha-letter';
            letter.textContent = group.label;

            const count = document.createElement('span');
            count.className = 'library-alpha-count';
            count.textContent = `${group.books.length} ${group.books.length === 1 ? 'título' : 'títulos'}`;

            heading.appendChild(letter);
            heading.appendChild(count);

            const ul = document.createElement('ul');
            ul.className = 'library-alpha-list';

            group.books.forEach((book) => {
                const area = areaMap.get(String(book.area_id));
                const li = document.createElement('li');
                li.className = 'library-alpha-item';
                li.style.setProperty('--area-accent', sanitizeColor(area ? area.cor : ''));

                const main = document.createElement('div');
                main.className = 'library-alpha-main';

                const authorText = String(book.autor || '').trim();

                if (sortByAuthor) {
                    const authorEl = document.createElement('span');
                    authorEl.className = 'library-book-title';
                    authorEl.textContent = authorText || 'Sem autor especificado';

                    const titleEl = document.createElement('span');
                    titleEl.className = 'library-book-author';
                    titleEl.textContent = book.titulo || 'Título não informado';

                    main.appendChild(authorEl);
                    main.appendChild(titleEl);
                } else {
                    const titleEl = document.createElement('span');
                    titleEl.className = 'library-book-title';
                    titleEl.textContent = book.titulo || 'Título não informado';
                    main.appendChild(titleEl);

                    if (authorText) {
                        const authorEl = document.createElement('span');
                        authorEl.className = 'library-book-author';
                        authorEl.textContent = authorText;
                        main.appendChild(authorEl);
                    }
                }

                const tags = document.createElement('div');
                tags.className = 'library-alpha-tags';

                if (area) {
                    const areaTag = document.createElement('span');
                    areaTag.className = 'library-alpha-area-tag';

                    const dot = document.createElement('span');
                    dot.className = 'library-chip-dot';
                    dot.setAttribute('aria-hidden', 'true');

                    const areaName = document.createElement('span');
                    areaName.textContent = area.nome;

                    areaTag.appendChild(dot);
                    areaTag.appendChild(areaName);
                    tags.appendChild(areaTag);
                }

                const subText = String(book.subarea || '').trim();
                if (subText) {
                    const subTag = document.createElement('span');
                    subTag.className = 'library-alpha-sub-tag';
                    subTag.textContent = subText;
                    tags.appendChild(subTag);
                }

                li.appendChild(main);
                li.appendChild(tags);
                ul.appendChild(li);
            });

            section.appendChild(heading);
            section.appendChild(ul);
            container.appendChild(section);
        });
    }

    function renderCatalog() {
        const container = document.getElementById('libraryCatalog');
        const counterEl = document.getElementById('libraryCounter');
        const resetInlineBtn = document.getElementById('resetFiltersInlineBtn');

        if (!container) return;

        if (state.isLoading) {
            if (counterEl) counterEl.textContent = 'Carregando acervo...';
            if (resetInlineBtn) resetInlineBtn.classList.add('is-hidden');
            updateCollapseAllButton([]);
            renderStateBox(container, {
                iconClass: 'ph-spinner library-spinner',
                description: 'Carregando livros da biblioteca...'
            });
            return;
        }

        if (state.errorMessage) {
            if (counterEl) counterEl.textContent = 'Não foi possível carregar o acervo.';
            if (resetInlineBtn) resetInlineBtn.classList.add('is-hidden');
            updateCollapseAllButton([]);
            renderStateBox(container, {
                isError: true,
                iconClass: 'ph-warning-circle',
                title: 'Erro ao carregar a biblioteca',
                description: state.errorMessage,
                actionLabel: 'Tentar novamente',
                actionIcon: 'ph-arrows-clockwise',
                onAction: loadLibraryData
            });
            return;
        }

        if (state.books.length === 0) {
            if (counterEl) counterEl.textContent = 'Exibindo 0 de 0 títulos';
            if (resetInlineBtn) resetInlineBtn.classList.add('is-hidden');
            updateCollapseAllButton([]);
            renderStateBox(container, {
                iconClass: 'ph-books',
                title: 'Acervo em preparação',
                description: 'Nenhum livro foi cadastrado na biblioteca ainda.'
            });
            return;
        }

        const filteredBooks = getFilteredBooks();
        const total = state.books.length;
        const shown = filteredBooks.length;

        if (counterEl) {
            counterEl.textContent = `Exibindo ${shown} de ${total} ${total === 1 ? 'título' : 'títulos'}`;
        }

        if (resetInlineBtn) {
            resetInlineBtn.classList.toggle('is-hidden', !hasActiveFilters());
        }

        if (shown === 0) {
            updateCollapseAllButton([]);
            renderStateBox(container, {
                iconClass: 'ph-magnifying-glass',
                title: 'Nenhum título encontrado',
                description: 'Não encontramos livros correspondentes à busca ou ao filtro selecionado.',
                actionLabel: 'Limpar filtros',
                actionIcon: 'ph-arrow-counter-clockwise',
                onAction: resetFilters
            });
            return;
        }

        if (state.viewMode === 'alfabetica') {
            renderAlphabeticalView(container, filteredBooks);
        } else {
            renderProgressiveView(container, filteredBooks);
        }
    }

    async function loadLibraryData() {
        const supabase = getSupabaseClient();
        state.isLoading = true;
        state.errorMessage = '';
        renderCatalog();

        if (!supabase) {
            state.isLoading = false;
            state.errorMessage = 'Cliente Supabase indisponível. Recarregue a página e tente novamente.';
            renderCatalog();
            return;
        }

        try {
            const [areas, books] = await Promise.all([
                fetchAllRows(supabase, 'biblioteca_areas', 'id, ordem, nome, subtitulo, cor', 'ordem'),
                fetchAllRows(supabase, 'biblioteca_livros', 'id, area_id, subarea, ordem, autor, titulo', 'ordem')
            ]);

            state.areas = areas.sort((a, b) => (Number(a.ordem) || 0) - (Number(b.ordem) || 0));
            state.books = books;
            state.isLoading = false;

            updateStats();
            renderAreaChips();
            renderCatalog();
        } catch (err) {
            console.error('Erro ao carregar biblioteca:', err);
            state.isLoading = false;
            state.errorMessage = 'Não foi possível consultar o catálogo no momento. Tente novamente em instantes.';
            renderCatalog();
        }
    }

    function initEvents() {
        const searchInput = document.getElementById('librarySearchInput');
        const clearSearchBtn = document.getElementById('librarySearchClearBtn');
        const resetInlineBtn = document.getElementById('resetFiltersInlineBtn');
        const toggleAllBtn = document.getElementById('toggleAllAreasBtn');
        const modeButtons = Array.from(document.querySelectorAll('[data-view-mode]'));
        const alphaButtons = Array.from(document.querySelectorAll('[data-alpha-sort]'));

        if (searchInput) {
            searchInput.addEventListener('input', (event) => {
                state.searchQuery = event.target.value || '';
                updateSearchClearVisibility();
                renderCatalog();
            });
        }

        if (clearSearchBtn) {
            clearSearchBtn.addEventListener('click', () => {
                state.searchQuery = '';
                if (searchInput) {
                    searchInput.value = '';
                    searchInput.focus();
                }
                updateSearchClearVisibility();
                renderCatalog();
            });
        }

        if (resetInlineBtn) {
            resetInlineBtn.addEventListener('click', resetFilters);
        }

        modeButtons.forEach((btn) => {
            btn.addEventListener('click', () => {
                const nextMode = btn.dataset.viewMode;
                if (!nextMode || nextMode === state.viewMode) return;
                state.viewMode = nextMode;
                updateViewControlsUI();
                renderCatalog();
            });
        });

        alphaButtons.forEach((btn) => {
            btn.addEventListener('click', () => {
                const nextSort = btn.dataset.alphaSort;
                if (!nextSort || nextSort === state.alphaSort) return;
                state.alphaSort = nextSort;
                updateViewControlsUI();
                renderCatalog();
            });
        });

        if (toggleAllBtn) {
            toggleAllBtn.addEventListener('click', () => {
                const filteredBooks = getFilteredBooks();
                const visibleIds = Array.from(new Set(filteredBooks.map((b) => String(b.area_id))));
                if (visibleIds.length === 0) return;

                const allCollapsed = visibleIds.every((id) => state.collapsedAreaIds.has(id));
                if (allCollapsed) {
                    visibleIds.forEach((id) => state.collapsedAreaIds.delete(id));
                } else {
                    visibleIds.forEach((id) => state.collapsedAreaIds.add(id));
                }
                renderCatalog();
            });
        }
    }

    document.addEventListener('DOMContentLoaded', () => {
        initYear();
        updateViewControlsUI();
        initEvents();
        loadLibraryData();
    });
})();
