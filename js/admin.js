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
        deliveries: [],
        deliveryFilter: 'ativas',
        configs: [],
        lastCreatedDelivery: null,
        editingProjectId: null,
        formImages: [],
        removedSavedImages: [],
        uploadedSessionImages: [],
        isUploading: false,
        toastTimer: null
    };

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

    function renderAdminProjects() {
        const list = document.getElementById('adminProjectsList');
        if (!list) return;

        if (state.projects.length === 0) {
            renderAdminProjectsState(
                'ph-folder-open',
                'Nenhum projeto cadastrado ainda. Clique em "Novo Projeto" para começar.',
                false
            );
            return;
        }

        list.textContent = '';

        state.projects.forEach((project) => {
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
    }

    async function loadAdminProjects() {
        const supabase = getSupabase();
        if (!supabase) return;

        renderAdminProjectsState('ph-spinner', 'Carregando projetos...', false);

        const { data, error } = await supabase
            .from('projetos')
            .select('*')
            .order('destaque', { ascending: false })
            .order('ordem', { ascending: true })
            .order('criado_em', { ascending: false });

        if (error) {
            console.error('Erro ao buscar projetos:', error);
            renderAdminProjectsState('ph-warning-circle', `Erro ao carregar projetos: ${error.message}`, true);
            return;
        }

        state.projects = Array.isArray(data) ? data : [];
        renderAdminProjects();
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

    function getDeliveryStatusKey(delivery) {
        return String((delivery && delivery.status) || 'pendente').trim().toLowerCase();
    }

    function updateDeliveryFilterUI() {
        const activeCount = state.deliveries.filter(
            (item) => getDeliveryStatusKey(item) !== 'expirado'
        ).length;
        const allCount = state.deliveries.length;

        const activeCountEl = document.getElementById('deliveriesActiveCount');
        const allCountEl = document.getElementById('deliveriesAllCount');
        if (activeCountEl) activeCountEl.textContent = String(activeCount);
        if (allCountEl) allCountEl.textContent = String(allCount);

        const filterButtons = document.querySelectorAll('[data-delivery-filter]');
        filterButtons.forEach((btn) => {
            const isSelected = btn.dataset.deliveryFilter === state.deliveryFilter;
            btn.classList.toggle('active', isSelected);
            btn.setAttribute('aria-pressed', String(isSelected));
        });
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
        if (!list) return;

        updateDeliveryFilterUI();

        if (state.deliveries.length === 0) {
            renderAdminDeliveriesState(
                'ph-package',
                'Nenhuma entrega cadastrada ainda. Use o formulário acima para gerar o primeiro link de entrega.',
                false
            );
            return;
        }

        const filteredDeliveries = state.deliveryFilter === 'todas'
            ? state.deliveries
            : state.deliveries.filter((delivery) => getDeliveryStatusKey(delivery) !== 'expirado');

        if (filteredDeliveries.length === 0) {
            renderAdminDeliveriesState(
                'ph-clock-countdown',
                'Nenhuma entrega ativa no momento. Alterne o filtro para "Todas" para visualizar entregas expiradas.',
                false
            );
            return;
        }

        list.textContent = '';

        filteredDeliveries.forEach((delivery) => {
            const statusKey = getDeliveryStatusKey(delivery);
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
            badgeText.textContent = statusMeta.label;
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
    }

    async function loadAdminDeliveries() {
        const supabase = getSupabase();
        const refreshBtn = document.getElementById('refreshDeliveriesBtn');
        if (!supabase) return;

        setButtonBusy(refreshBtn, true, 'Atualizando...');
        renderAdminDeliveriesState('ph-spinner', 'Carregando entregas...', false);

        const { data, error } = await supabase
            .from('entregas')
            .select('*')
            .order('criado_em', { ascending: false });

        setButtonBusy(refreshBtn, false);

        if (error) {
            console.error('Erro ao carregar entregas:', error);
            renderAdminDeliveriesState(
                'ph-warning-circle',
                `Erro ao carregar entregas: ${error.message}`,
                true
            );
            return;
        }

        state.deliveries = Array.isArray(data) ? data : [];
        renderAdminDeliveries();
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

        if (form) {
            form.addEventListener('submit', handleCreateDelivery);
        }

        if (refreshBtn) {
            refreshBtn.addEventListener('click', () => {
                loadAdminDeliveries();
            });
        }

        filterButtons.forEach((btn) => {
            btn.addEventListener('click', () => {
                const nextFilter = btn.dataset.deliveryFilter;
                if (!nextFilter || nextFilter === state.deliveryFilter) return;
                state.deliveryFilter = nextFilter;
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
       INICIALIZAÇÃO
       ========================================= */
    document.addEventListener('DOMContentLoaded', () => {
        initAdminTabs();
        initProjectFormEvents();
        initDeliveryEvents();
        initConfigForms();
        initAuth();
    });
})();
