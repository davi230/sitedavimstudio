(() => {
    'use strict';

    const POLL_INTERVAL_MS = 5000;
    const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const WHATSAPP_NUMBER = '553597198854';

    const currencyFormatter = new Intl.NumberFormat('pt-BR', {
        style: 'currency',
        currency: 'BRL'
    });

    const dateFormatter = new Intl.DateTimeFormat('pt-BR', {
        dateStyle: 'short',
        timeStyle: 'short'
    });

    const state = {
        deliveryId: '',
        pollTimer: null,
        isFetching: false
    };

    function formatCurrency(value) {
        const num = Number(value);
        return Number.isFinite(num) ? currencyFormatter.format(num) : 'R$ 0,00';
    }

    function formatDateTime(isoString) {
        if (!isoString) return '';
        const date = new Date(isoString);
        if (Number.isNaN(date.getTime())) return '';
        return dateFormatter.format(date);
    }

    function buildWhatsAppUrl(message) {
        return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
    }

    function initYear() {
        const yearEl = document.getElementById('currentYear');
        if (yearEl) {
            yearEl.textContent = String(new Date().getFullYear());
        }
    }

    function stopPolling() {
        if (state.pollTimer) {
            clearInterval(state.pollTimer);
            state.pollTimer = null;
        }
    }

    function clearDownloadLink() {
        const downloadBtn = document.getElementById('downloadProjectBtn');
        if (downloadBtn) {
            downloadBtn.removeAttribute('href');
            downloadBtn.classList.add('is-hidden');
        }
    }

    function showSection(sectionId) {
        const ids = [
            'deliveryLoading',
            'deliveryPending',
            'deliveryPaid',
            'deliveryExpired',
            'deliveryError'
        ];
        ids.forEach((id) => {
            const el = document.getElementById(id);
            if (el) {
                el.classList.toggle('is-hidden', id !== sectionId);
            }
        });
    }

    function showErrorState(title, description, canRetry = false) {
        stopPolling();
        clearDownloadLink();

        const titleEl = document.getElementById('deliveryErrorTitle');
        const descEl = document.getElementById('deliveryErrorDesc');
        const retryBtn = document.getElementById('deliveryRetryBtn');

        if (titleEl) titleEl.textContent = title;
        if (descEl) descEl.textContent = description;
        if (retryBtn) {
            retryBtn.classList.toggle('is-hidden', !canRetry);
        }

        showSection('deliveryError');
    }

    function updatePageTitle(projectTitle) {
        const cleanTitle = String(projectTitle || '').trim();
        document.title = cleanTitle
            ? `${cleanTitle} | Entrega Digital — Davim Studio`
            : 'Entrega Digital de Projeto | Davim Studio';
    }

    function renderPendingState(delivery) {
        clearDownloadLink();

        const clientEl = document.getElementById('pendingClientBadge');
        const titleEl = document.getElementById('pendingProjectTitle');
        const descWrap = document.getElementById('pendingDescWrap');
        const descEl = document.getElementById('pendingProjectDesc');
        const valueEl = document.getElementById('pendingProjectValue');
        const payBtn = document.getElementById('payNowBtn');

        const projectTitle = delivery.projeto_titulo || 'Projeto Técnico';
        updatePageTitle(projectTitle);

        if (clientEl) {
            clientEl.textContent = delivery.cliente_nome ? `Cliente: ${delivery.cliente_nome}` : '';
        }
        if (titleEl) {
            titleEl.textContent = projectTitle;
        }

        const descricao = String(delivery.descricao || '').trim();
        if (descWrap && descEl) {
            descWrap.classList.toggle('is-hidden', !descricao);
            descEl.textContent = descricao;
        }

        if (valueEl) {
            valueEl.textContent = formatCurrency(delivery.valor);
        }

        if (payBtn) {
            if (delivery.asaas_checkout_url) {
                payBtn.href = delivery.asaas_checkout_url;
                payBtn.classList.remove('is-hidden');
            } else {
                payBtn.removeAttribute('href');
                payBtn.classList.add('is-hidden');
            }
        }

        showSection('deliveryPending');
    }

    function renderPaidState(delivery) {
        stopPolling();

        const timestampEl = document.getElementById('paidTimestamp');
        const clientEl = document.getElementById('paidClientBadge');
        const valueEl = document.getElementById('paidProjectValue');
        const titleEl = document.getElementById('paidProjectTitle');
        const descWrap = document.getElementById('paidDescWrap');
        const descEl = document.getElementById('paidProjectDesc');
        const downloadBtn = document.getElementById('downloadProjectBtn');

        const projectTitle = delivery.projeto_titulo || 'Projeto Técnico';
        updatePageTitle(projectTitle);

        if (timestampEl) {
            const formatted = formatDateTime(delivery.pago_em);
            timestampEl.textContent = formatted
                ? `Confirmado em ${formatted}`
                : 'Pagamento confirmado com sucesso';
        }
        if (clientEl) {
            clientEl.textContent = delivery.cliente_nome ? `Cliente: ${delivery.cliente_nome}` : '';
        }
        if (valueEl) {
            valueEl.textContent = formatCurrency(delivery.valor);
        }
        if (titleEl) {
            titleEl.textContent = projectTitle;
        }

        const descricao = String(delivery.descricao || '').trim();
        if (descWrap && descEl) {
            descWrap.classList.toggle('is-hidden', !descricao);
            descEl.textContent = descricao;
        }

        if (downloadBtn) {
            if (delivery.drive_url) {
                downloadBtn.href = delivery.drive_url;
                downloadBtn.classList.remove('is-hidden');
            } else {
                downloadBtn.removeAttribute('href');
                downloadBtn.classList.add('is-hidden');
            }
        }

        showSection('deliveryPaid');
    }

    function renderExpiredState(delivery) {
        stopPolling();
        clearDownloadLink();

        const clientEl = document.getElementById('expiredClientBadge');
        const titleEl = document.getElementById('expiredProjectTitle');
        const whatsappBtn = document.getElementById('expiredWhatsappBtn');

        const projectTitle = String(delivery.projeto_titulo || '').trim();
        updatePageTitle(projectTitle || 'Entrega expirada');

        if (clientEl) {
            clientEl.textContent = delivery.cliente_nome ? `Cliente: ${delivery.cliente_nome}` : '';
        }

        if (titleEl) {
            titleEl.textContent = projectTitle || 'Entrega expirada';
        }

        if (whatsappBtn) {
            const msg = projectTitle
                ? `Olá, Davim Studio! O prazo de download do projeto "${projectTitle}" encerrou e gostaria de solicitar uma segunda via.`
                : 'Olá, Davim Studio! O prazo de download da minha entrega encerrou e gostaria de solicitar uma segunda via.';
            whatsappBtn.href = buildWhatsAppUrl(msg);
        }

        showSection('deliveryExpired');
    }

    async function fetchDeliveryStatus(isBackgroundPoll) {
        if (!state.deliveryId || state.isFetching) return;
        state.isFetching = true;

        try {
            const response = await fetch(
                `/api/entrega?id=${encodeURIComponent(state.deliveryId)}`,
                {
                    method: 'GET',
                    headers: { Accept: 'application/json' },
                    cache: 'no-store'
                }
            );

            const contentType = response.headers.get('content-type') || '';
            const payload = contentType.includes('application/json')
                ? await response.json().catch(() => null)
                : null;

            if (!response.ok || !payload) {
                if (!isBackgroundPoll) {
                    const isTransient = response.status >= 500;
                    const message = (payload && payload.error)
                        ? payload.error
                        : 'Não encontramos uma entrega correspondente a este link. Verifique o endereço ou entre em contato com o estúdio.';
                    showErrorState(
                        isTransient ? 'Serviço temporariamente indisponível' : 'Entrega não encontrada',
                        message,
                        isTransient
                    );
                }
                return;
            }

            const status = String(payload.status || '').trim().toLowerCase();

            if (status === 'pago') {
                renderPaidState(payload);
                return;
            }

            if (status === 'expirado') {
                renderExpiredState(payload);
                return;
            }

            if (status === 'cancelado') {
                showErrorState(
                    'Entrega cancelada',
                    'Esta solicitação de entrega foi cancelada. Caso precise de um novo link ou atualização do projeto, fale conosco pelo WhatsApp.',
                    false
                );
                return;
            }

            renderPendingState(payload);
            startPolling();
        } catch (_err) {
            if (!isBackgroundPoll) {
                showErrorState(
                    'Não foi possível carregar a entrega',
                    'Houve uma falha de conexão ao consultar o status do projeto. Tente novamente em instantes ou fale com o Davim Studio.',
                    true
                );
            }
        } finally {
            state.isFetching = false;
        }
    }

    function startPolling() {
        if (state.pollTimer) return;
        state.pollTimer = window.setInterval(() => {
            fetchDeliveryStatus(true);
        }, POLL_INTERVAL_MS);
    }

    function bindDeliveryActions() {
        const checkNowBtn = document.getElementById('checkStatusNowBtn');
        const retryBtn = document.getElementById('deliveryRetryBtn');

        if (checkNowBtn) {
            checkNowBtn.addEventListener('click', async () => {
                if (state.isFetching) return;
                const labelEl = checkNowBtn.querySelector('span');
                if (labelEl && !checkNowBtn.dataset.originalLabel) {
                    checkNowBtn.dataset.originalLabel = labelEl.textContent;
                }
                checkNowBtn.disabled = true;
                if (labelEl) labelEl.textContent = 'Verificando...';

                await fetchDeliveryStatus(true);

                checkNowBtn.disabled = false;
                if (labelEl && checkNowBtn.dataset.originalLabel) {
                    labelEl.textContent = checkNowBtn.dataset.originalLabel;
                }
            });
        }

        if (retryBtn) {
            retryBtn.addEventListener('click', () => {
                if (!state.deliveryId || state.isFetching) return;
                showSection('deliveryLoading');
                fetchDeliveryStatus(false);
            });
        }
    }

    function initDeliveryPage() {
        initYear();
        bindDeliveryActions();

        const params = new URLSearchParams(window.location.search);
        const id = String(params.get('id') || '').trim();

        if (!id || !UUID_PATTERN.test(id)) {
            showErrorState(
                'Link de entrega inválido',
                'O endereço acessado não possui um identificador de entrega válido. Verifique o link recebido pelo WhatsApp ou fale com o estúdio.',
                false
            );
            return;
        }

        state.deliveryId = id;
        fetchDeliveryStatus(false);
    }

    window.addEventListener('beforeunload', stopPolling);
    document.addEventListener('DOMContentLoaded', initDeliveryPage);
})();
