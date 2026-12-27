'use strict';

const DELIVERY_BASE_URL = 'https://www.davimstudio.com.br/entrega.html';

function setCorsHeaders(res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

async function parseJsonBody(req) {
    if (req.body && typeof req.body === 'object') {
        return req.body;
    }
    if (typeof req.body === 'string' && req.body.trim()) {
        return JSON.parse(req.body);
    }

    const chunks = [];
    for await (const chunk of req) {
        chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
    }
    const raw = Buffer.concat(chunks).toString('utf8').trim();
    return raw ? JSON.parse(raw) : {};
}

function getAsaasBaseUrl() {
    const env = String(process.env.ASAAS_ENV || 'sandbox').trim().toLowerCase();
    return env === 'production'
        ? 'https://api.asaas.com/v3'
        : 'https://sandbox.asaas.com/api/v3';
}

function isValidHttpUrl(value) {
    try {
        const parsed = new URL(value);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch (_err) {
        return false;
    }
}

function parseNumericValue(raw) {
    if (typeof raw === 'number') {
        return raw;
    }
    if (typeof raw === 'string') {
        const cleaned = raw.trim().replace(/\s+/g, '');
        if (cleaned.includes(',') && cleaned.includes('.')) {
            return Number(cleaned.replace(/\./g, '').replace(',', '.'));
        }
        return Number(cleaned.replace(',', '.'));
    }
    return Number(raw);
}

module.exports = async function handler(req, res) {
    setCorsHeaders(res);

    if (req.method === 'OPTIONS') {
        return res.status(204).end();
    }

    if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST, OPTIONS');
        return res.status(405).json({ error: 'Método não permitido. Utilize POST.' });
    }

    const supabaseUrl = String(process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
    const serviceRoleKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
    const asaasApiKey = String(process.env.ASAAS_API_KEY || '').trim();

    if (!supabaseUrl || !serviceRoleKey || !asaasApiKey) {
        return res.status(500).json({
            error: 'Configuração de servidor incompleta. Verifique as variáveis de ambiente.'
        });
    }

    // 1. Validar JWT do usuário autenticado no Supabase
    const authHeader = String(req.headers.authorization || req.headers.Authorization || '').trim();
    const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!bearerMatch || !bearerMatch[1].trim()) {
        return res.status(401).json({ error: 'Token de autenticação ausente.' });
    }

    const userJwt = bearerMatch[1].trim();

    try {
        const userResponse = await fetch(`${supabaseUrl}/auth/v1/user`, {
            method: 'GET',
            headers: {
                Authorization: `Bearer ${userJwt}`,
                apikey: serviceRoleKey
            }
        });

        if (!userResponse.ok) {
            return res.status(401).json({ error: 'Sessão inválida ou expirada.' });
        }

        const userData = await userResponse.json();
        if (!userData || !userData.id) {
            return res.status(401).json({ error: 'Usuário autenticado não identificado.' });
        }
    } catch (err) {
        console.error('Erro ao validar token no Supabase:', err);
        return res.status(502).json({ error: 'Falha ao validar autenticação no Supabase.' });
    }

    // 2. Ler e validar payload da entrega
    let body;
    try {
        body = await parseJsonBody(req);
    } catch (_err) {
        return res.status(400).json({ error: 'Corpo JSON inválido.' });
    }

    const clienteNome = String(body.cliente_nome || '').trim();
    const projetoTitulo = String(body.projeto_titulo || '').trim();
    const descricao = String(body.descricao || '').trim();
    const valor = parseNumericValue(body.valor);
    const driveUrl = String(body.drive_url || '').trim();

    if (!clienteNome) {
        return res.status(400).json({ error: 'Informe o nome do cliente.' });
    }
    if (!projetoTitulo) {
        return res.status(400).json({ error: 'Informe o título do projeto.' });
    }
    if (!Number.isFinite(valor) || valor <= 0) {
        return res.status(400).json({ error: 'Informe um valor numérico válido maior que zero.' });
    }
    if (!driveUrl || !isValidHttpUrl(driveUrl)) {
        return res.status(400).json({ error: 'Informe um link válido (http/https) do Google Drive.' });
    }

    // 3. Criar Link de Pagamento no Asaas API v3
    const asaasBaseUrl = getAsaasBaseUrl();
    let asaasLinkData;

    try {
        const asaasResponse = await fetch(`${asaasBaseUrl}/paymentLinks`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json',
                access_token: asaasApiKey
            },
            body: JSON.stringify({
                chargeType: 'DETACHED',
                billingType: 'UNDEFINED',
                name: projetoTitulo,
                description: descricao || projetoTitulo,
                value: Number(valor),
                dueDateLimitDays: 7,
                notificationEnabled: false
            })
        });

        asaasLinkData = await asaasResponse.json().catch(() => null);

        if (!asaasResponse.ok || !asaasLinkData || !asaasLinkData.id || !asaasLinkData.url) {
            const asaasErrMsg = asaasLinkData && Array.isArray(asaasLinkData.errors) && asaasLinkData.errors[0]
                ? asaasLinkData.errors[0].description
                : 'Não foi possível criar o link de pagamento no Asaas.';
            console.error('Erro Asaas paymentLinks:', asaasResponse.status, asaasLinkData);
            const statusCode = asaasResponse.status >= 400 && asaasResponse.status < 500 ? 400 : 502;
            return res.status(statusCode).json({ error: asaasErrMsg });
        }
    } catch (err) {
        console.error('Erro de comunicação com o Asaas:', err);
        return res.status(502).json({ error: 'Falha de comunicação com a API do Asaas.' });
    }

    // 4. Salvar registro na tabela entregas do Supabase
    try {
        const insertPayload = {
            cliente_nome: clienteNome,
            projeto_titulo: projetoTitulo,
            descricao,
            valor: Number(valor),
            drive_url: driveUrl,
            asaas_payment_id: String(asaasLinkData.id),
            asaas_checkout_url: String(asaasLinkData.url),
            status: 'pendente'
        };

        const insertResponse = await fetch(`${supabaseUrl}/rest/v1/entregas`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json',
                apikey: serviceRoleKey,
                Authorization: `Bearer ${serviceRoleKey}`,
                Prefer: 'return=representation'
            },
            body: JSON.stringify(insertPayload)
        });

        const insertData = await insertResponse.json().catch(() => null);
        const created = Array.isArray(insertData) ? insertData[0] : insertData;

        if (!insertResponse.ok || !created || !created.id) {
            console.error('Erro ao inserir entrega no Supabase:', insertResponse.status, insertData);
            return res.status(500).json({
                error: (insertData && insertData.message) || 'Erro ao salvar a entrega no banco de dados.'
            });
        }

        return res.status(201).json({
            ...created,
            entrega_url: `${DELIVERY_BASE_URL}?id=${created.id}`
        });
    } catch (err) {
        console.error('Erro ao persistir entrega no Supabase:', err);
        return res.status(500).json({ error: 'Erro interno ao registrar a entrega.' });
    }
};
