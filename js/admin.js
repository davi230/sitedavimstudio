(() => {
    'use strict';

    const CONFIG_LABELS = Object.freeze({
        whatsapp: 'WhatsApp (com DDI/DDD)',
        whatsapp_numero: 'Número do WhatsApp',
        email: 'E-mail de Contato',
        bio: 'Texto da Biografia (Sobre)',
        solidworks_versao: 'Versão do SolidWorks',
        blender_versao: 'Versão do Blender'
    });

    const DELIVERY_BASE_URL = 'https://www.davimstudio.com.br/entrega.html';

    const ADMIN_PROJECTS_PAGE_SIZE = 9;
    const ADMIN_DELIVERIES_PAGE_SIZE = 15;
    const SUPABASE_FETCH_BATCH = 1000;
    const DELIVERY_RETENTION_DAYS = 30;
    const DELIVERY_RETENTION_MS = DELIVERY_RETENTION_DAYS * 24 * 60 * 60 * 1000;

    const DELIVERY_STATUS_META = Object.freeze({
        pendente: { label: 'Pendente', icon: 'ph-clock', badgeClass: 'delivery-badge--pendente' },
        pago: { label: 'Pago', icon: 'ph-check-circle', badgeClass: 'delivery-badge--pago' },
        expirado: { label: 'Expirado', icon: 'ph-clock-countdown', badgeClass: 'delivery-badge--expirado' },
        cancelado: { label: 'Cancelado', icon: 'ph-x-circle', badgeClass: 'delivery-badge--cancelado' }
    });

    const currencyFormatter = new Intl.NumberFormat('pt-BR', {
        style: 'currency',
        currency: 'BRL'
    });

    const dateFormatter = new Intl.DateTimeFormat('pt-BR', {
        dateStyle: 'short',
        timeStyle: 'short'
    });

    const state = {
        projects: [],
        projectsSearch: '',
        projectsCategoryFilter: 'all',
        projectsVisibleCount: ADMIN_PROJECTS_PAGE_SIZE,
        deliveries: [],
        deliveryFilter: 'ativas',
        deliveriesSearch: '',
        deliveriesVisibleCount: ADMIN_DELIVERIES_PAGE_SIZE,
        configs: [],
        libraryAreas: [],
        libraryBooks: [],
        librarySearch: '',
        libraryAreaFilter: 'all',
        editingBookId: null,
        editingAreaId: null,
        isReorderingLibrary: false,
        lastCreatedDelivery: null,
        editingProjectId: null,
        formImages: [],
        removedSavedImages: [],
        uploadedSessionImages: [],
        isUploading: false,
        toastTimer: null
    };

    function syncBodyModalLock() {
        const hasOpenModal = Boolean(document.querySelector('.modal-backdrop:not(.is-hidden)'));
        document.body.classList.toggle('modal-open', hasOpenModal);
    }

    function setButtonBusy(button, isBusy, busyLabel) {
        if (!button) return;
        const labelSpan = button.querySelector('span');
        if (labelSpan && !button.dataset.originalLabel) {
            button.dataset.originalLabel = labelSpan.textContent;
        }
        button.disabled = Boolean(isBusy);
        if (labelSpan) {
            labelSpan.textContent = isBusy
                ? (busyLabel || button.dataset.originalLabel || '')
                : (button.dataset.originalLabel || labelSpan.textContent);
        }
    }

    function getSupabase() {
        return window.DavimSupabase && window.DavimSupabase.client
            ? window.DavimSupabase.client
            : null;
    }

    function getBucketName() {
        return window.DavimSupabase && window.DavimSupabase.bucket
            ? window.DavimSupabase.bucket
            : 'portfolio';
    }

    function showToast(message, type = 'success') {
        const toast = document.getElementById('adminToast');
        if (!toast) return;

        if (state.toastTimer) {
            clearTimeout(state.toastTimer);
        }

        toast.className = `admin-toast admin-toast--${type}`;
        toast.textContent = message;

        state.toastTimer = window.setTimeout(() => {
            toast.classList.add('is-hidden');
            state.toastTimer = null;
        }, 3500);
    }

    function extractImages(project) {
        if (!project) return [];
        if (Array.isArray(project.imagens)) {
            return project.imagens.filter((url) => typeof url === 'string' && url.trim().length > 0);
        }
        if (typeof project.imagens === 'string' && project.imagens.trim()) {
            try {
                const parsed = JSON.parse(project.imagens);
                if (Array.isArray(parsed)) {
                    return parsed.filter((url) => typeof url === 'string' && url.trim().length > 0);
                }
            } catch (_err) {
                return [project.imagens.trim()];
            }
        }
        return [];
    }

    function extractStoragePathFromPublicUrl(url) {
        const bucket = getBucketName();
        const marker = `/storage/v1/object/public/${bucket}/`;
        const idx = String(url || '').indexOf(marker);
        if (idx === -1) return null;
        return decodeURIComponent(url.slice(idx + marker.length));
    }

    function sanitizeFilename(name) {
        const cleaned = String(name || 'imagem')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-zA-Z0-9._-]/g, '-')
            .replace(/-+/g, '-')
            .toLowerCase();
        return cleaned || 'imagem.jpg';
    }

    async function removeStorageUrls(urls) {
        const supabase = getSupabase();
        if (!supabase || !Array.isArray(urls) || urls.length === 0) return;

        const paths = urls
            .map(extractStoragePathFromPublicUrl)
            .filter(Boolean);

        if (paths.length === 0) return;

        const { error } = await supabase.storage.from(getBucketName()).remove(paths);
        if (error) {
            console.warn('Não foi possível remover arquivos antigos do Storage:', error.message);
        }
    }

    /* =========================================
       1. AUTENTICAÇÃO (SUPABASE AUTH)
       ========================================= */
    function setAuthView(session) {
        const loginView = document.getElementById('loginView');
        const adminApp = document.getElementById('adminApp');
        const emailText = document.getElementById('adminUserEmailText');

        const isAuthenticated = Boolean(session && session.user);

        if (loginView) loginView.classList.toggle('is-hidden', isAuthenticated);
        if (adminApp) adminApp.classList.toggle('is-hidden', !isAuthenticated);

        if (isAuthenticated) {
            if (emailText) {
                emailText.textContent = session.user.email || 'Administrador';
            }
            loadAdminProjects();
            loadAdminDeliveries();
            loadAdminLibrary();
            loadAdminConfigs();
        }
    }

    function initAuth() {
        const supabase = getSupabase();
        const loginForm = document.getElementById('loginForm');
        const loginError = document.getElementById('loginError');
        const loginSubmitBtn = document.getElementById('loginSubmitBtn');
        const logoutBtn = document.getElementById('logoutBtn');

        if (!supabase) {
            if (loginError) {
                loginError.textContent = 'Erro ao inicializar cliente Supabase. Recarregue a página.';
                loginError.classList.remove('is-hidden');
            }
            return;
        }

        supabase.auth.getSession().then(({ data }) => {
            setAuthView(data ? data.session : null);
        });

        supabase.auth.onAuthStateChange((_event, session) => {
            setAuthView(session);
        });

        if (loginForm) {
            loginForm.addEventListener('submit', async (event) => {
                event.preventDefault();
                const emailInput = document.getElementById('loginEmail');
                const passwordInput = document.getElementById('loginPassword');

                const email = emailInput ? emailInput.value.trim() : '';
                const password = passwordInput ? passwordInput.value : '';

                if (loginError) {
                    loginError.classList.add('is-hidden');
                    loginError.textContent = '';
                }

                if (!email || !password) {
                    if (loginError) {
                        loginError.textContent = 'Informe e-mail e senha para entrar.';
                        loginError.classList.remove('is-hidden');
                    }
                    return;
                }

                setButtonBusy(loginSubmitBtn, true, 'Entrando...');

                const { error } = await supabase.auth.signInWithPassword({ email, password });

                setButtonBusy(loginSubmitBtn, false);

                if (error) {
                    if (loginError) {
                        loginError.textContent = 'Credenciais inválidas ou acesso não autorizado.';
                        loginError.classList.remove('is-hidden');
                    }
                    return;
                }

                loginForm.reset();
                showToast('Login realizado com sucesso.');
            });
        }

        if (logoutBtn) {
            logoutBtn.addEventListener('click', async () => {
                setButtonBusy(logoutBtn, true, 'Saindo...');
                const { error } = await supabase.auth.signOut();
                setButtonBusy(logoutBtn, false);

                if (error) {
                    showToast('Erro ao encerrar sessão.', 'error');
                    return;
                }
                showToast('Sessão encerrada.');
            });
        }
    }

    /* =========================================
       2. ABAS DO PAINEL ADMIN
       ========================================= */
    function initAdminTabs() {
        const navButtons = Array.from(document.querySelectorAll('.admin-nav-btn[data-admin-tab]'));
        const panels = Array.from(document.querySelectorAll('.admin-panel'));

        navButtons.forEach((btn) => {
            btn.addEventListener('click', () => {
                const targetId = btn.dataset.adminTab;
                navButtons.forEach((item) => {
                    const isActive = item.dataset.adminTab === targetId;
                    item.classList.toggle('active', isActive);
                    item.setAttribute('aria-selected', String(isActive));
                });
                panels.forEach((panel) => {
                    panel.classList.toggle('is-hidden', panel.id !== targetId);
                });
            });
        });
    }

    /* =========================================
       3. GERENCIAMENTO DE PROJETOS + UPLOAD
       ========================================= */
    function renderAdminProjectsState(iconClass, message, isError) {
        const list = document.getElementById('adminProjectsList');
        if (!list) return;

        list.textContent = '';
        const box = document.createElement('div');
        box.className = isError ? 'portfolio-state portfolio-state--error' : 'portfolio-state';

        const icon = document.createElement('i');
        icon.className = `ph ${iconClass}`;
        icon.setAttribute('aria-hidden', 'true');

        const p = document.createElement('p');
        p.textContent = message;

        box.appendChild(icon);
        box.appendChild(p);
        list.appendChild(box);
    }

    function populateAdminProjectsCategorySelect() {
        const select = document.getElementById('adminProjectsCategoryFilter');
        if (!select) return;

        const countByCategory = new Map();
        state.projects.forEach((project) => {
            const cat = String(project.categoria || '').trim() || 'Sem categoria';
            countByCategory.set(cat, (countByCategory.get(cat) || 0) + 1);
        });

        const categories = Array.from(countByCategory.keys()).sort((a, b) => comparePtBr(a, b));
        const prev = state.projectsCategoryFilter;

        select.textContent = '';

        const allOpt = document.createElement('option');
        allOpt.value = 'all';
        allOpt.textContent = `Todas as categorias (${state.projects.length})`;
        select.appendChild(allOpt);

        categories.forEach((cat) => {
            const opt = document.createElement('option');
            opt.value = cat;
            opt.textContent = `${cat} (${countByCategory.get(cat) || 0})`;
            select.appendChild(opt);
        });

        const hasPrev = prev === 'all' || categories.includes(prev);
        state.projectsCategoryFilter = hasPrev ? prev : 'all';
        select.value = state.projectsCategoryFilter;
    }

    function updateAdminProjectsSearchClear() {
        const clearBtn = document.getElementById('adminProjectsSearchClearBtn');
        if (clearBtn) {
            clearBtn.classList.toggle('is-hidden', state.projectsSearch.trim().length === 0);
        }
    }

    function updateAdminProjectsPagination(shownCount, totalFiltered) {
        const paginationWrap = document.getElementById('adminProjectsPagination');
        const loadMoreLabel = document.getElementById('adminProjectsLoadMoreLabel');
        if (!paginationWrap) return;

        const remaining = Math.max(0, totalFiltered - shownCount);
        paginationWrap.classList.toggle('is-hidden', remaining === 0);

        if (loadMoreLabel && remaining > 0) {
            const nextBatch = Math.min(ADMIN_PROJECTS_PAGE_SIZE, remaining);
            loadMoreLabel.textContent = `Mostrar mais projetos (+${nextBatch} de ${remaining} ${remaining === 1 ? 'restante' : 'restantes'})`;
        }
    }

    function renderAdminProjects() {
        const list = document.getElementById('adminProjectsList');
        const counterEl = document.getElementById('adminProjectsCounter');
        const resetBtn = document.getElementById('adminProjectsResetBtn');
        if (!list) return;

        const hasSearch = state.projectsSearch.trim().length > 0;
        const hasCatFilter = state.projectsCategoryFilter !== 'all';
        const hasFilter = hasSearch || hasCatFilter;

        if (resetBtn) {
            resetBtn.classList.toggle('is-hidden', !hasFilter);
        }

        if (state.projects.length === 0) {
            if (counterEl) counterEl.textContent = 'Nenhum projeto cadastrado.';
            updateAdminProjectsPagination(0, 0);
            renderAdminProjectsState(
                'ph-folder-open',
                'Nenhum projeto cadastrado ainda. Clique em "Novo Projeto" para começar.',
                false
            );
            return;
        }

        const queryTokens = normalizeSearchText(state.projectsSearch).split(/\s+/).filter(Boolean);
        const filtered = state.projects.filter((project) => {
            const cat = String(project.categoria || '').trim() || 'Sem categoria';
            if (hasCatFilter && cat !== state.projectsCategoryFilter) {
                return false;
            }
            if (queryTokens.length === 0) return true;

            const haystack = normalizeSearchText([
                project.titulo,
                project.descricao,
                cat
            ].join(' '));
            return queryTokens.every((token) => haystack.includes(token));
        });

        if (filtered.length === 0) {
            if (counterEl) {
                counterEl.textContent = `Exibindo 0 de ${state.projects.length} ${state.projects.length === 1 ? 'projeto' : 'projetos'}`;
            }
            updateAdminProjectsPagination(0, 0);
            renderAdminProjectsState(
                'ph-magnifying-glass',
                'Nenhum projeto encontrado para a busca ou categoria selecionada.',
                false
            );
            return;
        }

        const visibleItems = filtered.slice(0, state.projectsVisibleCount);

        if (counterEl) {
            if (hasFilter) {
                counterEl.textContent = `Exibindo ${visibleItems.length} de ${filtered.length} encontrados (total: ${state.projects.length})`;
            } else {
                counterEl.textContent = `Exibindo ${visibleItems.length} de ${state.projects.length} ${state.projects.length === 1 ? 'projeto' : 'projetos'}`;
            }
        }

        list.textContent = '';

        visibleItems.forEach((project) => {
            const images = extractImages(project);

            const card = document.createElement('article');
            card.className = 'card admin-project-card';

            const thumbWrap = document.createElement('div');
            thumbWrap.className = 'portfolio-thumb-wrap';

            if (images.length > 0) {
                const img = document.createElement('img');
                img.src = images[0];
                img.alt = project.titulo || 'Capa do projeto';
                img.className = 'portfolio-thumb';
                img.loading = 'lazy';
                thumbWrap.appendChild(img);
            } else {
                const placeholder = document.createElement('div');
                placeholder.className = 'portfolio-placeholder';
                const icon = document.createElement('i');
                icon.className = 'ph ph-cube';
                icon.setAttribute('aria-hidden', 'true');
                const span = document.createElement('span');
                span.textContent = 'Sem imagem';
                placeholder.appendChild(icon);
                placeholder.appendChild(span);
                thumbWrap.appendChild(placeholder);
            }

            if (project.destaque) {
                const badge = document.createElement('span');
                badge.className = 'portfolio-badge-featured';
                badge.textContent = 'Destaque';
                thumbWrap.appendChild(badge);
            }

            const countBadge = document.createElement('span');
            countBadge.className = 'portfolio-badge-count';
            countBadge.textContent = `${images.length} ${images.length === 1 ? 'imagem' : 'imagens'}`;
            thumbWrap.appendChild(countBadge);

            const body = document.createElement('div');
            body.className = 'portfolio-body';

            const meta = document.createElement('div');
            meta.className = 'admin-project-meta';

            const cat = document.createElement('span');
            cat.className = 'portfolio-category';
            cat.textContent = project.categoria || 'Sem categoria';

            const orderSpan = document.createElement('span');
            orderSpan.textContent = `Ordem: ${project.ordem ?? 0}`;

            meta.appendChild(cat);
            meta.appendChild(orderSpan);

            const title = document.createElement('h3');
            title.className = 'portfolio-title';
            title.textContent = project.titulo || 'Sem título';

            const desc = document.createElement('p');
            desc.className = 'portfolio-desc';
            desc.textContent = project.descricao || 'Sem descrição.';

            body.appendChild(meta);
            body.appendChild(title);
            body.appendChild(desc);

            const actions = document.createElement('div');
            actions.className = 'admin-project-actions';

            const editBtn = document.createElement('button');
            editBtn.type = 'button';
            editBtn.className = 'btn btn-secondary btn-sm';
            const editIcon = document.createElement('i');
            editIcon.className = 'ph ph-pencil-simple';
            editIcon.setAttribute('aria-hidden', 'true');
            const editLabel = document.createElement('span');
            editLabel.textContent = 'Editar';
            editBtn.appendChild(editIcon);
            editBtn.appendChild(editLabel);
            editBtn.addEventListener('click', () => openProjectFormModal(project));

            const deleteBtn = document.createElement('button');
            deleteBtn.type = 'button';
            deleteBtn.className = 'btn btn-danger btn-sm';
            const delIcon = document.createElement('i');
            delIcon.className = 'ph ph-trash';
            delIcon.setAttribute('aria-hidden', 'true');
            const delLabel = document.createElement('span');
            delLabel.textContent = 'Excluir';
            deleteBtn.appendChild(delIcon);
            deleteBtn.appendChild(delLabel);
            deleteBtn.addEventListener('click', () => handleDeleteProject(project));

            actions.appendChild(editBtn);
            actions.appendChild(deleteBtn);

            card.appendChild(thumbWrap);
            card.appendChild(body);
            card.appendChild(actions);

            list.appendChild(card);
        });

        updateAdminProjectsPagination(visibleItems.length, filtered.length);
    }

    async function fetchAllAdminProjects(supabase) {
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

    async function loadAdminProjects() {
        const supabase = getSupabase();
        if (!supabase) return;

        updateAdminProjectsPagination(0, 0);
        renderAdminProjectsState('ph-spinner', 'Carregando projetos...', false);

        try {
            const data = await fetchAllAdminProjects(supabase);
            state.projects = data;
            populateAdminProjectsCategorySelect();
            renderAdminProjects();
        } catch (error) {
            console.error('Erro ao buscar projetos:', error);
            renderAdminProjectsState(
                'ph-warning-circle',
                `Erro ao carregar projetos: ${error && error.message ? error.message : 'erro desconhecido.'}`,
                true
            );
        }
    }

    function renderImagePreviewGrid() {
        const grid = document.getElementById('imagePreviewGrid');
        if (!grid) return;

        grid.textContent = '';

        state.formImages.forEach((url, index) => {
            const item = document.createElement('div');
            item.className = 'image-preview-item';

            const img = document.createElement('img');
            img.src = url;
            img.alt = `Imagem ${index + 1} do projeto`;

            item.appendChild(img);

            if (index === 0) {
                const tag = document.createElement('span');
                tag.className = 'image-cover-tag';
                tag.textContent = 'Capa';
                item.appendChild(tag);
            }

            const controls = document.createElement('div');
            controls.className = 'image-item-controls';

            if (index > 0) {
                const coverBtn = document.createElement('button');
                coverBtn.type = 'button';
                coverBtn.className = 'image-ctrl-btn';
                coverBtn.setAttribute('aria-label', 'Definir como imagem de capa');
                coverBtn.title = 'Definir como capa';
                const starIcon = document.createElement('i');
                starIcon.className = 'ph ph-star';
                starIcon.setAttribute('aria-hidden', 'true');
                coverBtn.appendChild(starIcon);

                coverBtn.addEventListener('click', () => {
                    const [selected] = state.formImages.splice(index, 1);
                    state.formImages.unshift(selected);
                    renderImagePreviewGrid();
                });

                controls.appendChild(coverBtn);
            }

            const removeBtn = document.createElement('button');
            removeBtn.type = 'button';
            removeBtn.className = 'image-ctrl-btn image-ctrl-btn--danger';
            removeBtn.setAttribute('aria-label', `Remover imagem ${index + 1}`);
            removeBtn.title = 'Remover imagem';
            const trashIcon = document.createElement('i');
            trashIcon.className = 'ph ph-trash';
            trashIcon.setAttribute('aria-hidden', 'true');
            removeBtn.appendChild(trashIcon);

            removeBtn.addEventListener('click', () => {
                const [removedUrl] = state.formImages.splice(index, 1);
                if (removedUrl) {
                    if (state.uploadedSessionImages.includes(removedUrl)) {
                        state.uploadedSessionImages = state.uploadedSessionImages.filter((u) => u !== removedUrl);
                        removeStorageUrls([removedUrl]);
                    } else {
                        state.removedSavedImages.push(removedUrl);
                    }
                }
                renderImagePreviewGrid();
            });

            controls.appendChild(removeBtn);
            item.appendChild(controls);
            grid.appendChild(item);
        });
    }

    function openProjectFormModal(project = null) {
        const modal = document.getElementById('projectFormModal');
        const titleEl = document.getElementById('projectFormModalTitle');
        const errorBox = document.getElementById('projectFormError');
        const uploadStatus = document.getElementById('uploadStatus');
        const tituloInput = document.getElementById('projTitulo');
        const categoriaInput = document.getElementById('projCategoria');
        const ordemInput = document.getElementById('projOrdem');
        const descricaoInput = document.getElementById('projDescricao');
        const destaqueInput = document.getElementById('projDestaque');
        const fileInput = document.getElementById('projectImagesInput');

        if (!modal) return;

        state.editingProjectId = project ? project.id : null;
        state.formImages = project ? [...extractImages(project)] : [];
        state.removedSavedImages = [];
        state.uploadedSessionImages = [];

        if (titleEl) titleEl.textContent = project ? 'Editar Projeto' : 'Novo Projeto';
        if (errorBox) {
            errorBox.textContent = '';
            errorBox.classList.add('is-hidden');
        }
        if (uploadStatus) {
            uploadStatus.textContent = '';
            uploadStatus.classList.add('is-hidden');
        }
        if (fileInput) fileInput.value = '';

        if (tituloInput) tituloInput.value = project ? (project.titulo || '') : '';
        if (categoriaInput) categoriaInput.value = project ? (project.categoria || '') : '';
        if (ordemInput) ordemInput.value = project ? String(project.ordem ?? 0) : '0';
        if (descricaoInput) descricaoInput.value = project ? (project.descricao || '') : '';
        if (destaqueInput) destaqueInput.checked = Boolean(project && project.destaque);

        renderImagePreviewGrid();

        modal.classList.remove('is-hidden');
        modal.setAttribute('aria-hidden', 'false');
        document.body.classList.add('modal-open');

        if (tituloInput) tituloInput.focus();
    }

    async function closeProjectFormModal(discardSessionUploads) {
        const modal = document.getElementById('projectFormModal');
        if (!modal || modal.classList.contains('is-hidden')) return;

        if (discardSessionUploads && state.uploadedSessionImages.length > 0) {
            await removeStorageUrls(state.uploadedSessionImages);
        }

        state.editingProjectId = null;
        state.formImages = [];
        state.removedSavedImages = [];
        state.uploadedSessionImages = [];

        modal.classList.add('is-hidden');
        modal.setAttribute('aria-hidden', 'true');
        document.body.classList.remove('modal-open');
    }

    async function handleFilesUpload(fileList) {
        const supabase = getSupabase();
        const uploadStatus = document.getElementById('uploadStatus');
        const saveBtn = document.getElementById('saveProjectBtn');
        const files = Array.from(fileList || []).filter((file) => file.type.startsWith('image/'));

        if (!supabase || files.length === 0) return;

        state.isUploading = true;
        if (saveBtn) saveBtn.disabled = true;

        if (uploadStatus) {
            uploadStatus.classList.remove('is-hidden');
            uploadStatus.textContent = `Enviando ${files.length} ${files.length === 1 ? 'imagem' : 'imagens'} para o bucket ${getBucketName()}...`;
        }

        let uploadedCount = 0;

        for (const file of files) {
            const uniqueSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
            const filePath = `projetos/${uniqueSuffix}-${sanitizeFilename(file.name)}`;

            const { error: uploadError } = await supabase.storage
                .from(getBucketName())
                .upload(filePath, file, {
                    cacheControl: '3600',
                    upsert: false
                });

            if (uploadError) {
                console.error('Erro no upload:', uploadError);
                showToast(`Erro ao enviar ${file.name}: ${uploadError.message}`, 'error');
                continue;
            }

            const { data: publicData } = supabase.storage
                .from(getBucketName())
                .getPublicUrl(filePath);

            if (publicData && publicData.publicUrl) {
                state.formImages.push(publicData.publicUrl);
                state.uploadedSessionImages.push(publicData.publicUrl);
                uploadedCount += 1;
                renderImagePreviewGrid();
            }
        }

        state.isUploading = false;
        if (saveBtn) saveBtn.disabled = false;

        if (uploadStatus) {
            if (uploadedCount > 0) {
                uploadStatus.textContent = `${uploadedCount} ${uploadedCount === 1 ? 'imagem enviada' : 'imagens enviadas'} com sucesso.`;
            } else {
                uploadStatus.classList.add('is-hidden');
            }
        }
    }

    async function handleSaveProject(event) {
        event.preventDefault();
        if (state.isUploading) return;

        const supabase = getSupabase();
        const errorBox = document.getElementById('projectFormError');
        const saveBtn = document.getElementById('saveProjectBtn');

        const titulo = (document.getElementById('projTitulo')?.value || '').trim();
        const categoria = (document.getElementById('projCategoria')?.value || '').trim();
        const ordemRaw = document.getElementById('projOrdem')?.value;
        const ordem = Number.isFinite(Number(ordemRaw)) ? Number(ordemRaw) : 0;
        const descricao = (document.getElementById('projDescricao')?.value || '').trim();
        const destaque = Boolean(document.getElementById('projDestaque')?.checked);

        if (errorBox) {
            errorBox.textContent = '';
            errorBox.classList.add('is-hidden');
        }

        if (!titulo || !categoria) {
            if (errorBox) {
                errorBox.textContent = 'Preencha os campos obrigatórios: Título e Categoria.';
                errorBox.classList.remove('is-hidden');
            }
            return;
        }

        if (!supabase) return;

        const payload = {
            titulo,
            categoria,
            descricao,
            ordem,
            destaque,
            imagens: state.formImages
        };

        setButtonBusy(saveBtn, true, 'Salvando...');

        const response = state.editingProjectId
            ? await supabase.from('projetos').update(payload).eq('id', state.editingProjectId)
            : await supabase.from('projetos').insert(payload);

        setButtonBusy(saveBtn, false);

        if (response.error) {
            console.error('Erro ao salvar projeto:', response.error);
            if (errorBox) {
                errorBox.textContent = `Não foi possível salvar: ${response.error.message}`;
                errorBox.classList.remove('is-hidden');
            }
            return;
        }

        if (state.removedSavedImages.length > 0) {
            await removeStorageUrls(state.removedSavedImages);
        }

        const wasEditing = Boolean(state.editingProjectId);
        await closeProjectFormModal(false);
        showToast(wasEditing ? 'Projeto atualizado com sucesso.' : 'Projeto criado com sucesso.');
        await loadAdminProjects();
    }

    async function handleDeleteProject(project) {
        const supabase = getSupabase();
        if (!supabase || !project || !project.id) return;

        const confirmed = window.confirm(
            `Deseja excluir o projeto "${project.titulo || 'Sem título'}"? Esta ação não pode ser desfeita.`
        );
        if (!confirmed) return;

        const { error } = await supabase
            .from('projetos')
            .delete()
            .eq('id', project.id);

        if (error) {
            console.error('Erro ao excluir projeto:', error);
            showToast(`Erro ao excluir projeto: ${error.message}`, 'error');
            return;
        }

        await removeStorageUrls(extractImages(project));
        showToast('Projeto excluído com sucesso.');
        await loadAdminProjects();
    }

    function initProjectFormEvents() {
        const newProjectBtn = document.getElementById('newProjectBtn');
        const closeBtn = document.getElementById('closeProjectModalBtn');
        const cancelBtn = document.getElementById('cancelProjectModalBtn');
        const modal = document.getElementById('projectFormModal');
        const form = document.getElementById('projectForm');
        const fileInput = document.getElementById('projectImagesInput');
        const dropzone = document.getElementById('uploadDropzone');
        const searchInput = document.getElementById('adminProjectsSearch');
        const clearSearchBtn = document.getElementById('adminProjectsSearchClearBtn');
        const categorySelect = document.getElementById('adminProjectsCategoryFilter');
        const resetBtn = document.getElementById('adminProjectsResetBtn');
        const loadMoreBtn = document.getElementById('adminProjectsLoadMoreBtn');

        if (searchInput) {
            searchInput.addEventListener('input', (event) => {
                state.projectsSearch = event.target.value || '';
                state.projectsVisibleCount = ADMIN_PROJECTS_PAGE_SIZE;
                updateAdminProjectsSearchClear();
                renderAdminProjects();
            });
        }

        if (clearSearchBtn) {
            clearSearchBtn.addEventListener('click', () => {
                state.projectsSearch = '';
                state.projectsVisibleCount = ADMIN_PROJECTS_PAGE_SIZE;
                if (searchInput) {
                    searchInput.value = '';
                    searchInput.focus();
                }
                updateAdminProjectsSearchClear();
                renderAdminProjects();
            });
        }

        if (categorySelect) {
            categorySelect.addEventListener('change', (event) => {
                state.projectsCategoryFilter = event.target.value || 'all';
                state.projectsVisibleCount = ADMIN_PROJECTS_PAGE_SIZE;
                renderAdminProjects();
            });
        }

        if (resetBtn) {
            resetBtn.addEventListener('click', () => {
                state.projectsSearch = '';
                state.projectsCategoryFilter = 'all';
                state.projectsVisibleCount = ADMIN_PROJECTS_PAGE_SIZE;
                if (searchInput) searchInput.value = '';
                if (categorySelect) categorySelect.value = 'all';
                updateAdminProjectsSearchClear();
                renderAdminProjects();
            });
        }

        if (loadMoreBtn) {
            loadMoreBtn.addEventListener('click', () => {
                state.projectsVisibleCount += ADMIN_PROJECTS_PAGE_SIZE;
                renderAdminProjects();
            });
        }

        if (newProjectBtn) {
            newProjectBtn.addEventListener('click', () => openProjectFormModal(null));
        }

        if (closeBtn) {
            closeBtn.addEventListener('click', () => closeProjectFormModal(true));
        }

        if (cancelBtn) {
            cancelBtn.addEventListener('click', () => closeProjectFormModal(true));
        }

        if (modal) {
            modal.addEventListener('click', (event) => {
                if (event.target === modal) {
                    closeProjectFormModal(true);
                }
            });
        }

        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && modal && !modal.classList.contains('is-hidden')) {
                closeProjectFormModal(true);
            }
        });

        if (form) {
            form.addEventListener('submit', handleSaveProject);
        }

        if (fileInput) {
            fileInput.addEventListener('change', (event) => {
                handleFilesUpload(event.target.files);
                event.target.value = '';
            });
        }

        if (dropzone) {
            dropzone.addEventListener('dragover', (event) => {
                event.preventDefault();
                dropzone.classList.add('is-dragover');
            });

            dropzone.addEventListener('dragleave', () => {
                dropzone.classList.remove('is-dragover');
            });

            dropzone.addEventListener('drop', (event) => {
                event.preventDefault();
                dropzone.classList.remove('is-dragover');
                if (event.dataTransfer && event.dataTransfer.files) {
                    handleFilesUpload(event.dataTransfer.files);
                }
            });
        }
    }

    /* =========================================
       4. CONFIGURAÇÕES (TABELA: configuracoes)
       ========================================= */
    function formatConfigLabel(key) {
        const normalized = String(key || '').trim().toLowerCase();
        if (CONFIG_LABELS[normalized]) return CONFIG_LABELS[normalized];
        return normalized
            .replace(/[_-]+/g, ' ')
            .replace(/\b\w/g, (char) => char.toUpperCase());
    }

    function getRowKeyColumn(row) {
        return Object.prototype.hasOwnProperty.call(row, 'chave') ? 'chave' : 'key';
    }

    function getRowValueColumn(row) {
        return Object.prototype.hasOwnProperty.call(row, 'valor') ? 'valor' : 'value';
    }

    function renderAdminConfigs() {
        const container = document.getElementById('configFieldsContainer');
        const actionsBar = document.getElementById('configActionsBar');
        if (!container) return;

        container.textContent = '';

        if (state.configs.length === 0) {
            if (actionsBar) actionsBar.classList.add('is-hidden');
            const empty = document.createElement('div');
            empty.className = 'portfolio-state';
            const icon = document.createElement('i');
            icon.className = 'ph ph-sliders';
            icon.setAttribute('aria-hidden', 'true');
            const p = document.createElement('p');
            p.textContent = 'Nenhum registro encontrado na tabela configuracoes. Use o formulário abaixo para adicionar.';
            empty.appendChild(icon);
            empty.appendChild(p);
            container.appendChild(empty);
            return;
        }

        if (actionsBar) actionsBar.classList.remove('is-hidden');

        state.configs.forEach((row, index) => {
            const keyCol = getRowKeyColumn(row);
            const valCol = getRowValueColumn(row);
            const keyName = String(row[keyCol] || '');
            const currentVal = row[valCol] == null ? '' : String(row[valCol]);
            const inputId = `cfg-field-${index}`;

            const item = document.createElement('div');
            item.className = 'config-item form-field';

            const label = document.createElement('label');
            label.className = 'form-label';
            label.setAttribute('for', inputId);

            const labelText = document.createElement('span');
            labelText.textContent = formatConfigLabel(keyName);

            const keyBadge = document.createElement('span');
            keyBadge.className = 'form-key-tag';
            keyBadge.textContent = keyName;

            label.appendChild(labelText);
            label.appendChild(keyBadge);
            item.appendChild(label);

            if (row.descricao) {
                const help = document.createElement('p');
                help.className = 'form-help';
                help.textContent = String(row.descricao);
                item.appendChild(help);
            }

            const isLongField = keyName.toLowerCase().includes('bio')
                || keyName.toLowerCase().includes('sobre')
                || currentVal.length > 90
                || currentVal.includes('\n');

            const control = document.createElement(isLongField ? 'textarea' : 'input');
            control.id = inputId;
            control.className = isLongField ? 'form-textarea' : 'form-input';
            if (!isLongField) control.type = 'text';
            control.value = currentVal;
            control.dataset.configIndex = String(index);

            item.appendChild(control);
            container.appendChild(item);
        });
    }

    async function loadAdminConfigs() {
        const supabase = getSupabase();
        const container = document.getElementById('configFieldsContainer');
        if (!supabase || !container) return;

        container.textContent = '';
        const loading = document.createElement('div');
        loading.className = 'portfolio-state';
        loading.textContent = 'Carregando configurações...';
        container.appendChild(loading);

        const { data, error } = await supabase
            .from('configuracoes')
            .select('*');

        if (error) {
            console.error('Erro ao carregar configurações:', error);
            container.textContent = '';
            const errBox = document.createElement('div');
            errBox.className = 'portfolio-state portfolio-state--error';
            errBox.textContent = `Erro ao carregar configurações: ${error.message}`;
            container.appendChild(errBox);
            return;
        }

        const rows = Array.isArray(data) ? data : [];
        rows.sort((a, b) => {
            const ka = String(a.chave ?? a.key ?? '');
            const kb = String(b.chave ?? b.key ?? '');
            return ka.localeCompare(kb, 'pt-BR');
        });

        state.configs = rows;
        renderAdminConfigs();
    }

    function initConfigForms() {
        const configForm = document.getElementById('configForm');
        const saveBtn = document.getElementById('saveConfigsBtn');
        const addConfigForm = document.getElementById('addConfigForm');
        const addConfigBtn = document.getElementById('addConfigSubmitBtn');

        if (configForm) {
            configForm.addEventListener('submit', async (event) => {
                event.preventDefault();
                const supabase = getSupabase();
                if (!supabase || state.configs.length === 0) return;

                const inputs = Array.from(
                    configForm.querySelectorAll('[data-config-index]')
                );

                setButtonBusy(saveBtn, true, 'Salvando...');

                let hasError = false;

                for (const input of inputs) {
                    const idx = Number(input.dataset.configIndex);
                    const row = state.configs[idx];
                    if (!row) continue;

                    const keyCol = getRowKeyColumn(row);
                    const valCol = getRowValueColumn(row);
                    const newValue = input.value.trim();

                    const updatePayload = { [valCol]: newValue };
                    const query = Object.prototype.hasOwnProperty.call(row, 'id')
                        ? supabase.from('configuracoes').update(updatePayload).eq('id', row.id)
                        : supabase.from('configuracoes').update(updatePayload).eq(keyCol, row[keyCol]);

                    const { error } = await query;
                    if (error) {
                        console.error(`Erro ao salvar ${row[keyCol]}:`, error);
                        hasError = true;
                        showToast(`Erro ao salvar "${row[keyCol]}": ${error.message}`, 'error');
                        break;
                    }
                }

                setButtonBusy(saveBtn, false);

                if (!hasError) {
                    showToast('Configurações salvas com sucesso.');
                    await loadAdminConfigs();
                }
            });
        }

        if (addConfigForm) {
            addConfigForm.addEventListener('submit', async (event) => {
                event.preventDefault();
                const supabase = getSupabase();
                if (!supabase) return;

                const keyInput = document.getElementById('newConfigKey');
                const valInput = document.getElementById('newConfigValue');
                const chave = keyInput ? keyInput.value.trim() : '';
                const valor = valInput ? valInput.value.trim() : '';

                if (!chave) {
                    showToast('Informe o nome da chave.', 'error');
                    return;
                }

                setButtonBusy(addConfigBtn, true, 'Criando...');

                const { error } = await supabase
                    .from('configuracoes')
                    .upsert({ chave, valor }, { onConflict: 'chave' });

                setButtonBusy(addConfigBtn, false);

                if (error) {
                    console.error('Erro ao criar configuração:', error);
                    showToast(`Erro ao criar configuração: ${error.message}`, 'error');
                    return;
                }

                addConfigForm.reset();
                showToast(`Configuração "${chave}" salva.`);
                await loadAdminConfigs();
            });
        }
    }

    /* =========================================
       5. ENTREGAS PÓS-PAGAMENTO (TABELA: entregas)
       ========================================= */
    function formatCurrency(value) {
        const num = Number(value);
        return Number.isFinite(num) ? currencyFormatter.format(num) : 'R$ 0,00';
    }

    function formatDateTime(isoString) {
        if (!isoString) return '—';
        const date = new Date(isoString);
        if (Number.isNaN(date.getTime())) return '—';
        return dateFormatter.format(date);
    }

    function buildDeliveryUrl(id) {
        return `${DELIVERY_BASE_URL}?id=${encodeURIComponent(String(id || ''))}`;
    }

    function buildDeliveryWhatsAppMessage(delivery) {
        const cliente = String(delivery.cliente_nome || 'cliente').trim();
        const projeto = String(delivery.projeto_titulo || 'seu projeto').trim();
        const valorFormatado = formatCurrency(delivery.valor);
        const link = delivery.entrega_url || buildDeliveryUrl(delivery.id);

        return [
            `Olá, ${cliente}! Tudo bem?`,
            '',
            `O seu projeto *${projeto}* já está finalizado e pronto para entrega!`,
            '',
            `*Valor:* ${valorFormatado}`,
            `*Link de pagamento e download:* ${link}`,
            '',
            'Assim que o pagamento for confirmado, o botão para baixar os arquivos será liberado automaticamente na própria página (disponível por 30 dias após a confirmação).',
            '',
            'Qualquer dúvida, estou à disposição!',
            'Davim Studio'
        ].join('\n');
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

    async function copyTextToClipboard(text, successMessage) {
        try {
            if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
                try {
                    await navigator.clipboard.writeText(text);
                    showToast(successMessage);
                    return;
                } catch (_clipboardErr) {
                    // Fallback para ambientes sem permissão direta da Clipboard API
                }
            }
            copyTextFallback(text);
            showToast(successMessage);
        } catch (_err) {
            showToast('Não foi possível copiar automaticamente.', 'error');
        }
    }

    function isDeliveryAutoExpired(delivery) {
        if (!delivery) return false;
        const rawStatus = String(delivery.status || '').trim().toLowerCase();
        if (rawStatus !== 'pago' || !delivery.pago_em) return false;
        const paidAtMs = Date.parse(delivery.pago_em);
        if (!Number.isFinite(paidAtMs)) return false;
        return (Date.now() - paidAtMs) > DELIVERY_RETENTION_MS;
    }

    function getDeliveryStatusKey(delivery) {
        const rawStatus = String((delivery && delivery.status) || 'pendente').trim().toLowerCase();
        if (rawStatus === 'expirado' || isDeliveryAutoExpired(delivery)) {
            return 'expirado';
        }
        return rawStatus;
    }

    function matchesDeliveryFilter(delivery, filterKey) {
        const statusKey = getDeliveryStatusKey(delivery);
        switch (filterKey) {
            case 'ativas':
                return statusKey !== 'expirado';
            case 'pendentes':
                return statusKey === 'pendente';
            case 'pagas':
                return statusKey === 'pago';
            case 'expiradas':
                return statusKey === 'expirado';
            case 'todas':
            default:
                return true;
        }
    }

    function updateDeliveryFilterUI() {
        let activeCount = 0;
        let pendingCount = 0;
        let paidCount = 0;
        let expiredCount = 0;

        state.deliveries.forEach((item) => {
            const statusKey = getDeliveryStatusKey(item);
            if (statusKey !== 'expirado') activeCount += 1;
            if (statusKey === 'pendente') pendingCount += 1;
            if (statusKey === 'pago') paidCount += 1;
            if (statusKey === 'expirado') expiredCount += 1;
        });

        const allCount = state.deliveries.length;

        const countEls = [
            ['deliveriesActiveCount', activeCount],
            ['deliveriesPendingCount', pendingCount],
            ['deliveriesPaidCount', paidCount],
            ['deliveriesExpiredCount', expiredCount],
            ['deliveriesAllCount', allCount]
        ];
        countEls.forEach(([id, value]) => {
            const el = document.getElementById(id);
            if (el) el.textContent = String(value);
        });

        const filterButtons = document.querySelectorAll('[data-delivery-filter]');
        filterButtons.forEach((btn) => {
            const isSelected = btn.dataset.deliveryFilter === state.deliveryFilter;
            btn.classList.toggle('active', isSelected);
            btn.setAttribute('aria-pressed', String(isSelected));
        });
    }

    function updateAdminDeliveriesSearchClear() {
        const clearBtn = document.getElementById('adminDeliveriesSearchClearBtn');
        if (clearBtn) {
            clearBtn.classList.toggle('is-hidden', state.deliveriesSearch.trim().length === 0);
        }
    }

    function updateAdminDeliveriesPagination(shownCount, totalFiltered) {
        const paginationWrap = document.getElementById('adminDeliveriesPagination');
        const loadMoreLabel = document.getElementById('adminDeliveriesLoadMoreLabel');
        if (!paginationWrap) return;

        const remaining = Math.max(0, totalFiltered - shownCount);
        paginationWrap.classList.toggle('is-hidden', remaining === 0);

        if (loadMoreLabel && remaining > 0) {
            const nextBatch = Math.min(ADMIN_DELIVERIES_PAGE_SIZE, remaining);
            loadMoreLabel.textContent = `Mostrar mais entregas (+${nextBatch} de ${remaining} ${remaining === 1 ? 'restante' : 'restantes'})`;
        }
    }

    function renderAdminDeliveriesState(iconClass, message, isError) {
        const list = document.getElementById('adminDeliveriesList');
        if (!list) return;

        list.textContent = '';
        const box = document.createElement('div');
        box.className = isError ? 'portfolio-state portfolio-state--error' : 'portfolio-state';

        const icon = document.createElement('i');
        icon.className = `ph ${iconClass}`;
        icon.setAttribute('aria-hidden', 'true');

        const p = document.createElement('p');
        p.textContent = message;

        box.appendChild(icon);
        box.appendChild(p);
        list.appendChild(box);
    }

    function renderAdminDeliveries() {
        const list = document.getElementById('adminDeliveriesList');
        const counterEl = document.getElementById('adminDeliveriesCounter');
        const resetBtn = document.getElementById('adminDeliveriesResetBtn');
        if (!list) return;

        updateDeliveryFilterUI();

        const hasSearch = state.deliveriesSearch.trim().length > 0;
        const hasNonDefaultFilter = state.deliveryFilter !== 'ativas';
        if (resetBtn) {
            resetBtn.classList.toggle('is-hidden', !(hasSearch || hasNonDefaultFilter));
        }

        if (state.deliveries.length === 0) {
            if (counterEl) counterEl.textContent = 'Nenhuma entrega cadastrada.';
            updateAdminDeliveriesPagination(0, 0);
            renderAdminDeliveriesState(
                'ph-package',
                'Nenhuma entrega cadastrada ainda. Use o formulário acima para gerar o primeiro link de entrega.',
                false
            );
            return;
        }

        const queryTokens = normalizeSearchText(state.deliveriesSearch).split(/\s+/).filter(Boolean);

        const filteredDeliveries = state.deliveries.filter((delivery) => {
            if (!matchesDeliveryFilter(delivery, state.deliveryFilter)) {
                return false;
            }
            if (queryTokens.length === 0) return true;

            const haystack = normalizeSearchText([
                delivery.cliente_nome,
                delivery.projeto_titulo,
                delivery.descricao
            ].join(' '));
            return queryTokens.every((token) => haystack.includes(token));
        });

        if (filteredDeliveries.length === 0) {
            if (counterEl) {
                counterEl.textContent = `Exibindo 0 de ${state.deliveries.length} ${state.deliveries.length === 1 ? 'entrega' : 'entregas'}`;
            }
            updateAdminDeliveriesPagination(0, 0);
            const emptyMsg = hasSearch
                ? 'Nenhuma entrega encontrada para a busca e filtro selecionados.'
                : 'Nenhuma entrega encontrada neste filtro no momento.';
            renderAdminDeliveriesState(
                hasSearch ? 'ph-magnifying-glass' : 'ph-clock-countdown',
                emptyMsg,
                false
            );
            return;
        }

        const visibleDeliveries = filteredDeliveries.slice(0, state.deliveriesVisibleCount);

        if (counterEl) {
            counterEl.textContent = `Exibindo ${visibleDeliveries.length} de ${filteredDeliveries.length} ${filteredDeliveries.length === 1 ? 'entrega' : 'entregas'} (total: ${state.deliveries.length})`;
        }

        list.textContent = '';

        visibleDeliveries.forEach((delivery) => {
            const statusKey = getDeliveryStatusKey(delivery);
            const autoExpired = isDeliveryAutoExpired(delivery);
            const statusMeta = DELIVERY_STATUS_META[statusKey] || DELIVERY_STATUS_META.pendente;
            const deliveryUrl = buildDeliveryUrl(delivery.id);

            const card = document.createElement('article');
            card.className = statusKey === 'expirado'
                ? 'delivery-admin-card delivery-admin-card--expired'
                : 'delivery-admin-card';

            const top = document.createElement('div');
            top.className = 'delivery-admin-top';

            const info = document.createElement('div');
            info.className = 'delivery-admin-info';

            const client = document.createElement('span');
            client.className = 'delivery-admin-client';
            const userIcon = document.createElement('i');
            userIcon.className = 'ph ph-user';
            userIcon.setAttribute('aria-hidden', 'true');
            const clientText = document.createElement('span');
            clientText.textContent = delivery.cliente_nome || 'Cliente não informado';
            client.appendChild(userIcon);
            client.appendChild(clientText);

            const title = document.createElement('h4');
            title.className = 'delivery-admin-title';
            title.textContent = delivery.projeto_titulo || 'Projeto sem título';

            info.appendChild(client);
            info.appendChild(title);

            if (delivery.descricao) {
                const desc = document.createElement('p');
                desc.className = 'delivery-admin-desc';
                desc.textContent = delivery.descricao;
                info.appendChild(desc);
            }

            const right = document.createElement('div');
            right.className = 'delivery-admin-right';

            const badge = document.createElement('span');
            badge.className = `delivery-badge ${statusMeta.badgeClass}`;
            const badgeIcon = document.createElement('i');
            badgeIcon.className = `ph ${statusMeta.icon}`;
            badgeIcon.setAttribute('aria-hidden', 'true');
            const badgeText = document.createElement('span');
            badgeText.textContent = autoExpired ? 'Expirado (30d)' : statusMeta.label;
            badge.appendChild(badgeIcon);
            badge.appendChild(badgeText);

            const valueEl = document.createElement('strong');
            valueEl.className = 'delivery-admin-value';
            valueEl.textContent = formatCurrency(delivery.valor);

            right.appendChild(badge);
            right.appendChild(valueEl);

            top.appendChild(info);
            top.appendChild(right);

            const footer = document.createElement('div');
            footer.className = 'delivery-admin-footer';

            const dates = document.createElement('div');
            dates.className = 'delivery-admin-dates';

            const createdSpan = document.createElement('span');
            const calIcon = document.createElement('i');
            calIcon.className = 'ph ph-calendar-blank';
            calIcon.setAttribute('aria-hidden', 'true');
            const createdText = document.createElement('span');
            createdText.textContent = `Criado em ${formatDateTime(delivery.criado_em)}`;
            createdSpan.appendChild(calIcon);
            createdSpan.appendChild(createdText);
            dates.appendChild(createdSpan);

            if (delivery.pago_em) {
                const paidSpan = document.createElement('span');
                const checkIcon = document.createElement('i');
                checkIcon.className = 'ph ph-check-circle';
                checkIcon.setAttribute('aria-hidden', 'true');
                const paidText = document.createElement('span');
                paidText.textContent = `Pago em ${formatDateTime(delivery.pago_em)}`;
                paidSpan.appendChild(checkIcon);
                paidSpan.appendChild(paidText);
                dates.appendChild(paidSpan);
            }

            if (autoExpired) {
                const expNote = document.createElement('span');
                const expNoteIcon = document.createElement('i');
                expNoteIcon.className = 'ph ph-clock-countdown';
                expNoteIcon.setAttribute('aria-hidden', 'true');
                const expNoteText = document.createElement('span');
                expNoteText.textContent = `Prazo de ${DELIVERY_RETENTION_DAYS} dias encerrado`;
                expNote.appendChild(expNoteIcon);
                expNote.appendChild(expNoteText);
                dates.appendChild(expNote);
            }

            const actions = document.createElement('div');
            actions.className = 'delivery-admin-actions';

            const copyLinkBtn = document.createElement('button');
            copyLinkBtn.type = 'button';
            copyLinkBtn.className = 'btn btn-secondary btn-sm';
            const linkIcon = document.createElement('i');
            linkIcon.className = 'ph ph-copy';
            linkIcon.setAttribute('aria-hidden', 'true');
            const linkLabel = document.createElement('span');
            linkLabel.textContent = 'Copiar Link';
            copyLinkBtn.appendChild(linkIcon);
            copyLinkBtn.appendChild(linkLabel);
            copyLinkBtn.addEventListener('click', () => {
                copyTextToClipboard(deliveryUrl, 'Link de entrega copiado!');
            });
            actions.appendChild(copyLinkBtn);

            if (statusKey !== 'expirado') {
                const copyWhatsappBtn = document.createElement('button');
                copyWhatsappBtn.type = 'button';
                copyWhatsappBtn.className = 'btn btn-whatsapp-copy btn-sm';
                const waIcon = document.createElement('i');
                waIcon.className = 'ph ph-whatsapp-logo';
                waIcon.setAttribute('aria-hidden', 'true');
                const waLabel = document.createElement('span');
                waLabel.textContent = 'Copiar Mensagem WhatsApp';
                copyWhatsappBtn.appendChild(waIcon);
                copyWhatsappBtn.appendChild(waLabel);
                copyWhatsappBtn.addEventListener('click', () => {
                    copyTextToClipboard(
                        buildDeliveryWhatsAppMessage(delivery),
                        'Mensagem de WhatsApp copiada!'
                    );
                });
                actions.appendChild(copyWhatsappBtn);
            }

            if (statusKey === 'pago') {
                const expireBtn = document.createElement('button');
                expireBtn.type = 'button';
                expireBtn.className = 'btn btn-warning btn-sm';
                const expIcon = document.createElement('i');
                expIcon.className = 'ph ph-clock-countdown';
                expIcon.setAttribute('aria-hidden', 'true');
                const expLabel = document.createElement('span');
                expLabel.textContent = 'Marcar como expirado';
                expireBtn.appendChild(expIcon);
                expireBtn.appendChild(expLabel);
                expireBtn.addEventListener('click', () => handleExpireDelivery(delivery, expireBtn));
                actions.appendChild(expireBtn);
            }

            const deleteBtn = document.createElement('button');
            deleteBtn.type = 'button';
            deleteBtn.className = 'btn btn-danger btn-sm';
            const delIcon = document.createElement('i');
            delIcon.className = 'ph ph-trash';
            delIcon.setAttribute('aria-hidden', 'true');
            const delLabel = document.createElement('span');
            delLabel.textContent = 'Excluir';
            deleteBtn.appendChild(delIcon);
            deleteBtn.appendChild(delLabel);
            deleteBtn.addEventListener('click', () => handleDeleteDelivery(delivery));
            actions.appendChild(deleteBtn);

            footer.appendChild(dates);
            footer.appendChild(actions);

            card.appendChild(top);
            card.appendChild(footer);
            list.appendChild(card);
        });

        updateAdminDeliveriesPagination(visibleDeliveries.length, filteredDeliveries.length);
    }

    async function fetchAllAdminDeliveries(supabase) {
        const allRows = [];
        let from = 0;

        while (true) {
            const { data, error } = await supabase
                .from('entregas')
                .select('*')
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

    async function loadAdminDeliveries() {
        const supabase = getSupabase();
        const refreshBtn = document.getElementById('refreshDeliveriesBtn');
        if (!supabase) return;

        setButtonBusy(refreshBtn, true, 'Atualizando...');
        updateAdminDeliveriesPagination(0, 0);
        renderAdminDeliveriesState('ph-spinner', 'Carregando entregas...', false);

        try {
            const data = await fetchAllAdminDeliveries(supabase);
            state.deliveries = data;
            renderAdminDeliveries();
        } catch (error) {
            console.error('Erro ao carregar entregas:', error);
            renderAdminDeliveriesState(
                'ph-warning-circle',
                `Erro ao carregar entregas: ${error && error.message ? error.message : 'erro desconhecido.'}`,
                true
            );
        } finally {
            setButtonBusy(refreshBtn, false);
        }
    }

    function showCreatedDeliveryBanner(delivery) {
        const banner = document.getElementById('deliveryCreatedBanner');
        const urlEl = document.getElementById('deliveryCreatedUrl');
        if (!banner || !urlEl) return;

        state.lastCreatedDelivery = delivery;
        urlEl.textContent = delivery.entrega_url || buildDeliveryUrl(delivery.id);
        banner.classList.remove('is-hidden');
    }

    async function handleCreateDelivery(event) {
        event.preventDefault();

        const supabase = getSupabase();
        const form = document.getElementById('deliveryForm');
        const errorBox = document.getElementById('deliveryFormError');
        const submitBtn = document.getElementById('createDeliveryBtn');

        const clienteNome = (document.getElementById('deliveryClientName')?.value || '').trim();
        const projetoTitulo = (document.getElementById('deliveryProjectTitle')?.value || '').trim();
        const valorRaw = (document.getElementById('deliveryValue')?.value || '').trim();
        const driveUrl = (document.getElementById('deliveryDriveUrl')?.value || '').trim();
        const descricao = (document.getElementById('deliveryDescription')?.value || '').trim();

        if (errorBox) {
            errorBox.textContent = '';
            errorBox.classList.add('is-hidden');
        }

        const valorNum = Number(valorRaw.replace(',', '.'));

        if (!clienteNome || !projetoTitulo || !driveUrl || !Number.isFinite(valorNum) || valorNum <= 0) {
            if (errorBox) {
                errorBox.textContent = 'Preencha corretamente Nome do Cliente, Título do Projeto, Valor (> 0) e Link do Google Drive.';
                errorBox.classList.remove('is-hidden');
            }
            return;
        }

        if (!supabase) return;

        setButtonBusy(submitBtn, true, 'Gerando link...');

        try {
            const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
            const accessToken = sessionData && sessionData.session
                ? sessionData.session.access_token
                : '';

            if (sessionError || !accessToken) {
                throw new Error('Sessão expirada. Faça login novamente para criar entregas.');
            }

            const response = await fetch('/api/criar-entrega', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    Authorization: `Bearer ${accessToken}`
                },
                body: JSON.stringify({
                    cliente_nome: clienteNome,
                    projeto_titulo: projetoTitulo,
                    descricao,
                    valor: valorNum,
                    drive_url: driveUrl
                })
            });

            const contentType = response.headers.get('content-type') || '';
            const payload = contentType.includes('application/json')
                ? await response.json().catch(() => null)
                : null;

            if (!response.ok || !payload) {
                const msg = (payload && payload.error)
                    ? payload.error
                    : `Falha ao gerar link de entrega (HTTP ${response.status}).`;
                throw new Error(msg);
            }

            if (form) form.reset();
            showCreatedDeliveryBanner(payload);
            showToast('Entrega criada e link de pagamento gerado com sucesso!');
            await loadAdminDeliveries();
        } catch (err) {
            console.error('Erro ao criar entrega:', err);
            const message = err && err.message ? err.message : 'Não foi possível criar a entrega.';
            if (errorBox) {
                errorBox.textContent = message;
                errorBox.classList.remove('is-hidden');
            }
            showToast(message, 'error');
        } finally {
            setButtonBusy(submitBtn, false);
        }
    }

    async function handleExpireDelivery(delivery, triggerBtn) {
        const supabase = getSupabase();
        if (!supabase || !delivery || !delivery.id) return;

        const confirmed = window.confirm(
            `Marcar a entrega "${delivery.projeto_titulo || 'Sem título'}" de ${delivery.cliente_nome || 'cliente'} como expirada? O botão de download será ocultado para o cliente, mantendo o registro salvo no histórico.`
        );
        if (!confirmed) return;

        setButtonBusy(triggerBtn, true, 'Expirando...');

        const { error } = await supabase
            .from('entregas')
            .update({ status: 'expirado' })
            .eq('id', delivery.id);

        setButtonBusy(triggerBtn, false);

        if (error) {
            console.error('Erro ao marcar entrega como expirada:', error);
            showToast(`Erro ao marcar como expirada: ${error.message}`, 'error');
            return;
        }

        showToast('Entrega marcada como expirada.');
        await loadAdminDeliveries();
    }

    async function handleDeleteDelivery(delivery) {
        const supabase = getSupabase();
        if (!supabase || !delivery || !delivery.id) return;

        const confirmed = window.confirm(
            `Deseja excluir a entrega "${delivery.projeto_titulo || 'Sem título'}" de ${delivery.cliente_nome || 'cliente'}? Esta ação não pode ser desfeita.`
        );
        if (!confirmed) return;

        const { error } = await supabase
            .from('entregas')
            .delete()
            .eq('id', delivery.id);

        if (error) {
            console.error('Erro ao excluir entrega:', error);
            showToast(`Erro ao excluir entrega: ${error.message}`, 'error');
            return;
        }

        if (state.lastCreatedDelivery && state.lastCreatedDelivery.id === delivery.id) {
            state.lastCreatedDelivery = null;
            const banner = document.getElementById('deliveryCreatedBanner');
            if (banner) banner.classList.add('is-hidden');
        }

        showToast('Entrega excluída com sucesso.');
        await loadAdminDeliveries();
    }

    function initDeliveryEvents() {
        const form = document.getElementById('deliveryForm');
        const refreshBtn = document.getElementById('refreshDeliveriesBtn');
        const copyCreatedLinkBtn = document.getElementById('copyCreatedLinkBtn');
        const copyCreatedWhatsappBtn = document.getElementById('copyCreatedWhatsappBtn');
        const filterButtons = Array.from(document.querySelectorAll('[data-delivery-filter]'));
        const searchInput = document.getElementById('adminDeliveriesSearch');
        const clearSearchBtn = document.getElementById('adminDeliveriesSearchClearBtn');
        const resetBtn = document.getElementById('adminDeliveriesResetBtn');
        const loadMoreBtn = document.getElementById('adminDeliveriesLoadMoreBtn');

        if (form) {
            form.addEventListener('submit', handleCreateDelivery);
        }

        if (refreshBtn) {
            refreshBtn.addEventListener('click', () => {
                loadAdminDeliveries();
            });
        }

        if (searchInput) {
            searchInput.addEventListener('input', (event) => {
                state.deliveriesSearch = event.target.value || '';
                state.deliveriesVisibleCount = ADMIN_DELIVERIES_PAGE_SIZE;
                updateAdminDeliveriesSearchClear();
                renderAdminDeliveries();
            });
        }

        if (clearSearchBtn) {
            clearSearchBtn.addEventListener('click', () => {
                state.deliveriesSearch = '';
                state.deliveriesVisibleCount = ADMIN_DELIVERIES_PAGE_SIZE;
                if (searchInput) {
                    searchInput.value = '';
                    searchInput.focus();
                }
                updateAdminDeliveriesSearchClear();
                renderAdminDeliveries();
            });
        }

        if (resetBtn) {
            resetBtn.addEventListener('click', () => {
                state.deliveriesSearch = '';
                state.deliveryFilter = 'ativas';
                state.deliveriesVisibleCount = ADMIN_DELIVERIES_PAGE_SIZE;
                if (searchInput) searchInput.value = '';
                updateAdminDeliveriesSearchClear();
                renderAdminDeliveries();
            });
        }

        if (loadMoreBtn) {
            loadMoreBtn.addEventListener('click', () => {
                state.deliveriesVisibleCount += ADMIN_DELIVERIES_PAGE_SIZE;
                renderAdminDeliveries();
            });
        }

        filterButtons.forEach((btn) => {
            btn.addEventListener('click', () => {
                const nextFilter = btn.dataset.deliveryFilter;
                if (!nextFilter || nextFilter === state.deliveryFilter) return;
                state.deliveryFilter = nextFilter;
                state.deliveriesVisibleCount = ADMIN_DELIVERIES_PAGE_SIZE;
                renderAdminDeliveries();
            });
        });

        if (copyCreatedLinkBtn) {
            copyCreatedLinkBtn.addEventListener('click', () => {
                if (!state.lastCreatedDelivery) return;
                const url = state.lastCreatedDelivery.entrega_url
                    || buildDeliveryUrl(state.lastCreatedDelivery.id);
                copyTextToClipboard(url, 'Link de entrega copiado!');
            });
        }

        if (copyCreatedWhatsappBtn) {
            copyCreatedWhatsappBtn.addEventListener('click', () => {
                if (!state.lastCreatedDelivery) return;
                copyTextToClipboard(
                    buildDeliveryWhatsAppMessage(state.lastCreatedDelivery),
                    'Mensagem de WhatsApp copiada!'
                );
            });
        }
    }

    /* =========================================
       6. BIBLIOTECA PESSOAL (biblioteca_areas / biblioteca_livros)
       ========================================= */
    const LIBRARY_HEX_RE = /^#[0-9a-fA-F]{6}$/;
    const LIBRARY_PAGE_SIZE = 1000;

    function normalizeSearchText(value) {
        return String(value || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .trim();
    }

    function sanitizeAreaColor(hex) {
        const value = String(hex || '').trim();
        return LIBRARY_HEX_RE.test(value) ? value.toUpperCase() : '#00B4D8';
    }

    function formatAreaOrder(ordem, fallbackIndex) {
        const num = Number.isFinite(Number(ordem)) && Number(ordem) > 0
            ? Number(ordem)
            : fallbackIndex + 1;
        return String(num).padStart(2, '0');
    }

    function comparePtBr(a, b) {
        return String(a || '').localeCompare(String(b || ''), 'pt-BR', {
            sensitivity: 'base',
            numeric: true
        });
    }

    function findAreaById(areaId) {
        return state.libraryAreas.find((area) => String(area.id) === String(areaId)) || null;
    }

    function sortBooksByOrder(books) {
        return [...books].sort((a, b) => {
            const orderDiff = (Number(a.ordem) || 0) - (Number(b.ordem) || 0);
            if (orderDiff !== 0) return orderDiff;
            return comparePtBr(a.titulo, b.titulo);
        });
    }

    function groupAreaBooksBySubarea(areaBooks) {
        const groups = [];
        const byKey = new Map();

        sortBooksByOrder(areaBooks).forEach((book) => {
            const label = String(book.subarea || '').trim() || 'Geral';
            const key = normalizeSearchText(label);
            let group = byKey.get(key);
            if (!group) {
                group = { name: label, key, books: [] };
                byKey.set(key, group);
                groups.push(group);
            }
            group.books.push(book);
        });

        return groups;
    }

    function getSubareasForArea(areaId) {
        const areaBooks = state.libraryBooks.filter((book) => String(book.area_id) === String(areaId));
        return groupAreaBooksBySubarea(areaBooks).map((group) => group.name);
    }

    async function fetchAllLibraryRows(supabase, table, columns, orderColumn) {
        const rows = [];
        let from = 0;

        while (true) {
            const { data, error } = await supabase
                .from(table)
                .select(columns)
                .order(orderColumn, { ascending: true })
                .range(from, from + LIBRARY_PAGE_SIZE - 1);

            if (error) {
                throw error;
            }

            if (!Array.isArray(data) || data.length === 0) {
                break;
            }

            rows.push(...data);

            if (data.length < LIBRARY_PAGE_SIZE) {
                break;
            }

            from += LIBRARY_PAGE_SIZE;
        }

        return rows;
    }

    function renderAdminLibraryState(iconClass, message, isError) {
        const list = document.getElementById('adminLibraryList');
        if (!list) return;

        list.textContent = '';
        const box = document.createElement('div');
        box.className = isError ? 'portfolio-state portfolio-state--error' : 'portfolio-state';

        const icon = document.createElement('i');
        icon.className = `ph ${iconClass}`;
        icon.setAttribute('aria-hidden', 'true');

        const p = document.createElement('p');
        p.textContent = message;

        box.appendChild(icon);
        box.appendChild(p);
        list.appendChild(box);
    }

    function populateLibraryAreaFilterSelect() {
        const select = document.getElementById('adminLibraryAreaFilter');
        if (!select) return;

        const countByArea = new Map();
        state.libraryBooks.forEach((book) => {
            const key = String(book.area_id);
            countByArea.set(key, (countByArea.get(key) || 0) + 1);
        });

        const prevValue = state.libraryAreaFilter;
        select.textContent = '';

        const allOption = document.createElement('option');
        allOption.value = 'all';
        allOption.textContent = `Todas as áreas (${state.libraryBooks.length})`;
        select.appendChild(allOption);

        state.libraryAreas.forEach((area, index) => {
            const key = String(area.id);
            const opt = document.createElement('option');
            opt.value = key;
            opt.textContent = `${formatAreaOrder(area.ordem, index)}. ${area.nome} (${countByArea.get(key) || 0})`;
            select.appendChild(opt);
        });

        const hasPrev = prevValue === 'all' || state.libraryAreas.some((a) => String(a.id) === prevValue);
        state.libraryAreaFilter = hasPrev ? prevValue : 'all';
        select.value = state.libraryAreaFilter;
    }

    function populateBookAreaSelect(selectedAreaId) {
        const select = document.getElementById('bookAreaId');
        if (!select) return;

        select.textContent = '';

        if (state.libraryAreas.length === 0) {
            const opt = document.createElement('option');
            opt.value = '';
            opt.textContent = 'Cadastre uma área primeiro';
            select.appendChild(opt);
            select.disabled = true;
            return;
        }

        select.disabled = false;

        state.libraryAreas.forEach((area, index) => {
            const opt = document.createElement('option');
            opt.value = String(area.id);
            opt.textContent = `${formatAreaOrder(area.ordem, index)}. ${area.nome}`;
            select.appendChild(opt);
        });

        const hasSelected = selectedAreaId != null
            && state.libraryAreas.some((a) => String(a.id) === String(selectedAreaId));
        select.value = hasSelected ? String(selectedAreaId) : String(state.libraryAreas[0].id);
    }

    function populateBookSubareaSuggestions(areaId) {
        const datalist = document.getElementById('bookSubareaSuggestions');
        if (!datalist) return;

        datalist.textContent = '';
        const subareas = getSubareasForArea(areaId);
        subareas.forEach((name) => {
            const opt = document.createElement('option');
            opt.value = name;
            datalist.appendChild(opt);
        });
    }

    function updateAdminLibrarySearchClear() {
        const clearBtn = document.getElementById('adminLibrarySearchClearBtn');
        if (clearBtn) {
            clearBtn.classList.toggle('is-hidden', state.librarySearch.trim().length === 0);
        }
    }

    function renderAdminLibrary() {
        const list = document.getElementById('adminLibraryList');
        const counterEl = document.getElementById('adminLibraryCounter');
        const resetBtn = document.getElementById('adminLibraryResetBtn');
        if (!list) return;

        const hasSearch = state.librarySearch.trim().length > 0;
        const hasAreaFilter = state.libraryAreaFilter !== 'all';
        const hasFilter = hasSearch || hasAreaFilter;

        if (resetBtn) {
            resetBtn.classList.toggle('is-hidden', !hasFilter);
        }

        if (state.libraryAreas.length === 0) {
            if (counterEl) counterEl.textContent = 'Nenhuma área cadastrada.';
            renderAdminLibraryState(
                'ph-books',
                'Nenhuma área cadastrada ainda. Clique em "Gerenciar Áreas" para criar a primeira área ou execute o script seed_biblioteca.sql no Supabase.',
                false
            );
            return;
        }

        const queryTokens = normalizeSearchText(state.librarySearch).split(/\s+/).filter(Boolean);
        const areaMap = new Map();
        state.libraryAreas.forEach((area) => areaMap.set(String(area.id), area));

        const filteredBooks = state.libraryBooks.filter((book) => {
            if (hasAreaFilter && String(book.area_id) !== state.libraryAreaFilter) {
                return false;
            }
            if (queryTokens.length === 0) return true;

            const area = areaMap.get(String(book.area_id));
            const haystack = normalizeSearchText([
                book.titulo,
                book.autor,
                book.subarea,
                area ? area.nome : ''
            ].join(' '));

            return queryTokens.every((token) => haystack.includes(token));
        });

        if (counterEl) {
            const total = state.libraryBooks.length;
            const areasCount = state.libraryAreas.length;
            counterEl.textContent = `Exibindo ${filteredBooks.length} de ${total} ${total === 1 ? 'livro' : 'livros'} em ${areasCount} ${areasCount === 1 ? 'área' : 'áreas'}`;
        }

        const booksByArea = new Map();
        filteredBooks.forEach((book) => {
            const key = String(book.area_id);
            if (!booksByArea.has(key)) booksByArea.set(key, []);
            booksByArea.get(key).push(book);
        });

        const areasToRender = state.libraryAreas.filter((area) => {
            const key = String(area.id);
            if (hasAreaFilter) return key === state.libraryAreaFilter;
            if (hasSearch) return booksByArea.has(key);
            return true;
        });

        if (areasToRender.length === 0 || (hasSearch && filteredBooks.length === 0)) {
            renderAdminLibraryState(
                'ph-magnifying-glass',
                'Nenhum livro encontrado para a busca ou filtro selecionado.',
                false
            );
            return;
        }

        list.textContent = '';

        areasToRender.forEach((area) => {
            const areaKey = String(area.id);
            const areaIndex = state.libraryAreas.findIndex((item) => String(item.id) === areaKey);
            const areaBooks = booksByArea.get(areaKey) || [];

            const card = document.createElement('article');
            card.className = 'admin-library-area';
            card.style.setProperty('--area-accent', sanitizeAreaColor(area.cor));

            const header = document.createElement('div');
            header.className = 'admin-library-area-header';

            const info = document.createElement('div');
            info.className = 'admin-library-area-info';

            const orderBadge = document.createElement('span');
            orderBadge.className = 'admin-library-order-badge';
            orderBadge.textContent = formatAreaOrder(area.ordem, areaIndex);

            const titleGroup = document.createElement('div');
            const h3 = document.createElement('h3');
            h3.className = 'admin-library-area-title';
            h3.textContent = area.nome || 'Área sem nome';
            titleGroup.appendChild(h3);

            if (area.subtitulo) {
                const sub = document.createElement('p');
                sub.className = 'admin-library-area-sub';
                sub.textContent = area.subtitulo;
                titleGroup.appendChild(sub);
            }

            info.appendChild(orderBadge);
            info.appendChild(titleGroup);

            const headerActions = document.createElement('div');
            headerActions.className = 'admin-library-area-actions';

            const countPill = document.createElement('span');
            countPill.className = 'admin-library-count-pill';
            countPill.textContent = `${areaBooks.length} ${areaBooks.length === 1 ? 'livro' : 'livros'}`;

            const addInAreaBtn = document.createElement('button');
            addInAreaBtn.type = 'button';
            addInAreaBtn.className = 'btn btn-secondary btn-sm';
            const addIcon = document.createElement('i');
            addIcon.className = 'ph ph-plus';
            addIcon.setAttribute('aria-hidden', 'true');
            const addLabel = document.createElement('span');
            addLabel.textContent = 'Adicionar livro';
            addInAreaBtn.appendChild(addIcon);
            addInAreaBtn.appendChild(addLabel);
            addInAreaBtn.addEventListener('click', () => openBookFormModal(null, area.id));

            const editAreaBtn = document.createElement('button');
            editAreaBtn.type = 'button';
            editAreaBtn.className = 'btn btn-secondary btn-icon';
            editAreaBtn.setAttribute('aria-label', `Editar área ${area.nome}`);
            editAreaBtn.title = 'Editar área';
            const editAreaIcon = document.createElement('i');
            editAreaIcon.className = 'ph ph-sliders-horizontal';
            editAreaIcon.setAttribute('aria-hidden', 'true');
            editAreaBtn.appendChild(editAreaIcon);
            editAreaBtn.addEventListener('click', () => openAreasModal(area));

            headerActions.appendChild(countPill);
            headerActions.appendChild(addInAreaBtn);
            headerActions.appendChild(editAreaBtn);

            header.appendChild(info);
            header.appendChild(headerActions);

            const body = document.createElement('div');
            body.className = 'admin-library-area-body';

            if (areaBooks.length === 0) {
                const emptyP = document.createElement('p');
                emptyP.className = 'admin-library-empty-sub';
                emptyP.textContent = 'Nenhum livro nesta área ainda.';
                body.appendChild(emptyP);
            } else {
                const subareas = groupAreaBooksBySubarea(areaBooks);

                subareas.forEach((subarea) => {
                    const subWrap = document.createElement('div');
                    subWrap.className = 'admin-library-subarea';

                    const subHeader = document.createElement('div');
                    subHeader.className = 'admin-library-subarea-header';

                    const subTitle = document.createElement('h4');
                    subTitle.className = 'admin-library-subarea-title';
                    subTitle.textContent = subarea.name;

                    const subCount = document.createElement('span');
                    subCount.className = 'admin-library-subarea-count';
                    subCount.textContent = `${subarea.books.length} ${subarea.books.length === 1 ? 'livro' : 'livros'}`;

                    subHeader.appendChild(subTitle);
                    subHeader.appendChild(subCount);

                    const ul = document.createElement('ul');
                    ul.className = 'admin-book-list';

                    subarea.books.forEach((book, idx) => {
                        const li = document.createElement('li');
                        li.className = 'admin-book-row';

                        const bookInfo = document.createElement('div');
                        bookInfo.className = 'admin-book-info';

                        const indexBadge = document.createElement('span');
                        indexBadge.className = 'admin-book-index';
                        indexBadge.textContent = `#${idx + 1}`;

                        const textWrap = document.createElement('div');
                        textWrap.className = 'admin-book-text';

                        const titleEl = document.createElement('span');
                        titleEl.className = 'admin-book-title';
                        titleEl.textContent = book.titulo || 'Sem título';

                        const authorEl = document.createElement('span');
                        authorEl.className = 'admin-book-author';
                        authorEl.textContent = String(book.autor || '').trim() || 'Sem autor especificado';

                        textWrap.appendChild(titleEl);
                        textWrap.appendChild(authorEl);

                        bookInfo.appendChild(indexBadge);
                        bookInfo.appendChild(textWrap);

                        const actions = document.createElement('div');
                        actions.className = 'admin-book-actions';

                        const canMoveUp = !hasSearch && idx > 0 && !state.isReorderingLibrary;
                        const canMoveDown = !hasSearch && idx < subarea.books.length - 1 && !state.isReorderingLibrary;

                        const upBtn = document.createElement('button');
                        upBtn.type = 'button';
                        upBtn.className = 'btn btn-secondary btn-icon';
                        upBtn.disabled = !canMoveUp;
                        upBtn.setAttribute('aria-label', `Subir livro ${book.titulo}`);
                        upBtn.title = hasSearch ? 'Limpe a busca para reordenar' : 'Subir na subárea';
                        const upIcon = document.createElement('i');
                        upIcon.className = 'ph ph-arrow-up';
                        upIcon.setAttribute('aria-hidden', 'true');
                        upBtn.appendChild(upIcon);
                        upBtn.addEventListener('click', () => handleMoveBook(book, -1));

                        const downBtn = document.createElement('button');
                        downBtn.type = 'button';
                        downBtn.className = 'btn btn-secondary btn-icon';
                        downBtn.disabled = !canMoveDown;
                        downBtn.setAttribute('aria-label', `Descer livro ${book.titulo}`);
                        downBtn.title = hasSearch ? 'Limpe a busca para reordenar' : 'Descer na subárea';
                        const downIcon = document.createElement('i');
                        downIcon.className = 'ph ph-arrow-down';
                        downIcon.setAttribute('aria-hidden', 'true');
                        downBtn.appendChild(downIcon);
                        downBtn.addEventListener('click', () => handleMoveBook(book, 1));

                        const editBtn = document.createElement('button');
                        editBtn.type = 'button';
                        editBtn.className = 'btn btn-secondary btn-icon';
                        editBtn.setAttribute('aria-label', `Editar livro ${book.titulo}`);
                        editBtn.title = 'Editar / mover livro';
                        const editIcon = document.createElement('i');
                        editIcon.className = 'ph ph-pencil-simple';
                        editIcon.setAttribute('aria-hidden', 'true');
                        editBtn.appendChild(editIcon);
                        editBtn.addEventListener('click', () => openBookFormModal(book));

                        const delBtn = document.createElement('button');
                        delBtn.type = 'button';
                        delBtn.className = 'btn btn-danger btn-icon';
                        delBtn.setAttribute('aria-label', `Excluir livro ${book.titulo}`);
                        delBtn.title = 'Excluir livro';
                        const delIcon = document.createElement('i');
                        delIcon.className = 'ph ph-trash';
                        delIcon.setAttribute('aria-hidden', 'true');
                        delBtn.appendChild(delIcon);
                        delBtn.addEventListener('click', () => handleDeleteBook(book, delBtn));

                        actions.appendChild(upBtn);
                        actions.appendChild(downBtn);
                        actions.appendChild(editBtn);
                        actions.appendChild(delBtn);

                        li.appendChild(bookInfo);
                        li.appendChild(actions);
                        ul.appendChild(li);
                    });

                    subWrap.appendChild(subHeader);
                    subWrap.appendChild(ul);
                    body.appendChild(subWrap);
                });
            }

            card.appendChild(header);
            card.appendChild(body);
            list.appendChild(card);
        });
    }

    async function loadAdminLibrary() {
        const supabase = getSupabase();
        const refreshBtn = document.getElementById('refreshLibraryBtn');
        if (!supabase) return;

        setButtonBusy(refreshBtn, true, 'Atualizando...');
        renderAdminLibraryState('ph-spinner', 'Carregando biblioteca...', false);

        try {
            const [areas, books] = await Promise.all([
                fetchAllLibraryRows(supabase, 'biblioteca_areas', 'id, ordem, nome, subtitulo, cor', 'ordem'),
                fetchAllLibraryRows(supabase, 'biblioteca_livros', 'id, area_id, subarea, ordem, autor, titulo', 'ordem')
            ]);

            state.libraryAreas = areas.sort((a, b) => (Number(a.ordem) || 0) - (Number(b.ordem) || 0));
            state.libraryBooks = books;

            populateLibraryAreaFilterSelect();
            renderAdminLibrary();

            const areasModal = document.getElementById('libraryAreasModal');
            if (areasModal && !areasModal.classList.contains('is-hidden')) {
                renderAdminAreasList();
            }
        } catch (err) {
            console.error('Erro ao carregar biblioteca:', err);
            renderAdminLibraryState(
                'ph-warning-circle',
                `Erro ao carregar biblioteca: ${err && err.message ? err.message : 'verifique as tabelas no Supabase.'}`,
                true
            );
        } finally {
            setButtonBusy(refreshBtn, false);
        }
    }

    async function normalizeAreaBookOrders(supabase, areaId) {
        const areaBooks = state.libraryBooks.filter((b) => String(b.area_id) === String(areaId));
        const groups = groupAreaBooksBySubarea(areaBooks);
        const updates = [];

        groups.forEach((group, subIdx) => {
            group.books.forEach((book, bookIdx) => {
                const targetOrder = (subIdx + 1) * 100 + (bookIdx + 1);
                if (Number(book.ordem) !== targetOrder) {
                    updates.push({ id: book.id, ordem: targetOrder });
                    book.ordem = targetOrder;
                }
            });
        });

        for (const item of updates) {
            const { error } = await supabase
                .from('biblioteca_livros')
                .update({ ordem: item.ordem })
                .eq('id', item.id);
            if (error) throw error;
        }
    }

    async function computeNextBookOrder(supabase, areaId, subareaName, excludeBookId) {
        const areaBooks = state.libraryBooks.filter(
            (b) => String(b.area_id) === String(areaId) && String(b.id) !== String(excludeBookId || '')
        );
        const targetSubKey = normalizeSearchText(subareaName);

        const sameSubBooks = areaBooks.filter(
            (b) => normalizeSearchText(b.subarea) === targetSubKey
        );

        if (sameSubBooks.length > 0) {
            const maxInSub = Math.max(...sameSubBooks.map((b) => Number(b.ordem) || 0));
            const candidate = maxInSub + 1;
            const hasCollision = areaBooks.some(
                (b) => normalizeSearchText(b.subarea) !== targetSubKey && Number(b.ordem) === candidate
            );

            if (!hasCollision) {
                return candidate;
            }

            await normalizeAreaBookOrders(supabase, areaId);
            const refreshedSameSub = state.libraryBooks.filter(
                (b) => String(b.area_id) === String(areaId)
                    && String(b.id) !== String(excludeBookId || '')
                    && normalizeSearchText(b.subarea) === targetSubKey
            );
            const refreshedMax = Math.max(...refreshedSameSub.map((b) => Number(b.ordem) || 0));
            return refreshedMax + 1;
        }

        if (areaBooks.length === 0) {
            return 101;
        }

        const maxInArea = Math.max(...areaBooks.map((b) => Number(b.ordem) || 0));
        return (Math.floor(maxInArea / 100) + 1) * 100 + 1;
    }

    function openBookFormModal(book = null, presetAreaId = null) {
        const modal = document.getElementById('bookFormModal');
        const titleEl = document.getElementById('bookFormModalTitle');
        const errorBox = document.getElementById('bookFormError');
        const areaSelect = document.getElementById('bookAreaId');
        const subareaInput = document.getElementById('bookSubarea');
        const tituloInput = document.getElementById('bookTitulo');
        const autorInput = document.getElementById('bookAutor');

        if (!modal) return;

        if (state.libraryAreas.length === 0) {
            showToast('Cadastre pelo menos uma área antes de adicionar livros.', 'error');
            openAreasModal(null);
            return;
        }

        state.editingBookId = book ? book.id : null;

        if (titleEl) titleEl.textContent = book ? 'Editar Livro' : 'Novo Livro';
        if (errorBox) {
            errorBox.textContent = '';
            errorBox.classList.add('is-hidden');
        }

        const initialAreaId = book
            ? book.area_id
            : (presetAreaId != null
                ? presetAreaId
                : (state.libraryAreaFilter !== 'all' ? state.libraryAreaFilter : state.libraryAreas[0].id));

        populateBookAreaSelect(initialAreaId);
        populateBookSubareaSuggestions(areaSelect ? areaSelect.value : initialAreaId);

        if (subareaInput) subareaInput.value = book ? (book.subarea || '') : '';
        if (tituloInput) tituloInput.value = book ? (book.titulo || '') : '';
        if (autorInput) autorInput.value = book ? (book.autor || '') : '';

        modal.classList.remove('is-hidden');
        modal.setAttribute('aria-hidden', 'false');
        syncBodyModalLock();

        if (tituloInput) {
            (book ? tituloInput : subareaInput || tituloInput).focus();
        }
    }

    function closeBookFormModal() {
        const modal = document.getElementById('bookFormModal');
        if (!modal || modal.classList.contains('is-hidden')) return;

        state.editingBookId = null;
        modal.classList.add('is-hidden');
        modal.setAttribute('aria-hidden', 'true');
        syncBodyModalLock();
    }

    async function handleSaveBook(event) {
        event.preventDefault();
        const supabase = getSupabase();
        const errorBox = document.getElementById('bookFormError');
        const saveBtn = document.getElementById('saveBookBtn');

        const selectedAreaVal = document.getElementById('bookAreaId')?.value || '';
        const areaObj = findAreaById(selectedAreaVal);
        const subarea = (document.getElementById('bookSubarea')?.value || '').trim();
        const titulo = (document.getElementById('bookTitulo')?.value || '').trim();
        const autor = (document.getElementById('bookAutor')?.value || '').trim();

        if (errorBox) {
            errorBox.textContent = '';
            errorBox.classList.add('is-hidden');
        }

        if (!areaObj || !subarea || !titulo) {
            if (errorBox) {
                errorBox.textContent = 'Preencha os campos obrigatórios: Área, Subárea e Título.';
                errorBox.classList.remove('is-hidden');
            }
            return;
        }

        if (!supabase) return;

        setButtonBusy(saveBtn, true, 'Salvando...');

        try {
            const existingBook = state.editingBookId
                ? state.libraryBooks.find((b) => String(b.id) === String(state.editingBookId))
                : null;

            const movedLocation = !existingBook
                || String(existingBook.area_id) !== String(areaObj.id)
                || normalizeSearchText(existingBook.subarea) !== normalizeSearchText(subarea);

            const ordem = movedLocation
                ? await computeNextBookOrder(supabase, areaObj.id, subarea, state.editingBookId)
                : Number(existingBook.ordem) || 101;

            const payload = {
                area_id: areaObj.id,
                subarea,
                ordem,
                autor,
                titulo
            };

            const response = state.editingBookId
                ? await supabase.from('biblioteca_livros').update(payload).eq('id', state.editingBookId)
                : await supabase.from('biblioteca_livros').insert(payload);

            if (response.error) {
                throw response.error;
            }

            const wasEditing = Boolean(state.editingBookId);
            closeBookFormModal();
            showToast(wasEditing ? 'Livro atualizado com sucesso.' : 'Livro adicionado à biblioteca.');
            await loadAdminLibrary();
        } catch (err) {
            console.error('Erro ao salvar livro:', err);
            const message = err && err.message ? err.message : 'Não foi possível salvar o livro.';
            if (errorBox) {
                errorBox.textContent = message;
                errorBox.classList.remove('is-hidden');
            }
            showToast(`Erro ao salvar livro: ${message}`, 'error');
        } finally {
            setButtonBusy(saveBtn, false);
        }
    }

    async function handleDeleteBook(book, triggerBtn) {
        const supabase = getSupabase();
        if (!supabase || !book || !book.id) return;

        const confirmed = window.confirm(
            `Deseja excluir o livro "${book.titulo || 'Sem título'}" da biblioteca? Esta ação não pode ser desfeita.`
        );
        if (!confirmed) return;

        if (triggerBtn) triggerBtn.disabled = true;

        const { error } = await supabase
            .from('biblioteca_livros')
            .delete()
            .eq('id', book.id);

        if (triggerBtn) triggerBtn.disabled = false;

        if (error) {
            console.error('Erro ao excluir livro:', error);
            showToast(`Erro ao excluir livro: ${error.message}`, 'error');
            return;
        }

        showToast('Livro excluído com sucesso.');
        await loadAdminLibrary();
    }

    async function handleMoveBook(book, direction) {
        const supabase = getSupabase();
        if (!supabase || !book || state.isReorderingLibrary) return;

        const targetSubKey = normalizeSearchText(book.subarea);
        const siblings = sortBooksByOrder(
            state.libraryBooks.filter(
                (item) => String(item.area_id) === String(book.area_id)
                    && normalizeSearchText(item.subarea) === targetSubKey
            )
        );

        const currentIndex = siblings.findIndex((item) => String(item.id) === String(book.id));
        const targetIndex = currentIndex + direction;
        if (currentIndex === -1 || targetIndex < 0 || targetIndex >= siblings.length) return;

        const neighbor = siblings[targetIndex];
        state.isReorderingLibrary = true;
        renderAdminLibrary();

        try {
            if (Number(book.ordem) !== Number(neighbor.ordem)) {
                const { error: err1 } = await supabase
                    .from('biblioteca_livros')
                    .update({ ordem: Number(neighbor.ordem) })
                    .eq('id', book.id);
                if (err1) throw err1;

                const { error: err2 } = await supabase
                    .from('biblioteca_livros')
                    .update({ ordem: Number(book.ordem) })
                    .eq('id', neighbor.id);
                if (err2) throw err2;
            } else {
                const reordered = [...siblings];
                const [moved] = reordered.splice(currentIndex, 1);
                reordered.splice(targetIndex, 0, moved);
                const baseOrder = Math.max(1, Number(reordered[0].ordem) || 101);

                for (let i = 0; i < reordered.length; i += 1) {
                    const { error } = await supabase
                        .from('biblioteca_livros')
                        .update({ ordem: baseOrder + i })
                        .eq('id', reordered[i].id);
                    if (error) throw error;
                }
            }

            showToast('Ordem dos livros atualizada.');
            await loadAdminLibrary();
        } catch (err) {
            console.error('Erro ao reordenar livro:', err);
            showToast(`Erro ao reordenar livro: ${err && err.message ? err.message : 'tente novamente.'}`, 'error');
        } finally {
            state.isReorderingLibrary = false;
            renderAdminLibrary();
        }
    }

    function setAreaFormMode(area = null) {
        const heading = document.getElementById('areaFormHeading');
        const cancelEditBtn = document.getElementById('cancelAreaEditBtn');
        const errorBox = document.getElementById('areaFormError');
        const nomeInput = document.getElementById('areaNome');
        const subInput = document.getElementById('areaSubtitulo');
        const corInput = document.getElementById('areaCor');
        const corHexInput = document.getElementById('areaCorHex');
        const saveBtn = document.getElementById('saveAreaBtn');

        state.editingAreaId = area ? area.id : null;

        if (errorBox) {
            errorBox.textContent = '';
            errorBox.classList.add('is-hidden');
        }

        const isEditing = Boolean(area);
        if (heading) heading.textContent = isEditing ? `Editando área: ${area.nome}` : 'Nova Área';
        if (cancelEditBtn) cancelEditBtn.classList.toggle('is-hidden', !isEditing);

        const safeColor = sanitizeAreaColor(area ? area.cor : '#00B4D8');
        if (nomeInput) nomeInput.value = area ? (area.nome || '') : '';
        if (subInput) subInput.value = area ? (area.subtitulo || '') : '';
        if (corInput) corInput.value = safeColor;
        if (corHexInput) corHexInput.value = safeColor;

        if (saveBtn) {
            const labelSpan = saveBtn.querySelector('span');
            const icon = saveBtn.querySelector('i');
            const label = isEditing ? 'Salvar Alterações' : 'Adicionar Área';
            saveBtn.dataset.originalLabel = label;
            if (labelSpan) labelSpan.textContent = label;
            if (icon) icon.className = isEditing ? 'ph ph-floppy-disk' : 'ph ph-plus-circle';
        }
    }

    function renderAdminAreasList() {
        const list = document.getElementById('adminAreasList');
        if (!list) return;

        list.textContent = '';

        if (state.libraryAreas.length === 0) {
            const empty = document.createElement('p');
            empty.className = 'admin-library-empty-sub';
            empty.textContent = 'Nenhuma área cadastrada ainda.';
            list.appendChild(empty);
            return;
        }

        const countByArea = new Map();
        state.libraryBooks.forEach((book) => {
            const key = String(book.area_id);
            countByArea.set(key, (countByArea.get(key) || 0) + 1);
        });

        state.libraryAreas.forEach((area, index) => {
            const areaKey = String(area.id);
            const booksCount = countByArea.get(areaKey) || 0;

            const row = document.createElement('div');
            row.className = 'admin-area-row';
            row.style.setProperty('--area-accent', sanitizeAreaColor(area.cor));

            const info = document.createElement('div');
            info.className = 'admin-area-row-info';

            const orderBadge = document.createElement('span');
            orderBadge.className = 'admin-library-order-badge';
            orderBadge.textContent = formatAreaOrder(area.ordem, index);

            const meta = document.createElement('div');
            meta.className = 'admin-area-row-meta';

            const nameEl = document.createElement('span');
            nameEl.className = 'admin-area-row-name';
            nameEl.textContent = area.nome || 'Área sem nome';
            meta.appendChild(nameEl);

            if (area.subtitulo) {
                const subEl = document.createElement('span');
                subEl.className = 'admin-area-row-sub';
                subEl.textContent = area.subtitulo;
                meta.appendChild(subEl);
            }

            info.appendChild(orderBadge);
            info.appendChild(meta);

            const actions = document.createElement('div');
            actions.className = 'admin-area-row-actions';

            const countPill = document.createElement('span');
            countPill.className = 'admin-library-count-pill';
            countPill.textContent = `${booksCount} ${booksCount === 1 ? 'livro' : 'livros'}`;

            const upBtn = document.createElement('button');
            upBtn.type = 'button';
            upBtn.className = 'btn btn-secondary btn-icon';
            upBtn.disabled = index === 0 || state.isReorderingLibrary;
            upBtn.setAttribute('aria-label', `Subir área ${area.nome}`);
            upBtn.title = 'Subir área';
            const upIcon = document.createElement('i');
            upIcon.className = 'ph ph-arrow-up';
            upIcon.setAttribute('aria-hidden', 'true');
            upBtn.appendChild(upIcon);
            upBtn.addEventListener('click', () => handleMoveArea(area, -1));

            const downBtn = document.createElement('button');
            downBtn.type = 'button';
            downBtn.className = 'btn btn-secondary btn-icon';
            downBtn.disabled = index === state.libraryAreas.length - 1 || state.isReorderingLibrary;
            downBtn.setAttribute('aria-label', `Descer área ${area.nome}`);
            downBtn.title = 'Descer área';
            const downIcon = document.createElement('i');
            downIcon.className = 'ph ph-arrow-down';
            downIcon.setAttribute('aria-hidden', 'true');
            downBtn.appendChild(downIcon);
            downBtn.addEventListener('click', () => handleMoveArea(area, 1));

            const editBtn = document.createElement('button');
            editBtn.type = 'button';
            editBtn.className = 'btn btn-secondary btn-icon';
            editBtn.setAttribute('aria-label', `Editar área ${area.nome}`);
            editBtn.title = 'Editar área';
            const editIcon = document.createElement('i');
            editIcon.className = 'ph ph-pencil-simple';
            editIcon.setAttribute('aria-hidden', 'true');
            editBtn.appendChild(editIcon);
            editBtn.addEventListener('click', () => {
                setAreaFormMode(area);
                const nomeInput = document.getElementById('areaNome');
                if (nomeInput) nomeInput.focus();
            });

            const delBtn = document.createElement('button');
            delBtn.type = 'button';
            delBtn.className = 'btn btn-danger btn-icon';
            delBtn.setAttribute('aria-label', `Excluir área ${area.nome}`);
            delBtn.title = 'Excluir área';
            const delIcon = document.createElement('i');
            delIcon.className = 'ph ph-trash';
            delIcon.setAttribute('aria-hidden', 'true');
            delBtn.appendChild(delIcon);
            delBtn.addEventListener('click', () => handleDeleteArea(area, booksCount, delBtn));

            actions.appendChild(countPill);
            actions.appendChild(upBtn);
            actions.appendChild(downBtn);
            actions.appendChild(editBtn);
            actions.appendChild(delBtn);

            row.appendChild(info);
            row.appendChild(actions);
            list.appendChild(row);
        });
    }

    function openAreasModal(areaToEdit = null) {
        const modal = document.getElementById('libraryAreasModal');
        if (!modal) return;

        setAreaFormMode(areaToEdit);
        renderAdminAreasList();

        modal.classList.remove('is-hidden');
        modal.setAttribute('aria-hidden', 'false');
        syncBodyModalLock();

        const nomeInput = document.getElementById('areaNome');
        if (nomeInput) nomeInput.focus();
    }

    function closeAreasModal() {
        const modal = document.getElementById('libraryAreasModal');
        if (!modal || modal.classList.contains('is-hidden')) return;

        setAreaFormMode(null);
        modal.classList.add('is-hidden');
        modal.setAttribute('aria-hidden', 'true');
        syncBodyModalLock();
    }

    async function handleSaveArea(event) {
        event.preventDefault();
        const supabase = getSupabase();
        const errorBox = document.getElementById('areaFormError');
        const saveBtn = document.getElementById('saveAreaBtn');

        const nome = (document.getElementById('areaNome')?.value || '').trim();
        const subtitulo = (document.getElementById('areaSubtitulo')?.value || '').trim();
        const hexRaw = (document.getElementById('areaCorHex')?.value || document.getElementById('areaCor')?.value || '').trim();

        if (errorBox) {
            errorBox.textContent = '';
            errorBox.classList.add('is-hidden');
        }

        if (!nome) {
            if (errorBox) {
                errorBox.textContent = 'Informe o nome da área.';
                errorBox.classList.remove('is-hidden');
            }
            return;
        }

        if (!LIBRARY_HEX_RE.test(hexRaw)) {
            if (errorBox) {
                errorBox.textContent = 'Informe uma cor hexadecimal válida (ex.: #00B4D8).';
                errorBox.classList.remove('is-hidden');
            }
            return;
        }

        if (!supabase) return;

        const isEditing = Boolean(state.editingAreaId);
        const cor = hexRaw.toUpperCase();

        setButtonBusy(saveBtn, true, 'Salvando...');

        try {
            let response;
            if (isEditing) {
                response = await supabase
                    .from('biblioteca_areas')
                    .update({ nome, subtitulo, cor })
                    .eq('id', state.editingAreaId);
            } else {
                const maxOrder = state.libraryAreas.reduce(
                    (max, item) => Math.max(max, Number(item.ordem) || 0),
                    0
                );
                response = await supabase
                    .from('biblioteca_areas')
                    .insert({ ordem: maxOrder + 1, nome, subtitulo, cor });
            }

            if (response.error) {
                throw response.error;
            }

            setAreaFormMode(null);
            showToast(isEditing ? 'Área atualizada com sucesso.' : 'Área criada com sucesso.');
            await loadAdminLibrary();
        } catch (err) {
            console.error('Erro ao salvar área:', err);
            const message = err && err.message ? err.message : 'Não foi possível salvar a área.';
            if (errorBox) {
                errorBox.textContent = message;
                errorBox.classList.remove('is-hidden');
            }
            showToast(`Erro ao salvar área: ${message}`, 'error');
        } finally {
            setButtonBusy(saveBtn, false);
        }
    }

    async function handleMoveArea(area, direction) {
        const supabase = getSupabase();
        if (!supabase || !area || state.isReorderingLibrary) return;

        const currentIndex = state.libraryAreas.findIndex((item) => String(item.id) === String(area.id));
        const targetIndex = currentIndex + direction;
        if (currentIndex === -1 || targetIndex < 0 || targetIndex >= state.libraryAreas.length) return;

        const neighbor = state.libraryAreas[targetIndex];
        state.isReorderingLibrary = true;
        renderAdminAreasList();

        try {
            if (Number(area.ordem) !== Number(neighbor.ordem)) {
                const { error: err1 } = await supabase
                    .from('biblioteca_areas')
                    .update({ ordem: Number(neighbor.ordem) })
                    .eq('id', area.id);
                if (err1) throw err1;

                const { error: err2 } = await supabase
                    .from('biblioteca_areas')
                    .update({ ordem: Number(area.ordem) })
                    .eq('id', neighbor.id);
                if (err2) throw err2;
            } else {
                const reordered = [...state.libraryAreas];
                const [moved] = reordered.splice(currentIndex, 1);
                reordered.splice(targetIndex, 0, moved);

                for (let i = 0; i < reordered.length; i += 1) {
                    const { error } = await supabase
                        .from('biblioteca_areas')
                        .update({ ordem: i + 1 })
                        .eq('id', reordered[i].id);
                    if (error) throw error;
                }
            }

            showToast('Ordem das áreas atualizada.');
            await loadAdminLibrary();
        } catch (err) {
            console.error('Erro ao reordenar área:', err);
            showToast(`Erro ao reordenar área: ${err && err.message ? err.message : 'tente novamente.'}`, 'error');
        } finally {
            state.isReorderingLibrary = false;
            renderAdminAreasList();
        }
    }

    async function handleDeleteArea(area, booksCount, triggerBtn) {
        const supabase = getSupabase();
        if (!supabase || !area || !area.id) return;

        const confirmMessage = booksCount > 0
            ? `Atenção: a área "${area.nome}" possui ${booksCount} ${booksCount === 1 ? 'livro vinculado' : 'livros vinculados'}. Dependendo da configuração do banco, os livros dessa área podem ser removidos em cascata ou bloquear a exclusão. Deseja realmente excluir esta área?`
            : `Deseja excluir a área "${area.nome}"? Esta ação não pode ser desfeita.`;

        if (!window.confirm(confirmMessage)) return;

        if (triggerBtn) triggerBtn.disabled = true;

        const { error } = await supabase
            .from('biblioteca_areas')
            .delete()
            .eq('id', area.id);

        if (triggerBtn) triggerBtn.disabled = false;

        if (error) {
            console.error('Erro ao excluir área:', error);
            const friendly = error.code === '23503'
                ? 'Não foi possível excluir a área pois ainda existem livros vinculados a ela. Mova ou exclua os livros primeiro.'
                : `Erro ao excluir área: ${error.message}`;
            showToast(friendly, 'error');
            return;
        }

        if (String(state.editingAreaId || '') === String(area.id)) {
            setAreaFormMode(null);
        }

        showToast('Área excluída com sucesso.');
        await loadAdminLibrary();
    }

    function initLibraryEvents() {
        const refreshBtn = document.getElementById('refreshLibraryBtn');
        const newBookBtn = document.getElementById('newBookBtn');
        const manageAreasBtn = document.getElementById('manageAreasBtn');
        const searchInput = document.getElementById('adminLibrarySearch');
        const clearSearchBtn = document.getElementById('adminLibrarySearchClearBtn');
        const areaFilterSelect = document.getElementById('adminLibraryAreaFilter');
        const resetBtn = document.getElementById('adminLibraryResetBtn');

        const bookModal = document.getElementById('bookFormModal');
        const closeBookBtn = document.getElementById('closeBookModalBtn');
        const cancelBookBtn = document.getElementById('cancelBookModalBtn');
        const bookForm = document.getElementById('bookForm');
        const bookAreaSelect = document.getElementById('bookAreaId');

        const areasModal = document.getElementById('libraryAreasModal');
        const closeAreasBtn = document.getElementById('closeAreasModalBtn');
        const areaForm = document.getElementById('areaForm');
        const cancelAreaEditBtn = document.getElementById('cancelAreaEditBtn');
        const areaCorInput = document.getElementById('areaCor');
        const areaCorHexInput = document.getElementById('areaCorHex');

        if (refreshBtn) {
            refreshBtn.addEventListener('click', () => loadAdminLibrary());
        }

        if (newBookBtn) {
            newBookBtn.addEventListener('click', () => openBookFormModal(null));
        }

        if (manageAreasBtn) {
            manageAreasBtn.addEventListener('click', () => openAreasModal(null));
        }

        if (searchInput) {
            searchInput.addEventListener('input', (event) => {
                state.librarySearch = event.target.value || '';
                updateAdminLibrarySearchClear();
                renderAdminLibrary();
            });
        }

        if (clearSearchBtn) {
            clearSearchBtn.addEventListener('click', () => {
                state.librarySearch = '';
                if (searchInput) {
                    searchInput.value = '';
                    searchInput.focus();
                }
                updateAdminLibrarySearchClear();
                renderAdminLibrary();
            });
        }

        if (areaFilterSelect) {
            areaFilterSelect.addEventListener('change', (event) => {
                state.libraryAreaFilter = event.target.value || 'all';
                renderAdminLibrary();
            });
        }

        if (resetBtn) {
            resetBtn.addEventListener('click', () => {
                state.librarySearch = '';
                state.libraryAreaFilter = 'all';
                if (searchInput) searchInput.value = '';
                if (areaFilterSelect) areaFilterSelect.value = 'all';
                updateAdminLibrarySearchClear();
                renderAdminLibrary();
            });
        }

        if (bookAreaSelect) {
            bookAreaSelect.addEventListener('change', (event) => {
                populateBookSubareaSuggestions(event.target.value);
            });
        }

        if (closeBookBtn) closeBookBtn.addEventListener('click', closeBookFormModal);
        if (cancelBookBtn) cancelBookBtn.addEventListener('click', closeBookFormModal);
        if (bookModal) {
            bookModal.addEventListener('click', (event) => {
                if (event.target === bookModal) closeBookFormModal();
            });
        }
        if (bookForm) bookForm.addEventListener('submit', handleSaveBook);

        if (closeAreasBtn) closeAreasBtn.addEventListener('click', closeAreasModal);
        if (areasModal) {
            areasModal.addEventListener('click', (event) => {
                if (event.target === areasModal) closeAreasModal();
            });
        }
        if (areaForm) areaForm.addEventListener('submit', handleSaveArea);
        if (cancelAreaEditBtn) {
            cancelAreaEditBtn.addEventListener('click', () => setAreaFormMode(null));
        }

        if (areaCorInput && areaCorHexInput) {
            areaCorInput.addEventListener('input', () => {
                areaCorHexInput.value = areaCorInput.value.toUpperCase();
            });

            areaCorHexInput.addEventListener('input', () => {
                const candidate = areaCorHexInput.value.trim();
                if (LIBRARY_HEX_RE.test(candidate)) {
                    areaCorInput.value = candidate;
                }
            });
        }

        document.addEventListener('keydown', (event) => {
            if (event.key !== 'Escape') return;
            if (bookModal && !bookModal.classList.contains('is-hidden')) {
                closeBookFormModal();
            } else if (areasModal && !areasModal.classList.contains('is-hidden')) {
                closeAreasModal();
            }
        });
    }

    /* =========================================
       INICIALIZAÇÃO
       ========================================= */
    document.addEventListener('DOMContentLoaded', () => {
        initAdminTabs();
        initProjectFormEvents();
        initDeliveryEvents();
        initLibraryEvents();
        initConfigForms();
        initAuth();
    });
})();
