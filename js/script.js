(() => {
    'use strict';

    const TEMPLATES = Object.freeze({
        geral: `Olá, Davim Studio. Gostaria de um orçamento.

1. O que é: [Ex: Engrenagem, Suporte, Molde]
2. Objetivo: [Ex: Usinagem CNC, Substituir peça quebrada]
3. Medidas/Detalhes: [Ex: Diâmetro 50mm, em anexo foto com régua]
4. Entrega: [Ex: Arquivo STEP para usinagem]`,

        impressao: `Olá, Davim Studio. Orçamento para Impressão 3D técnica.

1. Peça: [Ex: Suporte funcional, Carcaça eletrônica, Gabarito]
2. Processo Desejado: [Ex: FDM (Filamento) ou Resina técnica?]
3. Bico/Resolução: [Ex: Bico 0.4mm padrão ou 0.6mm reforçado]
4. Finalidade: [Ex: Encaixe dimensional ou esforço mecânico?]
5. Entrega: [Ex: Arquivo STL otimizado para impressão 3D]`,

        render: `Olá, Davim Studio. Orçamento para Renderização de Produto.

1. Produto: [Ex: Frasco industrial, Equipamento mecânico, Dispositivo]
2. Referências: [Ex: Fotos do produto real ou inspirações técnicas]
3. Cenário: [Ex: Fundo branco estúdio ou ambientado?]
4. Uso da Imagem: [Ex: Catálogo técnico, Site, Manual de montagem]
5. Entrega: [Ex: 3 Imagens PNG 4K + 1 Animação linear simples]`
    });

    const COPY_DEFAULT_LABEL = 'Copiar Mensagem';
    const COPY_SUCCESS_LABEL = 'Copiado!';
    const DEFAULT_WHATSAPP_GREETING = 'Olá, Davim Studio. Gostaria de solicitar um orçamento técnico.';

    const state = {
        whatsappDigits: '',
        projects: [],
        activeCategory: 'Todas',
        modalImages: [],
        modalIndex: 0,
        lastFocusedElement: null,
        selectedTemplateKey: 'geral',
        hasUserEditedTemplate: false,
        copyResetTimer: null
    };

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
       3. NAVEGAÇÃO POR ABAS (ACESSÍVEL + HASH)
       ========================================= */
    function initTabs() {
        const buttons = Array.from(document.querySelectorAll('.nav-btn[data-tab]'));
        const panels = Array.from(document.querySelectorAll('.tab-content'));

        function activateTab(tabId, updateHash) {
            const targetPanel = document.getElementById(tabId);
            const targetBtn = buttons.find((btn) => btn.dataset.tab === tabId);
            if (!targetPanel || !targetBtn) return;

            panels.forEach((panel) => {
                panel.classList.toggle('active', panel.id === tabId);
            });

            buttons.forEach((btn) => {
                const isSelected = btn.dataset.tab === tabId;
                btn.classList.toggle('active', isSelected);
                btn.setAttribute('aria-selected', String(isSelected));
            });

            if (updateHash && window.history && window.history.replaceState) {
                window.history.replaceState(null, '', `#${tabId}`);
            }
        }

        buttons.forEach((btn) => {
            btn.addEventListener('click', () => {
                activateTab(btn.dataset.tab, true);
            });
        });

        const initialHash = window.location.hash.replace('#', '');
        if (initialHash) {
            const matched = buttons.find(
                (btn) => btn.dataset.tab === initialHash || btn.dataset.tab === `tab-${initialHash}`
            );
            if (matched) {
                activateTab(matched.dataset.tab, false);
            }
        }
    }

    /* =========================================
       4. GERADOR DE TEMPLATES, CÓPIA E WHATSAPP
       ========================================= */
    function syncWhatsAppLinks() {
        const floatingBtn = document.getElementById('floatingWhatsappBtn');
        const sendBtn = document.getElementById('sendWhatsappBtn');
        const textarea = document.getElementById('templateArea');
        const hasNumber = Boolean(state.whatsappDigits);

        if (floatingBtn) {
            if (hasNumber) {
                floatingBtn.href = buildWhatsAppUrl(state.whatsappDigits, DEFAULT_WHATSAPP_GREETING);
                floatingBtn.classList.remove('is-disabled');
                floatingBtn.removeAttribute('aria-disabled');
            } else {
                floatingBtn.removeAttribute('href');
                floatingBtn.classList.add('is-disabled');
                floatingBtn.setAttribute('aria-disabled', 'true');
            }
        }

        if (sendBtn) {
            if (hasNumber) {
                const customMessage = textarea && textarea.value.trim()
                    ? textarea.value.trim()
                    : DEFAULT_WHATSAPP_GREETING;
                sendBtn.href = buildWhatsAppUrl(state.whatsappDigits, customMessage);
                sendBtn.classList.remove('is-disabled');
                sendBtn.removeAttribute('aria-disabled');
            } else {
                sendBtn.removeAttribute('href');
                sendBtn.classList.add('is-disabled');
                sendBtn.setAttribute('aria-disabled', 'true');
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

    function initTemplates() {
        const textarea = document.getElementById('templateArea');
        const radios = Array.from(document.querySelectorAll('input[name="templateOption"]'));
        const copyBtn = document.getElementById('copyTemplateBtn');

        if (!textarea) return;

        textarea.value = TEMPLATES.geral;
        state.selectedTemplateKey = 'geral';
        state.hasUserEditedTemplate = false;

        textarea.addEventListener('input', () => {
            state.hasUserEditedTemplate = textarea.value !== TEMPLATES[state.selectedTemplateKey];
            syncWhatsAppLinks();
        });

        radios.forEach((radio) => {
            radio.addEventListener('change', (event) => {
                const nextKey = event.target.value;
                if (!TEMPLATES[nextKey]) return;

                if (state.hasUserEditedTemplate) {
                    const confirmOverwrite = window.confirm(
                        'Você editou a mensagem atual. Deseja substituir pelo novo modelo?'
                    );
                    if (!confirmOverwrite) {
                        const previousRadio = radios.find((item) => item.value === state.selectedTemplateKey);
                        if (previousRadio) previousRadio.checked = true;
                        return;
                    }
                }

                state.selectedTemplateKey = nextKey;
                state.hasUserEditedTemplate = false;
                textarea.classList.add('custom-textarea--fading');

                window.setTimeout(() => {
                    textarea.value = TEMPLATES[nextKey];
                    textarea.classList.remove('custom-textarea--fading');
                    syncWhatsAppLinks();
                }, 150);
            });
        });

        if (copyBtn) {
            copyBtn.addEventListener('click', async () => {
                const textToCopy = textarea.value;
                textarea.select();
                textarea.setSelectionRange(0, textToCopy.length);

                try {
                    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
                        await navigator.clipboard.writeText(textToCopy);
                    } else {
                        copyTextFallback(textToCopy);
                    }

                    if (state.copyResetTimer) {
                        clearTimeout(state.copyResetTimer);
                    }

                    setCopyButtonVisual(copyBtn, true);

                    state.copyResetTimer = window.setTimeout(() => {
                        setCopyButtonVisual(copyBtn, false);
                        state.copyResetTimer = null;
                    }, 2000);
                } catch (_err) {
                    window.alert('Não foi possível copiar automaticamente. Por favor, selecione e copie o texto.');
                }
            });
        }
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
    function renderPortfolioState(iconClass, message, isError) {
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

    function renderPortfolioGrid() {
        const grid = document.getElementById('portfolioGrid');
        if (!grid) return;

        const filtered = state.activeCategory === 'Todas'
            ? state.projects
            : state.projects.filter(
                (item) => String(item.categoria || '').trim() === state.activeCategory
            );

        if (filtered.length === 0) {
            renderPortfolioState(
                'ph-folder-open',
                'Nenhum projeto encontrado nesta categoria no momento.',
                false
            );
            return;
        }

        grid.textContent = '';
        filtered.forEach((project) => {
            grid.appendChild(createProjectCard(project));
        });
    }

    async function loadProjects() {
        const supabase = getSupabaseClient();
        if (!supabase) {
            renderPortfolioState(
                'ph-warning-circle',
                'Não foi possível inicializar a conexão com o catálogo de projetos.',
                true
            );
            return;
        }

        const { data, error } = await supabase
            .from('projetos')
            .select('*')
            .order('destaque', { ascending: false })
            .order('ordem', { ascending: true })
            .order('criado_em', { ascending: false });

        if (error) {
            console.error('Erro ao carregar projetos:', error);
            renderPortfolioState(
                'ph-warning-circle',
                'Não foi possível carregar os projetos no momento. Tente novamente em instantes.',
                true
            );
            return;
        }

        state.projects = Array.isArray(data) ? data : [];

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
            'whatsapp',
            'whatsapp_numero',
            'numero_whatsapp',
            'telefone_whatsapp'
        ]);
        state.whatsappDigits = normalizeWhatsAppDigits(whatsappRaw);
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
        initTemplates();
        initModalEvents();
        syncWhatsAppLinks();
        loadConfigurations();
        loadProjects();
    });
})();