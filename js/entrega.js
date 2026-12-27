(() => {
    'use strict';

    const POLL_INTERVAL_MS = 5000;
    const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

    function showSection(sectionId) {
        const ids = ['deliveryLoading', 'deliveryPending', 'deliveryPaid', 'deliveryError'];
        ids.forEach((id) => {
            const el = document.getElementById(id);
            if (el) {
                el.classList.toggle('is-hidden', id !== sectionId);
            }
        });
    }

    function showErrorState(title, description) {
        stopPolling();
        const titleEl = document.getElementById('deliveryErrorTitle');
        const descEl = document.getElementById('deliveryErrorDesc');

        if (titleEl) titleEl.textContent = title;
        if (descEl) descEl.textContent = description;

        showSection('deliveryError');
    }

    function renderPendingState(delivery) {
        const clientEl = document.getElementById('pendingClientBadge');
        const titleEl = document.getElementById('pendingProjectTitle');
        const descWrap = document.getElementById('pendingDescWrap');
        const descEl = document.getElementById('pendingProjectDesc');
        const valueEl = document.getElementById('pendingProjectValue');
        const payBtn = document.getElementById('payNowBtn');

        if (clientEl) {
            clientEl.textContent = delivery.cliente_nome ? `Cliente: ${delivery.cliente_nome}` : '';
        }
        if (titleEl) {
            titleEl.textContent = delivery.projeto_titulo || 'Projeto Técnico';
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
            titleEl.textContent = delivery.projeto_titulo || 'Projeto Técnico';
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
                    const message = (payload && payload.error)
                        ? payload.error
                        : 'Não encontramos uma entrega correspondente a este link. Verifique o endereço ou entre em contato com o estúdio.';
                    showErrorState('Entrega não encontrada', message);
                }
                return;
            }

            if (payload.status === 'pago') {
                renderPaidState(payload);
                return;
            }

            if (payload.status === 'cancelado') {
                showErrorState(
                    'Entrega cancelada',
                    'Esta solicitação de entrega foi cancelada. Caso precise de um novo link ou atualização do projeto, fale conosco pelo WhatsApp.'
                );
                return;
            }

            renderPendingState(payload);
            startPolling();
        } catch (_err) {
            if (!isBackgroundPoll) {
                showErrorState(
                    'Não foi possível carregar a entrega',
                    'Houve uma falha de conexão ao consultar o status do projeto. Tente novamente em instantes ou fale com o Davim Studio.'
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

    function initDeliveryPage() {
        initYear();

        const params = new URLSearchParams(window.location.search);
        const id = String(params.get('id') || '').trim();

        if (!id || !UUID_PATTERN.test(id)) {
            showErrorState(
                'Link de entrega inválido',
                'O endereço acessado não possui um identificador de entrega válido. Verifique o link recebido pelo WhatsApp ou fale com o estúdio.'
            );
            return;
        }

        state.deliveryId = id;
        fetchDeliveryStatus(false);
    }

    window.addEventListener('beforeunload', stopPolling);
    document.addEventListener('DOMContentLoaded', initDeliveryPage);
})();
