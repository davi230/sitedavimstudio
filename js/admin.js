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

    const state = {
        projects: [],
        configs: [],
        editingProjectId: null,
        formImages: [],
        removedSavedImages: [],
        uploadedSessionImages: [],
        isUploading: false,
        toastTimer: null
    };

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

                if (loginSubmitBtn) loginSubmitBtn.disabled = true;

                const { error } = await supabase.auth.signInWithPassword({ email, password });

                if (loginSubmitBtn) loginSubmitBtn.disabled = false;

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
                logoutBtn.disabled = true;
                const { error } = await supabase.auth.signOut();
                logoutBtn.disabled = false;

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

        if (saveBtn) saveBtn.disabled = true;

        const response = state.editingProjectId
            ? await supabase.from('projetos').update(payload).eq('id', state.editingProjectId)
            : await supabase.from('projetos').insert(payload);

        if (saveBtn) saveBtn.disabled = false;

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

                if (saveBtn) saveBtn.disabled = true;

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

                if (saveBtn) saveBtn.disabled = false;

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

                if (addConfigBtn) addConfigBtn.disabled = true;

                const { error } = await supabase
                    .from('configuracoes')
                    .upsert({ chave, valor }, { onConflict: 'chave' });

                if (addConfigBtn) addConfigBtn.disabled = false;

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
       INICIALIZAÇÃO
       ========================================= */
    document.addEventListener('DOMContentLoaded', () => {
        initAdminTabs();
        initProjectFormEvents();
        initConfigForms();
        initAuth();
    });
})();
