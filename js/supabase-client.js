(() => {
    'use strict';

    const SUPABASE_URL = 'https://vgeplrqftkxtlupmvvrq.supabase.co';
    const SUPABASE_ANON_KEY = 'sb_publishable_Q7GCxPhQOOBR0NZeBiP1HA_rSd759Ik';
    const PORTFOLIO_BUCKET = 'portfolio';

    if (!window.supabase || typeof window.supabase.createClient !== 'function') {
        console.error('SDK @supabase/supabase-js não carregado.');
        window.DavimSupabase = {
            client: null,
            url: SUPABASE_URL,
            bucket: PORTFOLIO_BUCKET
        };
        return;
    }

    const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

    window.DavimSupabase = Object.freeze({
        client,
        url: SUPABASE_URL,
        bucket: PORTFOLIO_BUCKET
    });
})();
