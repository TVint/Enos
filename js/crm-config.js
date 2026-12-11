/* =========================================================================
   ENOS ENERGIA — LAYER CENTRALIZZATO INTEGRAZIONE CRM & API (js/crm-config.js)
   =========================================================================
   GUIDA RAPIDA PER IL PROGRAMMATORE BACKEND / CRM:
   Modifica esclusivamente l'oggetto `CONFIG` qui sotto per collegare l'intero
   sito web al tuo gestionale / CRM senza toccare la UI:

   1. Imposta `mockMode: false`
   2. Imposta `baseUrl` con il dominio delle tue API (es. "https://api.enosenergia.it")
   3. Verifica i path di `endpoints.quote` (JSON) e `endpoints.contact` (FormData)
   4. Imposta `clientAreaUrl` con l'URL di login/SSO della tua Area Clienti
   5. Se usi API Key o Bearer/CSRF token, aggiungi gli header in `defaultHeaders`
   ========================================================================= */

(function (global) {
    'use strict';

    const CONFIG = {
        mockMode: true, // <-- Impostare a `false` in produzione
        baseUrl: '',    // <-- Es. 'https://api.enosenergia.it' (vuoto = stesso dominio)
        timeoutMs: 12000,
        endpoints: {
            quote: '/api/v1/crm/quotes',     // POST application/json (da preventivo.html)
            contact: '/api/v1/crm/leads',    // POST multipart/form-data (da contatti.html)
            blog: '/api/v1/blog/posts',      // GET/POST/PUT/DELETE JSON (da blog.html & admin-blog.html)
            clientAreaUrl: '#area-clienti'   // <-- Es. 'https://portale.enosenergia.it/login'
        },
        defaultHeaders: {
            'Accept': 'application/json'
            // 'X-API-Key': 'INSERISCI_CHIAVE_SE_RICHIESTA'
        }
    };

    /**
     * Invia un evento pulito a Google Tag Manager / Analytics (se presente)
     */
    function trackConversion(eventName, detail) {
        try {
            global.dataLayer = global.dataLayer || [];
            global.dataLayer.push({
                event: eventName,
                ...detail
            });
        } catch (_) {
            // no-op
        }
    }

    /**
     * Esegue una chiamata fetch con AbortController timeout
     */
    async function fetchWithTimeout(url, options) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), CONFIG.timeoutMs);
        try {
            const response = await fetch(url, { ...options, signal: controller.signal });
            clearTimeout(timer);
            if (!response.ok) {
                const errText = await response.text().catch(() => '');
                throw new Error(`HTTP ${response.status}: ${errText || response.statusText}`);
            }
            return await response.json().catch(() => ({}));
        } catch (err) {
            clearTimeout(timer);
            throw err;
        }
    }

    /**
     * 1. INVIO PREVENTIVATORE MULTI-STEP (preventivo.html)
     * Content-Type: application/json
     */
    async function submitQuote(payload) {
        if (CONFIG.mockMode) {
            console.info('[ENOS_CRM -> submitQuote MOCK]', JSON.stringify(payload, null, 2));
            await new Promise((r) => setTimeout(r, 700));
            const referenceId = 'ENOS-Q-' + Date.now().toString().slice(-6);
            trackConversion('enos_quote_submitted', { referenceId, customerType: payload.customerType });
            return { ok: true, referenceId, data: payload };
        }

        const url = `${CONFIG.baseUrl}${CONFIG.endpoints.quote}`;
        const result = await fetchWithTimeout(url, {
            method: 'POST',
            headers: {
                ...CONFIG.defaultHeaders,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(payload)
        });

        const referenceId = result.referenceId || result.lead_id || ('ENOS-Q-' + Date.now().toString().slice(-6));
        trackConversion('enos_quote_submitted', { referenceId, customerType: payload.customerType });
        return { ok: true, referenceId, data: result };
    }

    /**
     * 2. INVIO FORM CONTATTI POLIMORFICO (contatti.html)
     * Content-Type: multipart/form-data (supporta allegati Bolletta e CV)
     */
    async function submitContact(formData, metaSummary) {
        if (CONFIG.mockMode) {
            console.info('[ENOS_CRM -> submitContact MOCK]', metaSummary);
            await new Promise((r) => setTimeout(r, 600));
            const referenceId = 'ENOS-C-' + Date.now().toString().slice(-6);
            trackConversion('enos_contact_submitted', { referenceId, reason: metaSummary.motivo });
            return { ok: true, referenceId, data: metaSummary };
        }

        const url = `${CONFIG.baseUrl}${CONFIG.endpoints.contact}`;
        const result = await fetchWithTimeout(url, {
            method: 'POST',
            headers: {
                ...CONFIG.defaultHeaders
                // Non impostare manualmente Content-Type per FormData: il browser aggiunge il boundary
            },
            body: formData
        });

        const referenceId = result.referenceId || result.lead_id || ('ENOS-C-' + Date.now().toString().slice(-6));
        trackConversion('enos_contact_submitted', { referenceId, reason: metaSummary.motivo });
        return { ok: true, referenceId, data: result };
    }

    global.ENOS_CRM = {
        config: CONFIG,
        submitQuote,
        submitContact
    };
})(window);
