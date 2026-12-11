/* =========================================================================
   PREVENTIVATORE MULTI-STEP ENOS ENERGIA (js/preventivo.js)
   Architettura Vanilla ES6+ modulare con:
   1. Stato centralizzato (`quoteState`)
   2. Cache sicura temporanea in `sessionStorage` (TTL 30 minuti, zero localStorage)
   3. Motore offerte dinamico (Consumer / Business x Luce / Gas / Dual Fuel)
   4. Validazione client-side real-time (CF, P.IVA, Email, Telefono, Privacy)
   5. Layer isolato `submitToCRM(payload)` pronto per fetch POST verso CRM backend
   ========================================================================= */

(function () {
    'use strict';

    /* =====================================================================
       CONFIGURAZIONE INTEGRAZIONE CRM & CACHE
       ===================================================================== */
    const CRM_CONFIG = {
        /**
         * Endpoint REST del CRM backend.
         * Il programmatore backend può sostituire l'URL e impostare `mockMode: false`.
         */
        endpoint: '/api/v1/crm/quotes',
        timeoutMs: 12000,
        mockMode: true // Impostare a `false` in produzione per eseguire il fetch POST reale
    };

    const CACHE_KEY = 'enos_quote_draft';
    const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minuti di scadenza automatica
    const INPUT_DEBOUNCE_MS = 250;

    /* =====================================================================
       CATALOGO OFFERTE ENOS ENERGIA (DATI REALI ALLINEATI ALLE CTE PDF)
       ===================================================================== */
    const OFFER_CATALOG = {
        consumer: {
            luce: {
                id: '041503ETVOL03XX000ENOSHOMEMPOWER',
                name: 'eNOS casa M_LUCE',
                validity: 'Offerta valida entro il 30/09/2026 • Durata 12 mesi',
                subtitle: 'Tariffa Luce Domestico indicizzata al PUN Index GME con parametro α fisso per 12 mesi.',
                ccvLabel: '134,52 €/POD/anno (11,21 €/mese)',
                paymentNote: 'Pagamento SDD (addebito su conto) • Bolletta digitale via email',
                luce: {
                    formula: 'PUN_INDEX_GME + α',
                    spread: '0,028600 €/kWh',
                    monorario: {
                        label: 'Fascia Unica (F0)',
                        price: '0,161100',
                        unit: '€/kWh',
                        note: 'Stima basata su PUN F0 (0,132500 €/kWh) + α 0,028600 €/kWh'
                    },
                    multiorario: {
                        f1: '0,168400 €/kWh',
                        f2: '0,162900 €/kWh',
                        f3: '0,151800 €/kWh',
                        note: 'Prezzi per fascia oraria (F1 ore di punta, F2 intermedie, F3 serali e festivi)'
                    }
                },
                pdfs: [
                    { label: 'Scarica CTE Ufficiale — eNOS casa M_LUCE (PDF)', url: 'pdf/eNOS_casa_M_LUCE.pdf' }
                ]
            },
            gas: {
                id: '041503GSVML24XX000000000HOMESGAS',
                name: 'eNOS casa M_GAS',
                validity: 'Offerta valida entro il 30/09/2026 • Durata 12 mesi',
                subtitle: 'Tariffa Gas Naturale Domestico indicizzata al PSV mensile con contributo α bloccato per 12 mesi.',
                ccvLabel: '140,52 €/PdR/anno (11,71 €/mese)',
                paymentNote: 'Pagamento SDD (addebito su conto) • Bolletta digitale via email',
                gas: {
                    formula: 'PSV + α',
                    spread: '0,100000 €/Smc',
                    price: '0,604871',
                    unit: '€/Smc',
                    note: 'Stima basata su PSV (0,504871 €/Smc) + α 0,100000 €/Smc'
                },
                pdfs: [
                    { label: 'Scarica CTE Ufficiale — eNOS casa M_GAS (PDF)', url: 'pdf/eNOS_casa_M_GAS.pdf' }
                ]
            },
            dual: {
                id: 'ENOS_CASA_M_DUAL_2026',
                name: 'eNOS casa M_DUAL (Luce + Gas)',
                validity: 'Offerta Dual Fuel valida entro il 30/09/2026 • Durata 12 mesi',
                subtitle: 'Soluzione integrata Luce + Gas per famiglie: gestione unica 100% digitale e parametri α fissi per 12 mesi.',
                ccvLabel: 'Luce: 134,52 €/anno • Gas: 140,52 €/anno',
                paymentNote: 'Pagamento SDD (addebito su conto) • Bolletta digitale via email',
                luce: {
                    formula: 'PUN_INDEX_GME + α',
                    spread: '0,028600 €/kWh',
                    monorario: {
                        label: 'Fascia Unica (F0)',
                        price: '0,161100',
                        unit: '€/kWh',
                        note: 'Stima basata su PUN F0 (0,132500 €/kWh) + α 0,028600 €/kWh'
                    },
                    multiorario: {
                        f1: '0,168400 €/kWh',
                        f2: '0,162900 €/kWh',
                        f3: '0,151800 €/kWh',
                        note: 'Prezzi per fascia oraria (F1, F2, F3) con spread bloccato 12 mesi'
                    }
                },
                gas: {
                    formula: 'PSV + α',
                    spread: '0,100000 €/Smc',
                    price: '0,604871',
                    unit: '€/Smc',
                    note: 'Stima basata su PSV (0,504871 €/Smc) + α 0,100000 €/Smc'
                },
                pdfs: [
                    { label: 'Scarica CTE Luce — eNOS casa M_LUCE (PDF)', url: 'pdf/eNOS_casa_M_LUCE.pdf' },
                    { label: 'Scarica CTE Gas — eNOS casa M_GAS (PDF)', url: 'pdf/eNOS_casa_M_GAS.pdf' }
                ]
            }
        },
        business: {
            luce: {
                id: '041503ESVOL03XX0000000WORKMPOWER',
                name: 'eNOS impresa M_LUCE',
                validity: 'Offerta Business valida entro il 30/09/2026 • Durata 12 mesi',
                subtitle: 'Tariffa Luce Altri Usi BT per partite IVA, uffici e attività commerciali indicizzata al PUN Index GME.',
                ccvLabel: '166,32 €/POD/anno (13,86 €/mese)',
                paymentNote: 'Pagamento SDD aziendale • Fatturazione elettronica e bolletta via email',
                luce: {
                    formula: '(1 + λ) * PUN + α',
                    spread: '0,028600 €/kWh',
                    monorario: {
                        label: 'Fascia Unica (F0)',
                        price: '0,174350',
                        unit: '€/kWh',
                        note: 'Include fattore perdite di rete BT (λ = 10%) + α 0,028600 €/kWh'
                    },
                    multiorario: {
                        f1: '0,182100 €/kWh',
                        f2: '0,176200 €/kWh',
                        f3: '0,164900 €/kWh',
                        note: 'Prezzi per fascia oraria F1-F2-F3 con perdite di rete incluse'
                    }
                },
                pdfs: [
                    { label: 'Scarica CTE Ufficiale — eNOS impresa M_LUCE (PDF)', url: 'pdf/eNOS_impresa_M_LUCE.pdf' }
                ]
            },
            gas: {
                id: '041503GSVML20XX000000000HOMESGAS',
                name: 'eNOS impresa M_GAS',
                validity: 'Offerta Business valida entro il 30/09/2026 • Durata 12 mesi',
                subtitle: 'Tariffa Gas Altri Usi per partite IVA e imprese indicizzata al PSV con spread ridotto fisso 12 mesi.',
                ccvLabel: '156,00 €/PdR/anno (13,00 €/mese)',
                paymentNote: 'Pagamento SDD aziendale • Fatturazione elettronica e bolletta via email',
                gas: {
                    formula: 'PSV + α',
                    spread: '0,107600 €/Smc',
                    price: '0,612471',
                    unit: '€/Smc',
                    note: 'Stima basata su PSV (0,504871 €/Smc) + α 0,107600 €/Smc'
                },
                pdfs: [
                    { label: 'Scarica CTE Ufficiale — eNOS impresa M_GAS (PDF)', url: 'pdf/eNOS_impresa_M_GAS.pdf' }
                ]
            },
            dual: {
                id: 'ENOS_IMPRESA_M_DUAL_2026',
                name: 'eNOS impresa M_DUAL (Luce + Gas)',
                validity: 'Offerta Business Dual Fuel valida entro il 30/09/2026 • Durata 12 mesi',
                subtitle: 'Pacchetto aziendale completo Luce + Gas per partite IVA, uffici e PMI con consulenza dedicata.',
                ccvLabel: 'Luce: 166,32 €/anno • Gas: 156,00 €/anno',
                paymentNote: 'Pagamento SDD aziendale • Fatturazione elettronica e bolletta via email',
                luce: {
                    formula: '(1 + λ) * PUN + α',
                    spread: '0,028600 €/kWh',
                    monorario: {
                        label: 'Fascia Unica (F0)',
                        price: '0,174350',
                        unit: '€/kWh',
                        note: 'Include fattore perdite di rete BT (λ = 10%) + α 0,028600 €/kWh'
                    },
                    multiorario: {
                        f1: '0,182100 €/kWh',
                        f2: '0,176200 €/kWh',
                        f3: '0,164900 €/kWh',
                        note: 'Prezzi per fascia oraria F1-F2-F3 con perdite di rete incluse'
                    }
                },
                gas: {
                    formula: 'PSV + α',
                    spread: '0,107600 €/Smc',
                    price: '0,612471',
                    unit: '€/Smc',
                    note: 'Stima basata su PSV (0,504871 €/Smc) + α 0,107600 €/Smc'
                },
                pdfs: [
                    { label: 'Scarica CTE Luce — eNOS impresa M_LUCE (PDF)', url: 'pdf/eNOS_impresa_M_LUCE.pdf' },
                    { label: 'Scarica CTE Gas — eNOS impresa M_GAS (PDF)', url: 'pdf/eNOS_impresa_M_GAS.pdf' }
                ]
            }
        }
    };

    /* =====================================================================
       STATO CENTRALIZZATO DEL PREVENTIVATORE
       ===================================================================== */
    function createInitialState() {
        return {
            currentStep: 1,
            customerType: null, // 'consumer' | 'business'
            supplies: [],       // ['luce'], ['gas'] oppure ['luce', 'gas']
            selectedOffer: {
                id: null,
                name: null,
                tariffType: 'monorario' // 'monorario' | 'multiorario'
            },
            customerData: {
                firstName: '',
                lastName: '',
                taxCode: '',
                vatNumber: null,
                email: '',
                phone: ''
            },
            privacyAccepted: false
        };
    }

    let quoteState = createInitialState();
    let saveDebounceTimer = null;

    /* =====================================================================
       GESTIONE SICURA SESSIONSTORAGE (TTL 30 MINUTI)
       ===================================================================== */
    function saveDraftToSession() {
        try {
            const draft = {
                expiresAt: Date.now() + CACHE_TTL_MS,
                state: quoteState
            };
            sessionStorage.setItem(CACHE_KEY, JSON.stringify(draft));
        } catch (err) {
            // Ignora silenziosamente se sessionStorage non è disponibile (es. privacy mode restrittiva)
            console.warn('[Enos Preventivatore] Impossibile salvare la bozza in sessionStorage:', err);
        }
    }

    function saveDraftDebounced() {
        clearTimeout(saveDebounceTimer);
        saveDebounceTimer = setTimeout(saveDraftToSession, INPUT_DEBOUNCE_MS);
    }

    function loadDraftFromSession() {
        try {
            const raw = sessionStorage.getItem(CACHE_KEY);
            if (!raw) return null;

            const parsed = JSON.parse(raw);
            if (!parsed || typeof parsed.expiresAt !== 'number' || Date.now() > parsed.expiresAt) {
                sessionStorage.removeItem(CACHE_KEY);
                return null;
            }
            return parsed.state || null;
        } catch (err) {
            sessionStorage.removeItem(CACHE_KEY);
            return null;
        }
    }

    function clearDraftFromSession() {
        try {
            sessionStorage.removeItem(CACHE_KEY);
        } catch (err) {
            // no-op
        }
    }

    /* =====================================================================
       LOGICA OFFERTE & COSTRUZIONE PAYLOAD CRM
       ===================================================================== */
    function getActiveOfferObject() {
        if (!quoteState.customerType || quoteState.supplies.length === 0) return null;
        const catalogGroup = OFFER_CATALOG[quoteState.customerType];
        if (!catalogGroup) return null;

        const hasLuce = quoteState.supplies.includes('luce');
        const hasGas = quoteState.supplies.includes('gas');

        if (hasLuce && hasGas) return catalogGroup.dual;
        if (hasLuce) return catalogGroup.luce;
        return catalogGroup.gas;
    }

    /**
     * Genera il payload JSON standardizzato per l'invio al CRM backend.
     */
    function buildCRMPayload() {
        const isBusiness = quoteState.customerType === 'business';
        const hasLuce = quoteState.supplies.includes('luce');

        return {
            customerType: quoteState.customerType,
            supplies: [...quoteState.supplies],
            selectedOffer: {
                id: quoteState.selectedOffer.id,
                name: quoteState.selectedOffer.name,
                tariffType: hasLuce ? quoteState.selectedOffer.tariffType : 'monorario'
            },
            customerData: {
                firstName: quoteState.customerData.firstName.trim(),
                lastName: quoteState.customerData.lastName.trim(),
                taxCode: quoteState.customerData.taxCode.trim().toUpperCase(),
                vatNumber: isBusiness ? (quoteState.customerData.vatNumber || '').trim() : null,
                email: quoteState.customerData.email.trim().toLowerCase(),
                phone: quoteState.customerData.phone.trim()
            },
            meta: {
                timestamp: new Date().toISOString(),
                source: 'web_preventivatore'
            }
        };
    }

    /**
     * =====================================================================
     * FUNZIONE ISOLATA DI INVIO AL CRM (PER INTEGRAZIONE BACKEND)
     * =====================================================================
     * @param {Object} payload - JSON standardizzato generato da buildCRMPayload()
     * @returns {Promise<{ok: boolean, referenceId: string, data?: Object}>}
     */
    async function submitToCRM(payload) {
        // Delega al layer centralizzato js/crm-config.js (punto unico di configurazione backend)
        if (window.ENOS_CRM && typeof window.ENOS_CRM.submitQuote === 'function') {
            return window.ENOS_CRM.submitQuote(payload);
        }

        if (CRM_CONFIG.mockMode) {
            // Modalità demo/sviluppo locale: logga il payload JSON esatto in console
            console.info('[Enos Preventivatore -> CRM Payload Ready]', JSON.stringify(payload, null, 2));
            await new Promise((resolve) => setTimeout(resolve, 850));
            const refCode = 'ENOS-' + Date.now().toString().slice(-6);
            return {
                ok: true,
                referenceId: refCode,
                data: payload
            };
        }

        // Invio reale via fetch POST con timeout di sicurezza
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), CRM_CONFIG.timeoutMs);

        try {
            const response = await fetch(CRM_CONFIG.endpoint, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json'
                },
                body: JSON.stringify(payload),
                signal: controller.signal
            });

            clearTimeout(timeoutId);

            if (!response.ok) {
                const errText = await response.text().catch(() => '');
                throw new Error(`Errore CRM HTTP ${response.status}: ${errText || response.statusText}`);
            }

            const result = await response.json().catch(() => ({}));
            return {
                ok: true,
                referenceId: result.referenceId || result.lead_id || ('ENOS-' + Date.now().toString().slice(-6)),
                data: result
            };
        } catch (error) {
            clearTimeout(timeoutId);
            throw error;
        }
    }

    /* =====================================================================
       VALIDATORI CLIENT-SIDE REAL-TIME (ITALIA: CF, P.IVA, EMAIL, TELEFONO)
       ===================================================================== */
    const validators = {
        firstName(val) {
            const v = (val || '').trim();
            if (v.length < 2) return 'Inserisci un nome valido (almeno 2 caratteri).';
            return '';
        },
        lastName(val) {
            const v = (val || '').trim();
            if (v.length < 2) return 'Inserisci un cognome valido (almeno 2 caratteri).';
            return '';
        },
        taxCode(val) {
            const v = (val || '').trim().toUpperCase();
            const cfRegex = /^[A-Z]{6}[0-9LMNPQRSTUV]{2}[ABCDEHLMPRST][0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{3}[A-Z]$/;
            if (v.length !== 16) return 'Il Codice Fiscale deve essere composto da 16 caratteri.';
            if (!cfRegex.test(v)) return 'Formato Codice Fiscale non valido (es. RSSMRA80A01H501U).';
            return '';
        },
        vatNumber(val) {
            if (quoteState.customerType !== 'business') return '';
            const v = (val || '').trim();
            if (!/^\d{11}$/.test(v)) return 'La Partita IVA deve contenere esattamente 11 cifre numeriche.';
            // Verifica cifra di controllo standard italiana (algoritmo di Luhn modificato)
            let sum = 0;
            for (let i = 0; i < 11; i++) {
                const digit = parseInt(v.charAt(i), 10);
                if (i % 2 === 0) {
                    sum += digit;
                } else {
                    const doubled = digit * 2;
                    sum += doubled > 9 ? doubled - 9 : doubled;
                }
            }
            if (sum % 10 !== 0) return 'Partita IVA non valida: verifica le 11 cifre inserite.';
            return '';
        },
        email(val) {
            const v = (val || '').trim();
            const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
            if (!emailRegex.test(v)) return 'Inserisci un indirizzo email valido.';
            return '';
        },
        phone(val) {
            const cleaned = (val || '').replace(/[\s\-().]/g, '');
            const phoneRegex = /^(\+39|0039)?[0-9]{8,12}$/;
            if (!phoneRegex.test(cleaned)) return 'Inserisci un numero di telefono italiano valido.';
            return '';
        }
    };

    /* =====================================================================
       INIZIALIZZAZIONE INTERFACCIA DOM
       ===================================================================== */
    document.addEventListener('DOMContentLoaded', function () {
        const wizardCard = document.querySelector('.prev-wizard-card');
        if (!wizardCard) return;

        // Riferimenti DOM principali
        const panels = document.querySelectorAll('.prev-step-panel[data-step]');
        const successPanel = document.getElementById('prev-success-panel');
        const progressFill = document.getElementById('prev-progress-fill');
        const stepIndicators = document.querySelectorAll('.prev-step-dot');
        const draftBanner = document.getElementById('prev-draft-banner');
        const clearDraftBtn = document.getElementById('prev-clear-draft-btn');

        // Step 1
        const customerCards = document.querySelectorAll('.prev-choice-card[data-customer-type]');
        const btnStep1Next = document.getElementById('btn-step1-next');

        // Step 2
        const supplyCards = document.querySelectorAll('.prev-choice-card[data-supply]');
        const supplyHint = document.getElementById('supply-selection-hint');
        const btnStep2Next = document.getElementById('btn-step2-next');

        // Step 3
        const offerContainer = document.getElementById('prev-offer-container');

        // Step 4
        const selectedSummaryEl = document.getElementById('prev-selected-summary');
        const activationForm = document.getElementById('prev-activation-form');
        const labelTaxCode = document.getElementById('label-tax-code');
        const groupVatNumber = document.getElementById('group-vat-number');
        const btnSubmitQuote = document.getElementById('btn-submit-quote');
        const formAlert = document.getElementById('prev-form-alert');

        const inputs = {
            firstName: document.getElementById('prev-first-name'),
            lastName: document.getElementById('prev-last-name'),
            taxCode: document.getElementById('prev-tax-code'),
            vatNumber: document.getElementById('prev-vat-number'),
            email: document.getElementById('prev-email'),
            phone: document.getElementById('prev-phone'),
            privacy: document.getElementById('prev-privacy-consent')
        };

        // Modale Dettagli
        const modalBackdrop = document.getElementById('prev-details-modal');
        const modalBody = document.getElementById('prev-modal-body');
        const modalCloseBtn = document.getElementById('prev-modal-close-btn');

        // Successo
        const successMsgEl = document.getElementById('prev-success-message');
        const successReceiptEl = document.getElementById('prev-success-receipt');
        const btnNewQuote = document.getElementById('btn-new-quote');

        /* -----------------------------------------------------------------
           NAVIGAZIONE STEP & PROGRESS BAR
           ----------------------------------------------------------------- */
        function goToStep(stepNumber, options = { save: true, scroll: true }) {
            const clampedStep = Math.max(1, Math.min(4, stepNumber));
            quoteState.currentStep = clampedStep;

            if (successPanel) {
                successPanel.hidden = true;
                successPanel.classList.remove('is-active');
            }

            panels.forEach((panel) => {
                const isTarget = Number(panel.getAttribute('data-step')) === clampedStep;
                panel.hidden = !isTarget;
                panel.classList.toggle('is-active', isTarget);
            });

            // Aggiorna barra progresso e indicatori numerici
            if (progressFill) {
                progressFill.style.width = `${clampedStep * 25}%`;
            }
            stepIndicators.forEach((dot) => {
                const dotStep = Number(dot.getAttribute('data-indicator'));
                dot.classList.toggle('is-active', dotStep === clampedStep);
                dot.classList.toggle('is-completed', dotStep < clampedStep);
            });

            if (clampedStep === 3) {
                renderOfferStep();
            } else if (clampedStep === 4) {
                configureStep4Form();
                renderSelectedSummary();
                updateSubmitButtonState();
            }

            if (options.save) {
                saveDraftToSession();
            }

            if (options.scroll) {
                const shell = document.querySelector('.prev-shell');
                if (shell) {
                    const top = shell.getBoundingClientRect().top + window.scrollY - 110;
                    window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
                }
            }
        }

        /* -----------------------------------------------------------------
           STEP 1: SELEZIONE PROFILO (CONSUMER / BUSINESS)
           ----------------------------------------------------------------- */
        function syncStep1UI() {
            customerCards.forEach((card) => {
                const isMatch = card.getAttribute('data-customer-type') === quoteState.customerType;
                card.classList.toggle('is-selected', isMatch);
                card.setAttribute('aria-checked', isMatch ? 'true' : 'false');
            });
            if (btnStep1Next) {
                btnStep1Next.disabled = !quoteState.customerType;
            }
        }

        customerCards.forEach((card) => {
            card.addEventListener('click', () => {
                const selectedType = card.getAttribute('data-customer-type');
                const changed = quoteState.customerType !== selectedType;
                quoteState.customerType = selectedType;

                if (changed) {
                    // Resetta l'eventuale Partita IVA se si passa da Business a Consumer
                    if (selectedType === 'consumer') {
                        quoteState.customerData.vatNumber = null;
                        if (inputs.vatNumber) inputs.vatNumber.value = '';
                    }
                    syncActiveOfferToState();
                }

                syncStep1UI();
                saveDraftToSession();
            });
        });

        if (btnStep1Next) {
            btnStep1Next.addEventListener('click', () => {
                if (quoteState.customerType) goToStep(2);
            });
        }

        /* -----------------------------------------------------------------
           STEP 2: SELEZIONE FORNITURA (LUCE / GAS / ENTRAMBI)
           ----------------------------------------------------------------- */
        function syncStep2UI() {
            supplyCards.forEach((card) => {
                const supply = card.getAttribute('data-supply');
                const isSelected = quoteState.supplies.includes(supply);
                card.classList.toggle('is-selected', isSelected);
                card.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
            });

            const count = quoteState.supplies.length;
            if (btnStep2Next) {
                btnStep2Next.disabled = count === 0;
            }

            if (supplyHint) {
                if (count === 0) {
                    supplyHint.textContent = 'Seleziona almeno una fornitura per continuare';
                    supplyHint.classList.remove('has-selection');
                } else if (count === 2) {
                    supplyHint.textContent = 'Selezionato: Offerta Dual Fuel (Fornitura Luce + Gas)';
                    supplyHint.classList.add('has-selection');
                } else {
                    const label = quoteState.supplies[0] === 'luce' ? 'Solo Fornitura Luce' : 'Solo Fornitura Gas';
                    supplyHint.textContent = `Selezionato: ${label}`;
                    supplyHint.classList.add('has-selection');
                }
            }
        }

        supplyCards.forEach((card) => {
            card.addEventListener('click', () => {
                const supply = card.getAttribute('data-supply');
                const idx = quoteState.supplies.indexOf(supply);
                if (idx === -1) {
                    quoteState.supplies.push(supply);
                } else {
                    quoteState.supplies.splice(idx, 1);
                }
                // Ordine canonico: ['luce', 'gas']
                quoteState.supplies.sort((a, b) => (a === 'luce' ? -1 : b === 'luce' ? 1 : 0));

                syncActiveOfferToState();
                syncStep2UI();
                saveDraftToSession();
            });
        });

        if (btnStep2Next) {
            btnStep2Next.addEventListener('click', () => {
                if (quoteState.supplies.length > 0) goToStep(3);
            });
        }

        /* -----------------------------------------------------------------
           STEP 3: RENDER OFFERTA DINAMICA + SELETTORE FASCIA + MODALE CTE
           ----------------------------------------------------------------- */
        function syncActiveOfferToState() {
            const offer = getActiveOfferObject();
            if (!offer) {
                quoteState.selectedOffer.id = null;
                quoteState.selectedOffer.name = null;
                return;
            }
            quoteState.selectedOffer.id = offer.id;
            quoteState.selectedOffer.name = offer.name;
            if (!quoteState.supplies.includes('luce')) {
                quoteState.selectedOffer.tariffType = 'monorario';
            }
        }

        function renderOfferStep() {
            if (!offerContainer) return;
            const offer = getActiveOfferObject();
            if (!offer) return;

            syncActiveOfferToState();

            const profileLabel = quoteState.customerType === 'business' ? 'Utente Business (P.IVA)' : 'Utente Consumer (Privati)';
            const hasLuce = Boolean(offer.luce);
            const hasGas = Boolean(offer.gas);
            const isMulti = quoteState.selectedOffer.tariffType === 'multiorario';

            const tariffSwitcherHtml = hasLuce
                ? `
                    <div class="prev-tariff-switcher">
                        <span class="tariff-switcher-label">Seleziona la fascia oraria Luce:</span>
                        <div class="tariff-segmented" role="group" aria-label="Tipo tariffa luce">
                            <button type="button" class="prev-tariff-btn ${!isMulti ? 'is-active' : ''}" data-tariff-choice="monorario">Monorario</button>
                            <button type="button" class="prev-tariff-btn ${isMulti ? 'is-active' : ''}" data-tariff-choice="multiorario">F1 - F2 - F3</button>
                        </div>
                    </div>
                `
                : '';

            let luceBoxHtml = '';
            if (hasLuce) {
                if (!isMulti) {
                    luceBoxHtml = `
                        <div class="pricing-box">
                            <div class="pricing-box-head">
                                <span class="pricing-box-title">Energia Elettrica • Monorario</span>
                                <span class="pricing-formula-chip">${offer.luce.formula}</span>
                            </div>
                            <div class="price-main-line">${offer.luce.monorario.price} <small>${offer.luce.monorario.unit}</small></div>
                            <p class="price-sub-detail">${offer.luce.monorario.note}</p>
                        </div>
                    `;
                } else {
                    luceBoxHtml = `
                        <div class="pricing-box">
                            <div class="pricing-box-head">
                                <span class="pricing-box-title">Energia Elettrica • Multiorario</span>
                                <span class="pricing-formula-chip">${offer.luce.formula}</span>
                            </div>
                            <ul class="price-fascia-list">
                                <li><span>Fascia F1 (Lun-Ven 8-19)</span><strong>${offer.luce.multiorario.f1}</strong></li>
                                <li><span>Fascia F2 (Intermedia)</span><strong>${offer.luce.multiorario.f2}</strong></li>
                                <li><span>Fascia F3 (Notte &amp; Festivi)</span><strong>${offer.luce.multiorario.f3}</strong></li>
                            </ul>
                            <p class="price-sub-detail">${offer.luce.multiorario.note}</p>
                        </div>
                    `;
                }
            }

            let gasBoxHtml = '';
            if (hasGas) {
                gasBoxHtml = `
                    <div class="pricing-box">
                        <div class="pricing-box-head">
                            <span class="pricing-box-title">Gas Naturale</span>
                            <span class="pricing-formula-chip">${offer.gas.formula}</span>
                        </div>
                        <div class="price-main-line">${offer.gas.price} <small>${offer.gas.unit}</small></div>
                        <p class="price-sub-detail">${offer.gas.note}</p>
                    </div>
                `;
            }

            offerContainer.innerHTML = `
                <article class="prev-offer-card">
                    <div class="offer-top-ribbon">
                        <span class="offer-validity-badge">${offer.validity}</span>
                        <span class="offer-code-pill">Cod. ${offer.id}</span>
                    </div>

                    <div class="offer-card-body">
                        <div class="offer-title-row">
                            <div>
                                <h3>${offer.name}</h3>
                                <p class="offer-subtitle">${offer.subtitle}</p>
                            </div>
                            <div class="offer-profile-tags">
                                <span class="offer-tag profile">${profileLabel}</span>
                                ${hasLuce ? '<span class="offer-tag luce">Luce</span>' : ''}
                                ${hasGas ? '<span class="offer-tag gas">Gas</span>' : ''}
                            </div>
                        </div>

                        ${tariffSwitcherHtml}

                        <div class="offer-pricing-grid">
                            ${luceBoxHtml}
                            ${gasBoxHtml}
                        </div>

                        <div class="offer-ccv-bar">
                            <span>Costo di commercializzazione e vendita (CCV)</span>
                            <strong>${offer.ccvLabel}</strong>
                        </div>

                        <p class="offer-legal-footnote">*IVA e imposte escluse. Perdite incluse. ${offer.paymentNote}.</p>

                        <div class="offer-cta-row">
                            <button type="button" class="btn-offer-details" id="btn-open-offer-details">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>
                                <span>Dettagli</span>
                            </button>
                            <button type="button" class="btn-cta btn-solid btn-glow btn-offer-want" id="btn-select-offer-go">
                                La voglio!
                            </button>
                        </div>
                    </div>
                </article>
            `;

            // Eventi dinamici interni alla card offerta
            offerContainer.querySelectorAll('.prev-tariff-btn').forEach((btn) => {
                btn.addEventListener('click', () => {
                    quoteState.selectedOffer.tariffType = btn.getAttribute('data-tariff-choice');
                    saveDraftToSession();
                    renderOfferStep();
                });
            });

            const detailsBtn = document.getElementById('btn-open-offer-details');
            if (detailsBtn) {
                detailsBtn.addEventListener('click', () => openOfferDetailsModal(offer));
            }

            const wantBtn = document.getElementById('btn-select-offer-go');
            if (wantBtn) {
                wantBtn.addEventListener('click', () => {
                    syncActiveOfferToState();
                    saveDraftToSession();
                    goToStep(4);
                });
            }
        }

        /* -----------------------------------------------------------------
           MODALE DETTAGLI OFFERTA & CTE PDF
           ----------------------------------------------------------------- */
        function openOfferDetailsModal(offer) {
            if (!modalBackdrop || !modalBody) return;
            const pdfLinksHtml = offer.pdfs
                .map(
                    (pdf) => `
                        <a href="${pdf.url}" target="_blank" rel="noopener" class="modal-pdf-btn">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                            <span>${pdf.label}</span>
                        </a>
                    `
                )
                .join('');

            modalBody.innerHTML = `
                <span class="modal-kicker">SCHEDA CONDIZIONI TECNICO ECONOMICHE (CTE)</span>
                <h3 id="modal-offer-title">${offer.name}</h3>
                <p class="modal-desc">${offer.subtitle}</p>
                <ul class="modal-specs-list">
                    <li><span>Codice Offerta</span><strong>${offer.id}</strong></li>
                    <li><span>Validità</span><strong>${offer.validity}</strong></li>
                    <li><span>Costo Commercializzazione</span><strong>${offer.ccvLabel}</strong></li>
                    ${offer.luce ? `<li><span>Spread Luce (α)</span><strong>${offer.luce.spread}</strong></li>` : ''}
                    ${offer.gas ? `<li><span>Spread Gas (α)</span><strong>${offer.gas.spread}</strong></li>` : ''}
                    <li><span>Modalità di Pagamento</span><strong>Addebito diretto SDD • Bolletta digitale</strong></li>
                </ul>
                <div class="modal-pdf-links">
                    ${pdfLinksHtml}
                </div>
            `;

            modalBackdrop.hidden = false;
        }

        function closeOfferDetailsModal() {
            if (modalBackdrop) modalBackdrop.hidden = true;
        }

        if (modalCloseBtn) {
            modalCloseBtn.addEventListener('click', closeOfferDetailsModal);
        }

        if (modalBackdrop) {
            modalBackdrop.addEventListener('click', (e) => {
                if (e.target === modalBackdrop) closeOfferDetailsModal();
            });
        }

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && modalBackdrop && !modalBackdrop.hidden) {
                closeOfferDetailsModal();
            }
        });

        /* -----------------------------------------------------------------
           STEP 4: FORM DINAMICO CONSUMER/BUSINESS + VALIDAZIONE REAL-TIME
           ----------------------------------------------------------------- */
        function configureStep4Form() {
            const isBusiness = quoteState.customerType === 'business';

            if (labelTaxCode) {
                labelTaxCode.innerHTML = isBusiness
                    ? 'Codice Fiscale Rappresentante Legale <span class="req">*</span>'
                    : 'Codice Fiscale <span class="req">*</span>';
            }

            if (inputs.taxCode) {
                inputs.taxCode.name = isBusiness ? 'codice_fiscale_rappresentante' : 'codice_fiscale';
            }

            if (groupVatNumber && inputs.vatNumber) {
                groupVatNumber.hidden = !isBusiness;
                inputs.vatNumber.required = isBusiness;
            }
        }

        function renderSelectedSummary() {
            if (!selectedSummaryEl) return;
            const offer = getActiveOfferObject();
            if (!offer) return;

            const profileLabel = quoteState.customerType === 'business' ? 'Business (P.IVA)' : 'Consumer (Privati)';
            const suppliesLabel = quoteState.supplies.map((s) => (s === 'luce' ? 'Luce' : 'Gas')).join(' + ');
            const tariffLabel = quoteState.supplies.includes('luce')
                ? ` • Fascia ${quoteState.selectedOffer.tariffType === 'multiorario' ? 'F1-F2-F3' : 'Monorario'}`
                : '';

            selectedSummaryEl.innerHTML = `
                <div class="summary-left">
                    <span class="summary-kicker">OFFERTA SELEZIONATA</span>
                    <span class="summary-main">${offer.name}</span>
                    <span class="summary-meta">${profileLabel} • ${suppliesLabel}${tariffLabel}</span>
                </div>
                <button type="button" class="summary-edit-btn" id="btn-change-offer">Cambia offerta</button>
            `;

            const changeBtn = document.getElementById('btn-change-offer');
            if (changeBtn) {
                changeBtn.addEventListener('click', () => goToStep(3));
            }
        }

        function validateSingleField(fieldKey, showUI = true) {
            const inputEl = inputs[fieldKey];
            if (!inputEl) return true;

            const value = inputEl.value;
            const errorMsg = validators[fieldKey] ? validators[fieldKey](value) : '';
            const group = inputEl.closest('.prev-field-group');
            const errorEl = document.querySelector(`.field-error-msg[data-error-for="${fieldKey}"]`);

            if (showUI) {
                if (group) {
                    group.classList.toggle('is-invalid', Boolean(errorMsg));
                    group.classList.toggle('is-valid', !errorMsg && value.trim().length > 0);
                }
                if (errorEl) {
                    errorEl.textContent = errorMsg;
                }
            }

            return !errorMsg;
        }

        function validateAllFields(showUI = false) {
            const keysToCheck = ['firstName', 'lastName', 'taxCode', 'email', 'phone'];
            if (quoteState.customerType === 'business') {
                keysToCheck.push('vatNumber');
            }

            let allValid = true;
            keysToCheck.forEach((key) => {
                if (!validateSingleField(key, showUI)) {
                    allValid = false;
                }
            });

            const privacyOk = Boolean(inputs.privacy && inputs.privacy.checked);
            const privacyErrorEl = document.querySelector('.field-error-msg[data-error-for="privacy"]');
            if (showUI && privacyErrorEl) {
                privacyErrorEl.textContent = privacyOk ? '' : 'È necessario accettare l\'Informativa Privacy per proseguire.';
            }

            return allValid && privacyOk;
        }

        function updateSubmitButtonState() {
            if (!btnSubmitQuote) return;
            btnSubmitQuote.disabled = !validateAllFields(false);
        }

        // Binding input real-time + salvataggio debounced in sessionStorage
        const textFieldKeys = ['firstName', 'lastName', 'taxCode', 'vatNumber', 'email', 'phone'];
        textFieldKeys.forEach((key) => {
            const el = inputs[key];
            if (!el) return;

            el.addEventListener('input', () => {
                if (key === 'taxCode') {
                    el.value = el.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
                } else if (key === 'vatNumber') {
                    el.value = el.value.replace(/\D/g, '');
                }

                quoteState.customerData[key] = el.value;
                validateSingleField(key, true);
                updateSubmitButtonState();
                saveDraftDebounced();
            });

            el.addEventListener('blur', () => {
                validateSingleField(key, true);
                updateSubmitButtonState();
            });
        });

        if (inputs.privacy) {
            inputs.privacy.addEventListener('change', () => {
                quoteState.privacyAccepted = inputs.privacy.checked;
                const privacyErrorEl = document.querySelector('.field-error-msg[data-error-for="privacy"]');
                if (privacyErrorEl) {
                    privacyErrorEl.textContent = inputs.privacy.checked ? '' : 'È necessario accettare l\'Informativa Privacy per proseguire.';
                }
                updateSubmitButtonState();
                saveDraftToSession();
            });
        }

        // Gestione submit finale verso CRM
        if (activationForm) {
            activationForm.addEventListener('submit', async (e) => {
                e.preventDefault();

                if (!validateAllFields(true)) {
                    updateSubmitButtonState();
                    return;
                }

                if (formAlert) {
                    formAlert.hidden = true;
                    formAlert.textContent = '';
                    formAlert.className = 'prev-form-alert';
                }

                btnSubmitQuote.disabled = true;
                btnSubmitQuote.classList.add('is-loading');

                const payload = buildCRMPayload();

                try {
                    const result = await submitToCRM(payload);

                    // Pulizia immediata della cache temporanea dopo invio riuscito
                    clearDraftFromSession();
                    if (draftBanner) draftBanner.hidden = true;

                    showSuccessPanel(payload, result.referenceId);
                } catch (err) {
                    console.error('[Enos Preventivatore] Errore invio CRM:', err);
                    if (formAlert) {
                        formAlert.textContent = 'Si è verificato un errore durante l\'invio della richiesta. Riprova tra qualche istante.';
                        formAlert.classList.add('is-error');
                        formAlert.hidden = false;
                    }
                    btnSubmitQuote.disabled = false;
                } finally {
                    btnSubmitQuote.classList.remove('is-loading');
                }
            });
        }

        function showSuccessPanel(payload, referenceId) {
            panels.forEach((p) => {
                p.hidden = true;
                p.classList.remove('is-active');
            });

            if (progressFill) progressFill.style.width = '100%';
            stepIndicators.forEach((dot) => {
                dot.classList.remove('is-active');
                dot.classList.add('is-completed');
            });

            if (successMsgEl) {
                successMsgEl.innerHTML = `Grazie <strong>${payload.customerData.firstName} ${payload.customerData.lastName}</strong>! Abbiamo ricevuto la tua richiesta per <strong>${payload.selectedOffer.name}</strong> e ti contatteremo a breve all'indirizzo <strong>${payload.customerData.email}</strong> o al numero <strong>${payload.customerData.phone}</strong>.`;
            }

            if (successReceiptEl) {
                const suppliesText = payload.supplies.map((s) => (s === 'luce' ? 'Luce' : 'Gas')).join(' + ');
                successReceiptEl.innerHTML = `
                    <div class="receipt-item"><span>Riferimento Pratica</span><strong>${referenceId}</strong></div>
                    <div class="receipt-item"><span>Profilo</span><strong>${payload.customerType === 'business' ? 'Business (P.IVA)' : 'Consumer (Privati)'}</strong></div>
                    <div class="receipt-item"><span>Fornitura</span><strong>${suppliesText}</strong></div>
                    <div class="receipt-item"><span>Offerta Scelta</span><strong>${payload.selectedOffer.name}</strong></div>
                    <div class="receipt-item"><span>Codice Offerta</span><strong>${payload.selectedOffer.id}</strong></div>
                    <div class="receipt-item"><span>Sessione Protetta</span><strong>Bozza locale cancellata</strong></div>
                `;
            }

            if (successPanel) {
                successPanel.hidden = false;
                successPanel.classList.add('is-active');
            }
        }

        /* -----------------------------------------------------------------
           PULSANTI INDIETRO & RESET COMPLETO
           ----------------------------------------------------------------- */
        document.querySelectorAll('.prev-back-btn[data-go-step]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const targetStep = Number(btn.getAttribute('data-go-step'));
                goToStep(targetStep);
            });
        });

        function resetEntireWizard() {
            clearDraftFromSession();
            quoteState = createInitialState();

            if (draftBanner) draftBanner.hidden = true;
            if (activationForm) activationForm.reset();

            document.querySelectorAll('.prev-field-group').forEach((g) => {
                g.classList.remove('is-valid', 'is-invalid');
            });
            document.querySelectorAll('.field-error-msg').forEach((el) => {
                el.textContent = '';
            });

            syncStep1UI();
            syncStep2UI();
            goToStep(1, { save: false, scroll: true });
        }

        if (clearDraftBtn) {
            clearDraftBtn.addEventListener('click', resetEntireWizard);
        }

        if (btnNewQuote) {
            btnNewQuote.addEventListener('click', resetEntireWizard);
        }

        /* -----------------------------------------------------------------
           RIPRISTINO AUTOMATICO BOZZA DA SESSIONSTORAGE ALL'AVVIO
           ----------------------------------------------------------------- */
        function hydrateFromDraft() {
            const savedState = loadDraftFromSession();
            if (!savedState) {
                syncStep1UI();
                syncStep2UI();
                goToStep(1, { save: false, scroll: false });
                return;
            }

            // Merge difensivo dello stato salvato
            quoteState = {
                ...createInitialState(),
                ...savedState,
                selectedOffer: {
                    ...createInitialState().selectedOffer,
                    ...(savedState.selectedOffer || {})
                },
                customerData: {
                    ...createInitialState().customerData,
                    ...(savedState.customerData || {})
                }
            };

            // Popola eventuali campi di testo già compilati
            textFieldKeys.forEach((key) => {
                if (inputs[key] && quoteState.customerData[key]) {
                    inputs[key].value = quoteState.customerData[key];
                }
            });
            if (inputs.privacy) {
                inputs.privacy.checked = Boolean(quoteState.privacyAccepted);
            }

            syncStep1UI();
            syncStep2UI();

            // Mostra banner informativo solo se l'utente aveva già effettuato almeno una scelta
            const hasProgress = Boolean(quoteState.customerType || quoteState.supplies.length > 0);
            if (draftBanner && hasProgress) {
                draftBanner.hidden = false;
            }

            // Verifica coerenza dello step ripristinato
            let targetStep = Number(quoteState.currentStep) || 1;
            if (targetStep >= 2 && !quoteState.customerType) targetStep = 1;
            if (targetStep >= 3 && quoteState.supplies.length === 0) targetStep = 2;

            goToStep(targetStep, { save: false, scroll: false });
        }

        hydrateFromDraft();
    });
})();
