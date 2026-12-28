(() => {
    'use strict';

    const COPY_DEFAULT_LABEL = 'Copiar Ficha';
    const COPY_SUCCESS_LABEL = 'Copiado!';
    const DEFAULT_WHATSAPP_NUMBER = '553597198854';
    const DEFAULT_WHATSAPP_GREETING = 'Olá, Davim Studio! Gostaria de solicitar um orçamento técnico.';
    const PORTFOLIO_PAGE_SIZE = 9;
    const SUPABASE_FETCH_BATCH = 1000;

    const state = {
        whatsappDigits: DEFAULT_WHATSAPP_NUMBER,
        projects: [],
        activeCategory: 'Todas',
        portfolioVisibleCount: PORTFOLIO_PAGE_SIZE,
        activeTabId: 'tab-servicos',
        isScopeSheetVisible: false,
        modalImages: [],
        modalIndex: 0,
        lastFocusedElement: null,
        filledTextFields: {
            client: false,
            details: false,
            referenceLink: false
        },
        copyResetTimer: null
    };

    function prefersReducedMotion() {
        return Boolean(
            window.matchMedia &&
            window.matchMedia('(prefers-reduced-motion: reduce)').matches
        );
    }

    function getGsap() {
        if (prefersReducedMotion()) return null;
        return typeof window.gsap !== 'undefined' ? window.gsap : null;
    }

    function animateTabEntrance(panel) {
        const gsap = getGsap();
        if (!gsap || !panel) return;

        const targets = panel.querySelectorAll(
            '.section-title, .section-intro, .subsection-title, .card, .mantra-box, .bio-card, .scope-notice, .services-cta-bar, .scope-step, .scope-sheet, .faq-item'
        );
        if (targets.length === 0) return;

        gsap.killTweensOf(targets);
        gsap.fromTo(
            targets,
            { opacity: 0, y: 16 },
            {
                opacity: 1,
                y: 0,
                duration: 0.4,
                stagger: 0.05,
                ease: 'power2.out',
                clearProps: 'transform,opacity'
            }
        );
    }

    function getSupabaseClient() {
        return window.DavimSupabase && window.DavimSupabase.client
            ? window.DavimSupabase.client
            : null;
    }

    function normalizeWhatsAppDigits(raw) {
        const digits = String(raw || '').replace(/\D/g, '');
        if (!digits) return '';
        if (digits.length === 10 || digits.length === 11) {
            return `55${digits}`;
        }
        return digits;
    }

    function buildWhatsAppUrl(digits, message) {
        if (!digits) return '';
        const text = encodeURIComponent(message || DEFAULT_WHATSAPP_GREETING);
        return `https://wa.me/${digits}?text=${text}`;
    }

    function extractProjectImages(project) {
        if (!project) return [];

        if (Array.isArray(project.imagens)) {
            return project.imagens.filter((url) => typeof url === 'string' && url.trim().length > 0);
        }

        if (typeof project.imagens === 'string' && project.imagens.trim().length > 0) {
            try {
                const parsed = JSON.parse(project.imagens);
                if (Array.isArray(parsed)) {
                    return parsed.filter((url) => typeof url === 'string' && url.trim().length > 0);
                }
            } catch (_err) {
                return [project.imagens.trim()];
            }
        }

        const fallback = project.imagem_capa || project.imagem_url || project.capa;
        return typeof fallback === 'string' && fallback.trim().length > 0 ? [fallback.trim()] : [];
    }

    function formatSoftwareTitle(softwareName, rawVersion) {
        const value = String(rawVersion || '').trim();
        if (!value) return '';
        if (value.toLowerCase().startsWith(softwareName.toLowerCase())) {
            return value;
        }
        return `${softwareName} ${value}`;
    }

    /* =========================================
       1. RODAPÉ & ANO DINÂMICO
       ========================================= */
    function initYear() {
        const yearEl = document.getElementById('currentYear');
        if (yearEl) {
            yearEl.textContent = String(new Date().getFullYear());
        }
    }

    /* =========================================
       2. CARROSSEL DO BANNER
       ========================================= */
    function initSlider() {
        const banner = document.querySelector('.banner-container');
        const sliderTrack = document.getElementById('sliderTrack');
        const prevBtn = document.getElementById('prevSlideBtn');
        const nextBtn = document.getElementById('nextSlideBtn');

        if (!sliderTrack) return;

        const slides = sliderTrack.querySelectorAll('.slide');
        const totalSlides = slides.length;
        if (totalSlides <= 1) return;

        let currentSlide = 0;
        let autoPlayInterval = null;

        function renderSlide() {
            sliderTrack.style.transform = `translateX(-${currentSlide * 100}%)`;
        }

        function moveSlide(direction) {
            currentSlide = (currentSlide + direction + totalSlides) % totalSlides;
            renderSlide();
            resetAutoPlay();
        }

        function stopAutoPlay() {
            if (autoPlayInterval) {
                clearInterval(autoPlayInterval);
                autoPlayInterval = null;
            }
        }

        function startAutoPlay() {
            stopAutoPlay();
            autoPlayInterval = setInterval(() => {
                currentSlide = (currentSlide + 1) % totalSlides;
                renderSlide();
            }, 5000);
        }

        function resetAutoPlay() {
            startAutoPlay();
        }

        if (prevBtn) {
            prevBtn.addEventListener('click', () => moveSlide(-1));
        }

        if (nextBtn) {
            nextBtn.addEventListener('click', () => moveSlide(1));
        }

        if (banner) {
            banner.addEventListener('mouseenter', stopAutoPlay);
            banner.addEventListener('mouseleave', startAutoPlay);
            banner.addEventListener('focusin', stopAutoPlay);
            banner.addEventListener('focusout', startAutoPlay);
        }

        startAutoPlay();
    }

    /* =========================================
       3. NAVEGAÇÃO POR ABAS (ACESSÍVEL + HASH + GSAP)
       ========================================= */
    function initTabs() {
        const buttons = Array.from(document.querySelectorAll('.nav-btn[data-tab]'));
        const panels = Array.from(document.querySelectorAll('.tab-content'));

        function activateTab(tabId, updateHash, shouldAnimate) {
            const targetPanel = document.getElementById(tabId);
            const targetBtn = buttons.find((btn) => btn.dataset.tab === tabId);
            if (!targetPanel || !targetBtn) return;

            const wasActive = targetPanel.classList.contains('active');
            state.activeTabId = tabId;

            panels.forEach((panel) => {
                panel.classList.toggle('active', panel.id === tabId);
            });

            buttons.forEach((btn) => {
                const isSelected = btn.dataset.tab === tabId;
                btn.classList.toggle('active', isSelected);
                btn.setAttribute('aria-selected', String(isSelected));
            });

            syncScopeMobileBarVisibility();

            if (updateHash && window.history && window.history.replaceState) {
                window.history.replaceState(null, '', `#${tabId}`);
            }

            if (shouldAnimate && !wasActive) {
                animateTabEntrance(targetPanel);
            }
        }

        buttons.forEach((btn) => {
            btn.addEventListener('click', () => {
                activateTab(btn.dataset.tab, true, true);
            });
        });

        const tabTriggers = Array.from(document.querySelectorAll('[data-go-tab]'));
        tabTriggers.forEach((trigger) => {
            trigger.addEventListener('click', () => {
                const targetTab = trigger.dataset.goTab;
                if (!targetTab) return;
                activateTab(targetTab, true, true);
                const navWrapper = document.querySelector('.nav-wrapper');
                if (navWrapper) {
                    navWrapper.scrollIntoView({
                        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
                        block: 'start'
                    });
                }
            });
        });

        const initialHash = window.location.hash.replace('#', '');
        if (initialHash) {
            const matched = buttons.find(
                (btn) => btn.dataset.tab === initialHash || btn.dataset.tab === `tab-${initialHash}`
            );
            if (matched) {
                activateTab(matched.dataset.tab, false, true);
                return;
            }
        }

        const initialPanel = panels.find((panel) => panel.classList.contains('active'));
        if (initialPanel) {
            animateTabEntrance(initialPanel);
        }
    }

    /* =========================================
       4. MONTADOR DE ESCOPO INTERATIVO, CÓPIA E WHATSAPP
       ========================================= */
    function readScopeState() {
        const builder = document.getElementById('scopeBuilder');
        if (!builder) {
            return {
                services: [],
                formats: [],
                reference: '',
                urgency: '',
                client: '',
                details: '',
                referenceLink: '',
                sendFilesWhatsapp: false
            };
        }

        const services = Array.from(
            builder.querySelectorAll('input[name="scopeService"]:checked')
        ).map((input) => input.value);

        const formats = Array.from(
            builder.querySelectorAll('input[name="scopeFormat"]:checked')
        ).map((input) => input.value);

        const referenceInput = builder.querySelector('input[name="scopeReference"]:checked');
        const urgencyInput = builder.querySelector('input[name="scopeUrgency"]:checked');
        const clientInput = document.getElementById('scopeClient');
        const detailsInput = document.getElementById('scopeDetails');
        const referenceLinkInput = document.getElementById('scopeReferenceLink');
        const sendFilesInput = document.getElementById('scopeSendFilesWhatsapp');

        return {
            services,
            formats,
            reference: referenceInput ? referenceInput.value : '',
            urgency: urgencyInput ? urgencyInput.value : '',
            client: clientInput ? clientInput.value.trim() : '',
            details: detailsInput ? detailsInput.value.trim() : '',
            referenceLink: referenceLinkInput ? referenceLinkInput.value.trim() : '',
            sendFilesWhatsapp: Boolean(sendFilesInput && sendFilesInput.checked)
        };
    }

    function countScopeItems(scope) {
        return (
            scope.services.length +
            scope.formats.length +
            (scope.reference ? 1 : 0) +
            (scope.urgency ? 1 : 0) +
            (scope.client ? 1 : 0) +
            (scope.details ? 1 : 0) +
            (scope.referenceLink ? 1 : 0) +
            (scope.sendFilesWhatsapp ? 1 : 0)
        );
    }

    function buildScopeMessage(scope) {
        if (countScopeItems(scope) === 0) {
            return DEFAULT_WHATSAPP_GREETING;
        }

        const sections = [DEFAULT_WHATSAPP_GREETING];

        if (scope.client) {
            sections.push(`*Cliente:* ${scope.client}`);
        }

        if (scope.services.length > 0) {
            const serviceLines = scope.services.map((item) => `- ${item}`).join('\n');
            sections.push(`*Serviços desejados:*\n${serviceLines}`);
        }

        if (scope.formats.length > 0) {
            sections.push(`*Formatos de entrega:*\n${scope.formats.join(', ')}`);
        }

        if (scope.reference) {
            sections.push(`*O que já possuo:*\n${scope.reference}`);
        }

        if (scope.urgency) {
            sections.push(`*Urgência:*\n${scope.urgency}`);
        }

        if (scope.details) {
            sections.push(`*Descrição da demanda:*\n${scope.details}`);
        }

        const referenceLines = [];
        if (scope.referenceLink) {
            referenceLines.push(`- Link: ${scope.referenceLink}`);
        }
        if (scope.sendFilesWhatsapp) {
            referenceLines.push('- Vou enviar fotos/arquivos diretamente no WhatsApp');
        }
        if (referenceLines.length > 0) {
            sections.push(`*Referências / Arquivos:*\n${referenceLines.join('\n')}`);
        }

        return sections.join('\n\n');
    }

    function createScopeSheetGroup(groupKey, iconClass, labelText) {
        const group = document.createElement('div');
        group.className = 'scope-sheet-group';
        group.dataset.scopeGroup = groupKey;

        const label = document.createElement('div');
        label.className = 'scope-sheet-label';

        const icon = document.createElement('i');
        icon.className = `ph ${iconClass}`;
        icon.setAttribute('aria-hidden', 'true');

        const text = document.createElement('span');
        text.textContent = labelText;

        label.appendChild(icon);
        label.appendChild(text);
        group.appendChild(label);

        return group;
    }

    function animateScopeFeedback(options) {
        const gsap = getGsap();
        if (!gsap) return;

        const sheet = document.querySelector('.scope-sheet');
        const badge = document.getElementById('scopeCountBadge');
        const emptyEl = document.getElementById('scopeSheetEmpty');
        const listEl = document.getElementById('scopeSheetList');

        if (badge) {
            gsap.killTweensOf(badge);
            gsap.fromTo(
                badge,
                { scale: 1.18 },
                { scale: 1, duration: 0.3, ease: 'power2.out', clearProps: 'transform' }
            );
        }

        if (sheet) {
            gsap.killTweensOf(sheet, 'boxShadow');
            gsap.fromTo(
                sheet,
                { boxShadow: '0 0 0 3px rgba(0, 180, 216, 0.42), 0 18px 34px -12px rgba(15, 23, 42, 0.45)' },
                {
                    boxShadow: '0 0 0 1px rgba(0, 180, 216, 0.16), 0 18px 34px -12px rgba(15, 23, 42, 0.45)',
                    duration: 0.4,
                    ease: 'power2.out',
                    clearProps: 'boxShadow'
                }
            );
        }

        if (options.isEmpty && emptyEl) {
            gsap.killTweensOf(emptyEl);
            gsap.fromTo(
                emptyEl,
                { opacity: 0, y: 10 },
                { opacity: 1, y: 0, duration: 0.32, ease: 'power2.out', clearProps: 'transform,opacity' }
            );
            return;
        }

        if (!listEl) return;

        if (options.addedValue && options.changedGroup) {
            const matchingGroup = listEl.querySelector(
                `[data-scope-group="${options.changedGroup}"]`
            );
            const matchingItem = matchingGroup
                ? Array.from(matchingGroup.querySelectorAll('[data-scope-value]')).find(
                    (el) => el.dataset.scopeValue === options.addedValue
                )
                : null;
            const target = matchingItem || matchingGroup;

            if (target) {
                gsap.killTweensOf(target);
                gsap.fromTo(
                    target,
                    { opacity: 0, x: -10, scale: 0.95 },
                    {
                        opacity: 1,
                        x: 0,
                        scale: 1,
                        duration: 0.32,
                        ease: 'power2.out',
                        clearProps: 'transform,opacity'
                    }
                );
                return;
            }
        }

        if (options.changedGroup) {
            const groupEl = listEl.querySelector(`[data-scope-group="${options.changedGroup}"]`);
            const target = groupEl || listEl;
            gsap.killTweensOf(target);
            gsap.fromTo(
                target,
                { opacity: 0.65, x: 4 },
                {
                    opacity: 1,
                    x: 0,
                    duration: 0.28,
                    ease: 'power2.out',
                    clearProps: 'transform,opacity'
                }
            );
        }
    }

    function renderScopeSheet(options) {
        const opts = options || {};
        const emptyEl = document.getElementById('scopeSheetEmpty');
        const listEl = document.getElementById('scopeSheetList');
        const badgeEl = document.getElementById('scopeCountBadge');
        const clearBtn = document.getElementById('clearScopeBtn');
        const previewEl = document.getElementById('scopeMessagePreview');

        if (!emptyEl || !listEl) return;

        const scope = readScopeState();
        const totalItems = countScopeItems(scope);
        const isEmpty = totalItems === 0;
        const message = buildScopeMessage(scope);

        const countLabel = totalItems === 1 ? '1 item' : `${totalItems} itens`;

        if (badgeEl) {
            badgeEl.textContent = countLabel;
        }

        const mobileCountEl = document.getElementById('scopeMobileCount');
        if (mobileCountEl) {
            mobileCountEl.textContent = countLabel;
        }

        if (clearBtn) {
            clearBtn.classList.toggle('is-hidden', isEmpty);
        }

        emptyEl.classList.toggle('is-hidden', !isEmpty);
        listEl.classList.toggle('is-hidden', isEmpty);
        listEl.textContent = '';

        if (!isEmpty) {
            if (scope.client) {
                const group = createScopeSheetGroup('client', 'ph-user', 'Cliente');
                const value = document.createElement('div');
                value.className = 'scope-sheet-value';
                value.dataset.scopeValue = 'client';

                const icon = document.createElement('i');
                icon.className = 'ph ph-identification-card';
                icon.setAttribute('aria-hidden', 'true');

                const text = document.createElement('span');
                text.textContent = scope.client;

                value.appendChild(icon);
                value.appendChild(text);
                group.appendChild(value);
                listEl.appendChild(group);
            }

            if (scope.services.length > 0) {
                const group = createScopeSheetGroup('services', 'ph-cube', 'Serviços desejados');
                const ul = document.createElement('ul');
                ul.className = 'scope-sheet-items';

                scope.services.forEach((service) => {
                    const li = document.createElement('li');
                    li.className = 'scope-sheet-item';
                    li.dataset.scopeValue = service;

                    const icon = document.createElement('i');
                    icon.className = 'ph ph-check-circle';
                    icon.setAttribute('aria-hidden', 'true');

                    const span = document.createElement('span');
                    span.textContent = service;

                    li.appendChild(icon);
                    li.appendChild(span);
                    ul.appendChild(li);
                });

                group.appendChild(ul);
                listEl.appendChild(group);
            }

            if (scope.formats.length > 0) {
                const group = createScopeSheetGroup('formats', 'ph-export', 'Formatos de entrega');
                const tags = document.createElement('div');
                tags.className = 'scope-sheet-tags';

                scope.formats.forEach((format) => {
                    const tag = document.createElement('span');
                    tag.className = 'scope-sheet-tag';
                    tag.dataset.scopeValue = format;
                    tag.textContent = format;
                    tags.appendChild(tag);
                });

                group.appendChild(tags);
                listEl.appendChild(group);
            }

            if (scope.reference) {
                const group = createScopeSheetGroup('reference', 'ph-folder-open', 'O que você já possui');
                const value = document.createElement('div');
                value.className = 'scope-sheet-value';
                value.dataset.scopeValue = scope.reference;

                const icon = document.createElement('i');
                icon.className = 'ph ph-caret-right';
                icon.setAttribute('aria-hidden', 'true');

                const text = document.createElement('span');
                text.textContent = scope.reference;

                value.appendChild(icon);
                value.appendChild(text);
                group.appendChild(value);
                listEl.appendChild(group);
            }

            if (scope.urgency) {
                const group = createScopeSheetGroup('urgency', 'ph-clock', 'Urgência');
                const value = document.createElement('div');
                value.className = 'scope-sheet-value';
                value.dataset.scopeValue = scope.urgency;

                const icon = document.createElement('i');
                icon.className = 'ph ph-lightning';
                icon.setAttribute('aria-hidden', 'true');

                const text = document.createElement('span');
                text.textContent = scope.urgency;

                value.appendChild(icon);
                value.appendChild(text);
                group.appendChild(value);
                listEl.appendChild(group);
            }

            if (scope.details) {
                const group = createScopeSheetGroup('details', 'ph-note-pencil', 'Descrição da demanda');
                const notes = document.createElement('p');
                notes.className = 'scope-sheet-notes';
                notes.dataset.scopeValue = 'details';
                notes.textContent = scope.details;
                group.appendChild(notes);
                listEl.appendChild(group);
            }

            if (scope.referenceLink || scope.sendFilesWhatsapp) {
                const group = createScopeSheetGroup('references', 'ph-paperclip', 'Referências / Arquivos');
                const ul = document.createElement('ul');
                ul.className = 'scope-sheet-items';

                if (scope.referenceLink) {
                    const li = document.createElement('li');
                    li.className = 'scope-sheet-item';
                    li.dataset.scopeValue = 'referenceLink';

                    const icon = document.createElement('i');
                    icon.className = 'ph ph-link';
                    icon.setAttribute('aria-hidden', 'true');

                    const span = document.createElement('span');
                    span.textContent = scope.referenceLink;

                    li.appendChild(icon);
                    li.appendChild(span);
                    ul.appendChild(li);
                }

                if (scope.sendFilesWhatsapp) {
                    const li = document.createElement('li');
                    li.className = 'scope-sheet-item';
                    li.dataset.scopeValue = 'sendFilesWhatsapp';

                    const icon = document.createElement('i');
                    icon.className = 'ph ph-whatsapp-logo';
                    icon.setAttribute('aria-hidden', 'true');

                    const span = document.createElement('span');
                    span.textContent = 'Fotos/arquivos serão enviados no WhatsApp';

                    li.appendChild(icon);
                    li.appendChild(span);
                    ul.appendChild(li);
                }

                group.appendChild(ul);
                listEl.appendChild(group);
            }
        }

        if (previewEl) {
            previewEl.textContent = message;
        }

        syncWhatsAppLinks(message);

        if (opts.animate) {
            animateScopeFeedback({
                isEmpty,
                changedGroup: opts.changedGroup || '',
                addedValue: opts.addedValue || ''
            });
        }
    }

    function syncScopeMobileBarVisibility() {
        const bar = document.getElementById('scopeMobileBar');
        if (!bar) return;

        const isCompactViewport = Boolean(
            window.matchMedia && window.matchMedia('(max-width: 1024px)').matches
        );
        const shouldShow = (
            isCompactViewport
            && state.activeTabId === 'tab-pedir'
            && !state.isScopeSheetVisible
        );

        bar.classList.toggle('is-hidden', !shouldShow);
        document.body.classList.toggle('scope-bar-visible', shouldShow);
    }

    function initScopeMobileBar() {
        const sheet = document.getElementById('scopeSheet');
        const viewBtn = document.getElementById('scopeMobileViewBtn');

        if (viewBtn && sheet) {
            viewBtn.addEventListener('click', () => {
                sheet.scrollIntoView({
                    behavior: prefersReducedMotion() ? 'auto' : 'smooth',
                    block: 'start'
                });
            });
        }

        if (sheet && typeof window.IntersectionObserver === 'function') {
            const observer = new IntersectionObserver(
                (entries) => {
                    const entry = entries[0];
                    state.isScopeSheetVisible = Boolean(entry && entry.isIntersecting);
                    syncScopeMobileBarVisibility();
                },
                { threshold: 0.12 }
            );
            observer.observe(sheet);
        }

        if (window.matchMedia) {
            const mediaQuery = window.matchMedia('(max-width: 1024px)');
            if (typeof mediaQuery.addEventListener === 'function') {
                mediaQuery.addEventListener('change', syncScopeMobileBarVisibility);
            }
        }

        syncScopeMobileBarVisibility();
    }

    function syncWhatsAppLinks(prebuiltMessage) {
        const floatingBtn = document.getElementById('floatingWhatsappBtn');
        const sendBtn = document.getElementById('sendWhatsappBtn');
        const mobileSendBtn = document.getElementById('scopeMobileSendBtn');
        const digits = state.whatsappDigits || DEFAULT_WHATSAPP_NUMBER;

        if (floatingBtn) {
            floatingBtn.href = buildWhatsAppUrl(digits, DEFAULT_WHATSAPP_GREETING);
            floatingBtn.classList.remove('is-disabled');
            floatingBtn.removeAttribute('aria-disabled');
        }

        if (sendBtn || mobileSendBtn) {
            const message = typeof prebuiltMessage === 'string'
                ? prebuiltMessage
                : buildScopeMessage(readScopeState());
            const scopeUrl = buildWhatsAppUrl(digits, message);

            if (sendBtn) {
                sendBtn.href = scopeUrl;
                sendBtn.classList.remove('is-disabled');
                sendBtn.removeAttribute('aria-disabled');
            }

            if (mobileSendBtn) {
                mobileSendBtn.href = scopeUrl;
                mobileSendBtn.classList.remove('is-disabled');
                mobileSendBtn.removeAttribute('aria-disabled');
            }
        }
    }

    function setCopyButtonVisual(btn, isCopied) {
        if (!btn) return;
        const icon = btn.querySelector('i');
        const label = btn.querySelector('span');

        btn.classList.toggle('is-copied', isCopied);

        if (icon) {
            icon.className = isCopied ? 'ph ph-check' : 'ph ph-copy';
        }

        if (label) {
            label.textContent = isCopied ? COPY_SUCCESS_LABEL : COPY_DEFAULT_LABEL;
        }
    }

    function copyTextFallback(text) {
        const tempInput = document.createElement('textarea');
        tempInput.value = text;
        tempInput.setAttribute('readonly', '');
        tempInput.className = 'sr-only';
        document.body.appendChild(tempInput);
        tempInput.select();
        const copied = document.execCommand('copy');
        document.body.removeChild(tempInput);
        if (!copied) {
            throw new Error('Fallback copy failed');
        }
    }

    async function copyTextToClipboard(text) {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            try {
                await navigator.clipboard.writeText(text);
                return;
            } catch (_clipboardErr) {
                // Fallback para ambientes sem permissão direta da Clipboard API
            }
        }
        copyTextFallback(text);
    }

    function bindTextFieldScopeSync(inputEl, fieldKey, groupKey, valueKey) {
        if (!inputEl) return;
        inputEl.addEventListener('input', () => {
            const hasValueNow = inputEl.value.trim().length > 0;
            const toggled = hasValueNow !== state.filledTextFields[fieldKey];
            state.filledTextFields[fieldKey] = hasValueNow;

            renderScopeSheet({
                animate: toggled,
                changedGroup: toggled ? groupKey : '',
                addedValue: hasValueNow && toggled ? valueKey : ''
            });
        });
    }

    function initScopeBuilder() {
        const builder = document.getElementById('scopeBuilder');
        const clientInput = document.getElementById('scopeClient');
        const detailsInput = document.getElementById('scopeDetails');
        const referenceLinkInput = document.getElementById('scopeReferenceLink');
        const sendFilesInput = document.getElementById('scopeSendFilesWhatsapp');
        const copyBtn = document.getElementById('copyScopeBtn');
        const clearBtn = document.getElementById('clearScopeBtn');

        if (!builder) return;

        const serviceInputs = Array.from(builder.querySelectorAll('input[name="scopeService"]'));
        const formatInputs = Array.from(builder.querySelectorAll('input[name="scopeFormat"]'));
        const referenceInputs = Array.from(builder.querySelectorAll('input[name="scopeReference"]'));
        const urgencyInputs = Array.from(builder.querySelectorAll('input[name="scopeUrgency"]'));

        serviceInputs.forEach((input) => {
            input.addEventListener('change', () => {
                renderScopeSheet({
                    animate: true,
                    changedGroup: 'services',
                    addedValue: input.checked ? input.value : ''
                });
            });
        });

        formatInputs.forEach((input) => {
            input.addEventListener('change', () => {
                renderScopeSheet({
                    animate: true,
                    changedGroup: 'formats',
                    addedValue: input.checked ? input.value : ''
                });
            });
        });

        referenceInputs.forEach((input) => {
            input.addEventListener('change', () => {
                renderScopeSheet({
                    animate: true,
                    changedGroup: 'reference',
                    addedValue: input.checked ? input.value : ''
                });
            });
        });

        urgencyInputs.forEach((input) => {
            input.addEventListener('change', () => {
                renderScopeSheet({
                    animate: true,
                    changedGroup: 'urgency',
                    addedValue: input.checked ? input.value : ''
                });
            });
        });

        bindTextFieldScopeSync(clientInput, 'client', 'client', 'client');
        bindTextFieldScopeSync(detailsInput, 'details', 'details', 'details');
        bindTextFieldScopeSync(referenceLinkInput, 'referenceLink', 'references', 'referenceLink');

        if (sendFilesInput) {
            sendFilesInput.addEventListener('change', () => {
                renderScopeSheet({
                    animate: true,
                    changedGroup: 'references',
                    addedValue: sendFilesInput.checked ? 'sendFilesWhatsapp' : ''
                });
            });
        }

        if (clearBtn) {
            clearBtn.addEventListener('click', () => {
                const checkableInputs = builder.querySelectorAll('input[type="checkbox"], input[type="radio"]');
                checkableInputs.forEach((input) => {
                    input.checked = false;
                });

                const textInputs = builder.querySelectorAll('input[type="text"], textarea');
                textInputs.forEach((input) => {
                    input.value = '';
                });

                state.filledTextFields.client = false;
                state.filledTextFields.details = false;
                state.filledTextFields.referenceLink = false;

                renderScopeSheet({
                    animate: true,
                    changedGroup: 'clear'
                });
            });
        }

        if (copyBtn) {
            copyBtn.addEventListener('click', async () => {
                const textToCopy = buildScopeMessage(readScopeState());

                try {
                    await copyTextToClipboard(textToCopy);

                    if (state.copyResetTimer) {
                        clearTimeout(state.copyResetTimer);
                    }

                    setCopyButtonVisual(copyBtn, true);

                    const gsap = getGsap();
                    if (gsap) {
                        gsap.killTweensOf(copyBtn);
                        gsap.fromTo(
                            copyBtn,
                            { scale: 0.96 },
                            { scale: 1, duration: 0.25, ease: 'power2.out', clearProps: 'transform' }
                        );
                    }

                    state.copyResetTimer = window.setTimeout(() => {
                        setCopyButtonVisual(copyBtn, false);
                        state.copyResetTimer = null;
                    }, 2000);
                } catch (_err) {
                    window.alert('Não foi possível copiar automaticamente. Por favor, tente novamente.');
                }
            });
        }

        renderScopeSheet({ animate: false });
    }

    /* =========================================
       5. MODAL / GALERIA DE PROJETO
       ========================================= */
    function renderModalImage() {
        const gallery = document.getElementById('modalGallery');
        const mainImg = document.getElementById('modalMainImg');
        const prevBtn = document.getElementById('modalPrevBtn');
        const nextBtn = document.getElementById('modalNextBtn');
        const counter = document.getElementById('modalCounter');
        const thumbs = document.getElementById('modalThumbs');

        const images = state.modalImages;
        const hasImages = images.length > 0;
        const hasMultiple = images.length > 1;

        if (gallery) {
            gallery.classList.toggle('is-hidden', !hasImages);
        }

        if (!hasImages) return;

        if (mainImg) {
            mainImg.src = images[state.modalIndex];
            const titleEl = document.getElementById('modalTitle');
            const projectTitle = titleEl ? titleEl.textContent : 'Projeto';
            mainImg.alt = `${projectTitle} — imagem ${state.modalIndex + 1} de ${images.length}`;
        }

        if (prevBtn) prevBtn.classList.toggle('is-hidden', !hasMultiple);
        if (nextBtn) nextBtn.classList.toggle('is-hidden', !hasMultiple);

        if (counter) {
            counter.classList.toggle('is-hidden', !hasMultiple);
            counter.textContent = `${state.modalIndex + 1} / ${images.length}`;
        }

        if (thumbs) {
            thumbs.classList.toggle('is-hidden', !hasMultiple);
            const buttons = thumbs.querySelectorAll('.modal-thumb-btn');
            buttons.forEach((btn, idx) => {
                btn.classList.toggle('active', idx === state.modalIndex);
            });
        }
    }

    function openProjectModal(project) {
        const modal = document.getElementById('projectModal');
        const titleEl = document.getElementById('modalTitle');
        const categoryEl = document.getElementById('modalCategory');
        const descEl = document.getElementById('modalDescription');
        const thumbs = document.getElementById('modalThumbs');
        const closeBtn = document.getElementById('modalCloseBtn');

        if (!modal) return;

        state.lastFocusedElement = document.activeElement;
        state.modalImages = extractProjectImages(project);
        state.modalIndex = 0;

        if (titleEl) titleEl.textContent = project.titulo || 'Projeto Técnico';
        if (categoryEl) {
            const cat = String(project.categoria || '').trim();
            categoryEl.textContent = cat;
            categoryEl.classList.toggle('is-hidden', !cat);
        }
        if (descEl) {
            descEl.textContent = project.descricao || 'Projeto técnico desenvolvido no Davim Studio.';
        }

        if (thumbs) {
            thumbs.textContent = '';
            state.modalImages.forEach((url, index) => {
                const thumbBtn = document.createElement('button');
                thumbBtn.type = 'button';
                thumbBtn.className = 'modal-thumb-btn';
                thumbBtn.setAttribute('aria-label', `Ver imagem ${index + 1}`);

                const img = document.createElement('img');
                img.src = url;
                img.alt = `Miniatura ${index + 1}`;
                img.loading = 'lazy';

                thumbBtn.appendChild(img);
                thumbBtn.addEventListener('click', () => {
                    state.modalIndex = index;
                    renderModalImage();
                });

                thumbs.appendChild(thumbBtn);
            });
        }

        renderModalImage();

        modal.classList.remove('is-hidden');
        modal.setAttribute('aria-hidden', 'false');
        document.body.classList.add('modal-open');

        if (closeBtn) {
            closeBtn.focus();
        }
    }

    function closeProjectModal() {
        const modal = document.getElementById('projectModal');
        if (!modal || modal.classList.contains('is-hidden')) return;

        modal.classList.add('is-hidden');
        modal.setAttribute('aria-hidden', 'true');
        document.body.classList.remove('modal-open');

        if (state.lastFocusedElement && typeof state.lastFocusedElement.focus === 'function') {
            state.lastFocusedElement.focus();
        }
    }

    function navigateModalImage(direction) {
        if (state.modalImages.length <= 1) return;
        state.modalIndex = (state.modalIndex + direction + state.modalImages.length) % state.modalImages.length;
        renderModalImage();
    }

    function initModalEvents() {
        const modal = document.getElementById('projectModal');
        const closeBtn = document.getElementById('modalCloseBtn');
        const prevBtn = document.getElementById('modalPrevBtn');
        const nextBtn = document.getElementById('modalNextBtn');

        if (closeBtn) closeBtn.addEventListener('click', closeProjectModal);
        if (prevBtn) prevBtn.addEventListener('click', () => navigateModalImage(-1));
        if (nextBtn) nextBtn.addEventListener('click', () => navigateModalImage(1));

        if (modal) {
            modal.addEventListener('click', (event) => {
                if (event.target === modal) {
                    closeProjectModal();
                }
            });
        }

        document.addEventListener('keydown', (event) => {
            if (!modal || modal.classList.contains('is-hidden')) return;
            if (event.key === 'Escape') {
                closeProjectModal();
            } else if (event.key === 'ArrowLeft') {
                navigateModalImage(-1);
            } else if (event.key === 'ArrowRight') {
                navigateModalImage(1);
            }
        });
    }

    /* =========================================
       6. PORTFÓLIO DINÂMICO (SUPABASE: projetos)
       ========================================= */
    function renderPortfolioState(iconClass, message, isError, onRetry) {
        const grid = document.getElementById('portfolioGrid');
        if (!grid) return;

        grid.textContent = '';
        const box = document.createElement('div');
        box.className = isError ? 'portfolio-state portfolio-state--error' : 'portfolio-state';

        const icon = document.createElement('i');
        icon.className = `ph ${iconClass}`;
        icon.setAttribute('aria-hidden', 'true');

        const text = document.createElement('p');
        text.textContent = message;

        box.appendChild(icon);
        box.appendChild(text);

        if (typeof onRetry === 'function') {
            const retryBtn = document.createElement('button');
            retryBtn.type = 'button';
            retryBtn.className = 'portfolio-retry-btn';

            const retryIcon = document.createElement('i');
            retryIcon.className = 'ph ph-arrows-clockwise';
            retryIcon.setAttribute('aria-hidden', 'true');

            const retryLabel = document.createElement('span');
            retryLabel.textContent = 'Tentar novamente';

            retryBtn.appendChild(retryIcon);
            retryBtn.appendChild(retryLabel);
            retryBtn.addEventListener('click', onRetry);
            box.appendChild(retryBtn);
        }

        grid.appendChild(box);
    }

    function renderPortfolioFilters() {
        const container = document.getElementById('portfolioFilters');
        if (!container) return;

        container.textContent = '';

        const categories = Array.from(
            new Set(
                state.projects
                    .map((item) => String(item.categoria || '').trim())
                    .filter(Boolean)
            )
        ).sort((a, b) => a.localeCompare(b, 'pt-BR'));

        if (categories.length === 0) return;

        const allCategories = ['Todas', ...categories];

        allCategories.forEach((category) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'filter-pill';
            btn.textContent = category;
            btn.classList.toggle('active', state.activeCategory === category);
            btn.setAttribute('aria-pressed', String(state.activeCategory === category));

            btn.addEventListener('click', () => {
                state.activeCategory = category;
                state.portfolioVisibleCount = PORTFOLIO_PAGE_SIZE;
                renderPortfolioFilters();
                renderPortfolioGrid();
            });

            container.appendChild(btn);
        });
    }

    function createProjectCard(project) {
        const images = extractProjectImages(project);

        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'card portfolio-card';

        const thumbWrap = document.createElement('div');
        thumbWrap.className = 'portfolio-thumb-wrap';

        if (images.length > 0) {
            const img = document.createElement('img');
            img.src = images[0];
            img.alt = project.titulo || 'Projeto do portfólio';
            img.className = 'portfolio-thumb';
            img.loading = 'lazy';
            thumbWrap.appendChild(img);
        } else {
            const placeholder = document.createElement('div');
            placeholder.className = 'portfolio-placeholder';

            const icon = document.createElement('i');
            icon.className = 'ph ph-cube';
            icon.setAttribute('aria-hidden', 'true');

            const label = document.createElement('span');
            label.textContent = 'Projeto Técnico';

            placeholder.appendChild(icon);
            placeholder.appendChild(label);
            thumbWrap.appendChild(placeholder);
        }

        if (project.destaque) {
            const featuredBadge = document.createElement('span');
            featuredBadge.className = 'portfolio-badge-featured';

            const starIcon = document.createElement('i');
            starIcon.className = 'ph ph-star';
            starIcon.setAttribute('aria-hidden', 'true');

            const featuredText = document.createElement('span');
            featuredText.textContent = 'Destaque';

            featuredBadge.appendChild(starIcon);
            featuredBadge.appendChild(featuredText);
            thumbWrap.appendChild(featuredBadge);
        }

        if (images.length > 1) {
            const countBadge = document.createElement('span');
            countBadge.className = 'portfolio-badge-count';

            const imgIcon = document.createElement('i');
            imgIcon.className = 'ph ph-images';
            imgIcon.setAttribute('aria-hidden', 'true');

            const countText = document.createElement('span');
            countText.textContent = `${images.length} fotos`;

            countBadge.appendChild(imgIcon);
            countBadge.appendChild(countText);
            thumbWrap.appendChild(countBadge);
        }

        const body = document.createElement('div');
        body.className = 'portfolio-body';

        if (project.categoria) {
            const cat = document.createElement('span');
            cat.className = 'portfolio-category';
            cat.textContent = project.categoria;
            body.appendChild(cat);
        }

        const title = document.createElement('h3');
        title.className = 'portfolio-title';
        title.textContent = project.titulo || 'Projeto sem título';
        body.appendChild(title);

        if (project.descricao) {
            const desc = document.createElement('p');
            desc.className = 'portfolio-desc';
            desc.textContent = project.descricao;
            body.appendChild(desc);
        }

        card.appendChild(thumbWrap);
        card.appendChild(body);

        card.addEventListener('click', () => openProjectModal(project));
        return card;
    }

    function updatePortfolioPaginationUI(shownCount, totalCount) {
        const paginationWrap = document.getElementById('portfolioPagination');
        const countText = document.getElementById('portfolioCountText');
        const loadMoreBtn = document.getElementById('loadMoreProjectsBtn');
        const loadMoreLabel = document.getElementById('loadMoreProjectsLabel');

        if (!paginationWrap) return;

        if (totalCount === 0) {
            paginationWrap.classList.add('is-hidden');
            return;
        }

        const remaining = Math.max(0, totalCount - shownCount);
        const shouldShowWrap = totalCount > PORTFOLIO_PAGE_SIZE;
        paginationWrap.classList.toggle('is-hidden', !shouldShowWrap);

        if (countText) {
            countText.textContent = `Exibindo ${shownCount} de ${totalCount} ${totalCount === 1 ? 'projeto' : 'projetos'}`;
        }

        if (loadMoreBtn) {
            loadMoreBtn.classList.toggle('is-hidden', remaining === 0);
        }

        if (loadMoreLabel && remaining > 0) {
            const nextBatch = Math.min(PORTFOLIO_PAGE_SIZE, remaining);
            loadMoreLabel.textContent = `Mostrar mais projetos (+${nextBatch} de ${remaining} ${remaining === 1 ? 'restante' : 'restantes'})`;
        }
    }

    function renderPortfolioGrid() {
        const grid = document.getElementById('portfolioGrid');
        if (!grid) return;

        const filtered = state.activeCategory === 'Todas'
            ? state.projects
            : state.projects.filter(
                (item) => String(item.categoria || '').trim() === state.activeCategory
            );

        if (filtered.length === 0) {
            updatePortfolioPaginationUI(0, 0);
            renderPortfolioState(
                'ph-folder-open',
                'Nenhum projeto encontrado nesta categoria no momento.',
                false
            );
            return;
        }

        const visibleItems = filtered.slice(0, state.portfolioVisibleCount);

        grid.textContent = '';
        visibleItems.forEach((project) => {
            grid.appendChild(createProjectCard(project));
        });

        updatePortfolioPaginationUI(visibleItems.length, filtered.length);
    }

    function initPortfolioPagination() {
        const loadMoreBtn = document.getElementById('loadMoreProjectsBtn');
        if (!loadMoreBtn) return;

        loadMoreBtn.addEventListener('click', () => {
            state.portfolioVisibleCount += PORTFOLIO_PAGE_SIZE;
            renderPortfolioGrid();
        });
    }

    async function fetchAllProjects(supabase) {
        const allRows = [];
        let from = 0;

        while (true) {
            const { data, error } = await supabase
                .from('projetos')
                .select('*')
                .order('destaque', { ascending: false })
                .order('ordem', { ascending: true })
                .order('criado_em', { ascending: false })
                .range(from, from + SUPABASE_FETCH_BATCH - 1);

            if (error) throw error;
            if (!Array.isArray(data) || data.length === 0) break;

            allRows.push(...data);
            if (data.length < SUPABASE_FETCH_BATCH) break;
            from += SUPABASE_FETCH_BATCH;
        }

        return allRows;
    }

    async function loadProjects() {
        const supabase = getSupabaseClient();
        if (!supabase) {
            updatePortfolioPaginationUI(0, 0);
            renderPortfolioState(
                'ph-warning-circle',
                'Não foi possível inicializar a conexão com o catálogo de projetos.',
                true
            );
            return;
        }

        updatePortfolioPaginationUI(0, 0);
        renderPortfolioState('ph-spinner', 'Carregando projetos do portfólio...', false);

        try {
            const data = await fetchAllProjects(supabase);
            state.projects = data;
            state.portfolioVisibleCount = PORTFOLIO_PAGE_SIZE;

            if (state.projects.length === 0) {
                renderPortfolioState(
                    'ph-folder-open',
                    'Em breve novos projetos técnicos serão publicados aqui.',
                    false
                );
                return;
            }

            renderPortfolioFilters();
            renderPortfolioGrid();
        } catch (error) {
            console.error('Erro ao carregar projetos:', error);
            renderPortfolioState(
                'ph-warning-circle',
                'Não foi possível carregar os projetos no momento. Tente novamente em instantes.',
                true,
                loadProjects
            );
        }
    }

    /* =========================================
       7. CONFIGURAÇÕES DINÂMICAS (SUPABASE: configuracoes)
       ========================================= */
    function buildConfigMap(rows) {
        const map = new Map();
        (rows || []).forEach((row) => {
            const rawKey = row.chave ?? row.key;
            const rawValue = row.valor ?? row.value;
            if (typeof rawKey === 'string' && rawKey.trim()) {
                map.set(rawKey.trim().toLowerCase(), rawValue == null ? '' : String(rawValue).trim());
            }
        });
        return map;
    }

    function getConfigValue(map, keys) {
        for (const key of keys) {
            const value = map.get(key);
            if (value) return value;
        }
        return '';
    }

    function applyConfigurations(rows) {
        const configMap = buildConfigMap(rows);

        const whatsappRaw = getConfigValue(configMap, [
            'whatsapp_numero',
            'whatsapp',
            'numero_whatsapp',
            'telefone_whatsapp'
        ]);
        const normalizedWhatsApp = normalizeWhatsAppDigits(whatsappRaw);
        state.whatsappDigits = normalizedWhatsApp || DEFAULT_WHATSAPP_NUMBER;
        syncWhatsAppLinks();

        const email = getConfigValue(configMap, ['email', 'contato_email', 'email_contato']);
        if (email) {
            const sidebarContact = document.getElementById('sidebarContact');
            const sidebarEmailLink = document.getElementById('sidebarEmailLink');
            const sidebarEmailText = document.getElementById('sidebarEmailText');
            const contactEmailBar = document.getElementById('contactEmailBar');
            const contactEmailLink = document.getElementById('contactEmailLink');
            const contactEmailText = document.getElementById('contactEmailText');

            if (sidebarEmailLink && sidebarEmailText && sidebarContact) {
                sidebarEmailLink.href = `mailto:${email}`;
                sidebarEmailText.textContent = email;
                sidebarContact.classList.remove('is-hidden');
            }

            if (contactEmailLink && contactEmailText && contactEmailBar) {
                contactEmailLink.href = `mailto:${email}`;
                contactEmailText.textContent = email;
                contactEmailBar.classList.remove('is-hidden');
            }
        }

        const bio = getConfigValue(configMap, ['bio', 'sobre_bio', 'texto_bio', 'sobre']);
        const bioEl = document.getElementById('bioText');
        if (bio && bioEl) {
            bioEl.textContent = bio;
        }

        const solidworksVersion = getConfigValue(configMap, [
            'solidworks_versao',
            'versao_solidworks',
            'solidworks'
        ]);
        const solidworksTitle = document.getElementById('solidworksTitle');
        if (solidworksVersion && solidworksTitle) {
            solidworksTitle.textContent = formatSoftwareTitle('SolidWorks', solidworksVersion);
        }

        const blenderVersion = getConfigValue(configMap, [
            'blender_versao',
            'versao_blender',
            'blender'
        ]);
        const blenderTitle = document.getElementById('blenderTitle');
        if (blenderVersion && blenderTitle) {
            blenderTitle.textContent = formatSoftwareTitle('Blender', blenderVersion);
        }
    }

    async function loadConfigurations() {
        const supabase = getSupabaseClient();
        if (!supabase) return;

        const { data, error } = await supabase
            .from('configuracoes')
            .select('*');

        if (error) {
            console.error('Erro ao carregar configurações:', error);
            return;
        }

        applyConfigurations(data);
    }

    /* =========================================
       INICIALIZAÇÃO
       ========================================= */
    document.addEventListener('DOMContentLoaded', () => {
        initYear();
        initSlider();
        initTabs();
        initScopeBuilder();
        initScopeMobileBar();
        initModalEvents();
        initPortfolioPagination();
        syncWhatsAppLinks();
        loadConfigurations();
        loadProjects();
    });
})();
