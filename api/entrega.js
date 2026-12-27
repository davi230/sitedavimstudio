'use strict';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function setHeaders(res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
}

function extractIdParam(req) {
    if (req.query && typeof req.query.id === 'string') {
        return req.query.id.trim();
    }
    try {
        const parsedUrl = new URL(req.url || '', 'https://www.davimstudio.com.br');
        return String(parsedUrl.searchParams.get('id') || '').trim();
    } catch (_err) {
        return '';
    }
}

module.exports = async function handler(req, res) {
    setHeaders(res);

    if (req.method === 'OPTIONS') {
        return res.status(204).end();
    }

    if (req.method !== 'GET') {
        res.setHeader('Allow', 'GET, OPTIONS');
        return res.status(405).json({ error: 'Método não permitido. Utilize GET.' });
    }

    const supabaseUrl = String(process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
    const serviceRoleKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

    if (!supabaseUrl || !serviceRoleKey) {
        return res.status(500).json({ error: 'Configuração de servidor incompleta.' });
    }

    const id = extractIdParam(req);
    if (!id || !UUID_PATTERN.test(id)) {
        return res.status(400).json({ error: 'Identificador de entrega inválido.' });
    }

    try {
        const queryUrl = `${supabaseUrl}/rest/v1/entregas?id=eq.${encodeURIComponent(id)}&select=id,cliente_nome,projeto_titulo,descricao,valor,status,asaas_checkout_url,drive_url,pago_em&limit=1`;

        const response = await fetch(queryUrl, {
            method: 'GET',
            headers: {
                Accept: 'application/json',
                apikey: serviceRoleKey,
                Authorization: `Bearer ${serviceRoleKey}`
            }
        });

        if (!response.ok) {
            const errBody = await response.text().catch(() => '');
            console.error('Erro ao consultar entrega no Supabase:', response.status, errBody);
            return res.status(500).json({ error: 'Não foi possível consultar os dados da entrega.' });
        }

        const rows = await response.json();
        const record = Array.isArray(rows) ? rows[0] : null;

        if (!record) {
            return res.status(404).json({ error: 'Entrega não encontrada.' });
        }

        const publicPayload = {
            id: record.id,
            cliente_nome: record.cliente_nome,
            projeto_titulo: record.projeto_titulo,
            descricao: record.descricao,
            valor: record.valor,
            status: record.status,
            asaas_checkout_url: record.asaas_checkout_url
        };

        // Regra de segurança crítica: nunca expor drive_url enquanto status !== "pago"
        if (record.status === 'pago') {
            return res.status(200).json({
                ...publicPayload,
                drive_url: record.drive_url,
                pago_em: record.pago_em
            });
        }

        return res.status(200).json(publicPayload);
    } catch (err) {
        console.error('Erro interno em /api/entrega:', err);
        return res.status(500).json({ error: 'Erro interno ao consultar a entrega.' });
    }
};
