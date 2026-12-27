'use strict';

const crypto = require('crypto');

const PAID_EVENTS = new Set(['PAYMENT_RECEIVED', 'PAYMENT_CONFIRMED']);

function safeCompareTokens(provided, expected) {
    const a = Buffer.from(String(provided || ''), 'utf8');
    const b = Buffer.from(String(expected || ''), 'utf8');
    if (a.length === 0 || a.length !== b.length) {
        return false;
    }
    return crypto.timingSafeEqual(a, b);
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

async function findDeliveryByAsaasId(supabaseUrl, serviceRoleKey, asaasId) {
    const url = `${supabaseUrl}/rest/v1/entregas?asaas_payment_id=eq.${encodeURIComponent(asaasId)}&select=id,status&limit=1`;
    const response = await fetch(url, {
        method: 'GET',
        headers: {
            Accept: 'application/json',
            apikey: serviceRoleKey,
            Authorization: `Bearer ${serviceRoleKey}`
        }
    });

    if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new Error(`Supabase lookup failed (${response.status}): ${text}`);
    }

    const rows = await response.json();
    return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
}

module.exports = async function handler(req, res) {
    if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST');
        return res.status(405).json({ error: 'Método não permitido. Utilize POST.' });
    }

    const expectedToken = String(process.env.ASAAS_WEBHOOK_TOKEN || '').trim();
    const supabaseUrl = String(process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
    const serviceRoleKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

    if (!expectedToken || !supabaseUrl || !serviceRoleKey) {
        return res.status(500).json({ error: 'Configuração de webhook incompleta no servidor.' });
    }

    const receivedToken = String(
        req.headers['asaas-access-token'] || req.headers['Asaas-Access-Token'] || ''
    ).trim();

    if (!safeCompareTokens(receivedToken, expectedToken)) {
        return res.status(401).json({ error: 'Token de webhook inválido.' });
    }

    let body;
    try {
        body = await parseJsonBody(req);
    } catch (_err) {
        return res.status(400).json({ error: 'Payload JSON inválido.' });
    }

    const eventName = String(body.event || '').trim().toUpperCase();
    if (!PAID_EVENTS.has(eventName)) {
        return res.status(200).json({ received: true, ignored: true, event: eventName || null });
    }

    const payment = body.payment && typeof body.payment === 'object' ? body.payment : null;
    const candidateIds = [];

    if (payment && typeof payment.paymentLink === 'string' && payment.paymentLink.trim()) {
        candidateIds.push(payment.paymentLink.trim());
    }
    if (payment && typeof payment.id === 'string' && payment.id.trim()) {
        const paymentId = payment.id.trim();
        if (!candidateIds.includes(paymentId)) {
            candidateIds.push(paymentId);
        }
    }

    if (candidateIds.length === 0) {
        return res.status(200).json({ received: true, matched: false });
    }

    try {
        let matchedDelivery = null;

        for (const candidateId of candidateIds) {
            matchedDelivery = await findDeliveryByAsaasId(supabaseUrl, serviceRoleKey, candidateId);
            if (matchedDelivery) break;
        }

        if (!matchedDelivery) {
            return res.status(200).json({ received: true, matched: false });
        }

        const currentStatus = String(matchedDelivery.status || '').trim().toLowerCase();

        if (currentStatus === 'pago') {
            return res.status(200).json({
                received: true,
                already_paid: true,
                id: matchedDelivery.id
            });
        }

        if (currentStatus === 'expirado' || currentStatus === 'cancelado') {
            return res.status(200).json({
                received: true,
                ignored: true,
                reason: `status_${currentStatus}`,
                id: matchedDelivery.id
            });
        }

        const paidAt = new Date().toISOString();
        const patchUrl = `${supabaseUrl}/rest/v1/entregas?id=eq.${encodeURIComponent(matchedDelivery.id)}`;

        const patchResponse = await fetch(patchUrl, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json',
                apikey: serviceRoleKey,
                Authorization: `Bearer ${serviceRoleKey}`,
                Prefer: 'return=minimal'
            },
            body: JSON.stringify({
                status: 'pago',
                pago_em: paidAt
            })
        });

        if (!patchResponse.ok) {
            const errText = await patchResponse.text().catch(() => '');
            console.error('Erro ao atualizar entrega como paga:', patchResponse.status, errText);
            return res.status(500).json({ error: 'Erro ao atualizar status da entrega.' });
        }

        return res.status(200).json({
            received: true,
            updated: true,
            id: matchedDelivery.id,
            pago_em: paidAt
        });
    } catch (err) {
        console.error('Erro no webhook Asaas:', err);
        return res.status(500).json({ error: 'Erro interno ao processar webhook.' });
    }
};
