/* =========================================================================
   ENOS ENERGIA — MINIMAL BLOG BACKOFFICE CONTROLLER (js/admin-blog.js)
   Supporta doppia modalità trasparente:
   - API Backend (server/blog_api.py o CRM REST API): salvataggio persistente immediato
   - Static / GitHub Pages: gestione bozze in memoria + export 1-click di `blog-posts.json`
   ========================================================================= */

(function () {
    'use strict';

    const SESSION_TOKEN_KEY = 'enos_blog_admin_token';
    const DEFAULT_LOCAL_TOKEN = 'enos2026';

    let adminToken = '';
    let apiAvailable = false;
    let posts = [];
    let editingId = null;

    function getBlogApiBase() {
        const cfg = window.ENOS_CRM && window.ENOS_CRM.config;
        return cfg && cfg.endpoints && cfg.endpoints.blog
            ? `${cfg.baseUrl || ''}${cfg.endpoints.blog}`
            : '/api/v1/blog/posts';
    }

    function escapeHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    document.addEventListener('DOMContentLoaded', () => {
        const authGate = document.getElementById('admin-auth-gate');
        const adminApp = document.getElementById('admin-app');
        const loginForm = document.getElementById('admin-login-form');
        const tokenInput = document.getElementById('admin-token-input');
        const authError = document.getElementById('auth-error-msg');
        const statusBadge = document.getElementById('backend-status-badge');
        const postsListEl = document.getElementById('admin-posts-list');
        const postsCountEl = document.getElementById('posts-count');

        const editorForm = document.getElementById('post-editor-form');
        const editorHeading = document.getElementById('editor-heading');
        const editorModePill = document.getElementById('editor-mode-pill');
        const editorToast = document.getElementById('editor-toast');

        const f = {
            id: document.getElementById('edit-id'),
            title: document.getElementById('edit-title'),
            category: document.getElementById('edit-category'),
            date: document.getElementById('edit-date'),
            readTime: document.getElementById('edit-readtime'),
            image: document.getElementById('edit-image'),
            ctaUrl: document.getElementById('edit-cta-url'),
            ctaLabel: document.getElementById('edit-cta-label'),
            excerpt: document.getElementById('edit-excerpt'),
            content: document.getElementById('edit-content'),
            published: document.getElementById('edit-published'),
            featured: document.getElementById('edit-featured')
        };

        function showToast(msg, isError = false) {
            editorToast.textContent = msg;
            editorToast.classList.toggle('is-error', isError);
            editorToast.hidden = false;
            setTimeout(() => { editorToast.hidden = true; }, 4000);
        }

        function resetEditor() {
            editingId = null;
            editorForm.reset();
            f.id.value = '';
            f.date.value = new Date().toISOString().slice(0, 10);
            f.readTime.value = '4 min';
            f.ctaUrl.value = 'preventivo.html';
            f.ctaLabel.value = 'Calcola il tuo preventivo';
            f.published.checked = true;
            f.featured.checked = false;
            editorHeading.textContent = 'Nuovo Articolo';
            editorModePill.textContent = 'Creazione';
            renderList();
        }

        function loadIntoEditor(post) {
            editingId = post.id;
            f.id.value = post.id;
            f.title.value = post.title || '';
            f.category.value = post.category || 'innovazione';
            f.date.value = post.date || new Date().toISOString().slice(0, 10);
            f.readTime.value = post.readTime || '4 min';
            f.image.value = post.image || 'img/A.jpg';
            f.ctaUrl.value = post.ctaUrl || '';
            f.ctaLabel.value = post.ctaLabel || '';
            f.excerpt.value = post.excerpt || '';
            f.content.value = post.content || '';
            f.published.checked = post.published !== false;
            f.featured.checked = Boolean(post.featured);
            editorHeading.textContent = 'Modifica Articolo';
            editorModePill.textContent = 'Modifica';
            renderList();
        }

        function renderList() {
            postsCountEl.textContent = String(posts.length);
            if (posts.length === 0) {
                postsListEl.innerHTML = '<p style="color:#666;font-size:14px;">Nessun articolo presente. Crea il primo articolo a destra.</p>';
                return;
            }

            postsListEl.innerHTML = posts
                .map((post) => `
                    <div class="admin-post-item ${editingId === post.id ? 'is-editing' : ''} ${post.published === false ? 'is-draft' : ''}">
                        <div class="post-item-top">
                            <div class="post-item-badges">
                                <span class="mini-tag">${escapeHtml(post.category)}</span>
                                ${post.featured ? '<span class="mini-tag featured">★ In primo piano</span>' : ''}
                                ${post.published === false ? '<span class="mini-tag draft">Bozza</span>' : ''}
                            </div>
                            <span class="post-item-date">${escapeHtml(post.date)}</span>
                        </div>
                        <h3>${escapeHtml(post.title)}</h3>
                        <div class="post-item-actions">
                            <button type="button" class="item-btn" data-action="edit" data-id="${escapeHtml(post.id)}">Modifica</button>
                            <button type="button" class="item-btn ${post.featured ? 'is-featured-btn' : ''}" data-action="toggle-featured" data-id="${escapeHtml(post.id)}">${post.featured ? '★ In evidenza' : '☆ In evidenza'}</button>
                            <button type="button" class="item-btn" data-action="toggle-pub" data-id="${escapeHtml(post.id)}">${post.published === false ? 'Pubblica' : 'Nascondi'}</button>
                            <button type="button" class="item-btn del" data-action="delete" data-id="${escapeHtml(post.id)}">Elimina</button>
                        </div>
                    </div>
                `)
                .join('');

            postsListEl.querySelectorAll('.item-btn').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const id = btn.getAttribute('data-id');
                    const action = btn.getAttribute('data-action');
                    const target = posts.find((p) => p.id === id);
                    if (!target) return;

                    if (action === 'edit') loadIntoEditor(target);
                    if (action === 'toggle-featured') toggleFeatured(target);
                    if (action === 'toggle-pub') togglePublish(target);
                    if (action === 'delete') deletePost(target);
                });
            });
        }

        async function loadPosts() {
            const apiUrl = `${getBlogApiBase()}?all=1`;
            try {
                const res = await fetch(apiUrl, {
                    headers: { Accept: 'application/json', 'X-Admin-Token': adminToken },
                    cache: 'no-cache'
                });
                if (res.ok) {
                    const data = await res.json();
                    posts = Array.isArray(data.posts) ? data.posts : [];
                    apiAvailable = true;
                    statusBadge.textContent = 'Backend API Connesso (salvataggio live)';
                    statusBadge.className = 'status-badge is-api';
                    renderList();
                    return;
                }
            } catch (_) {
                // fallback statico
            }

            apiAvailable = false;
            statusBadge.textContent = 'Modalità Statica (usa Esporta JSON)';
            statusBadge.className = 'status-badge is-static';

            try {
                const res = await fetch(`data/blog-posts.json?v=${Date.now()}`, { cache: 'no-cache' });
                posts = res.ok ? await res.json() : [];
            } catch (_) {
                posts = [];
            }
            renderList();
        }

        async function toggleFeatured(post) {
            const nextState = !Boolean(post.featured);
            if (apiAvailable) {
                const res = await fetch(`${getBlogApiBase()}/${encodeURIComponent(post.id)}`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json', 'X-Admin-Token': adminToken },
                    body: JSON.stringify({ featured: nextState })
                });
                if (!res.ok) return showToast('Errore aggiornamento evidenza (verifica il token).', true);
                await loadPosts();
                if (editingId === post.id) f.featured.checked = nextState;
                showToast(nextState ? 'Articolo messo in evidenza (larghezza piena).' : 'Articolo rimosso da in evidenza (spostato in griglia).');
            } else {
                post.featured = nextState;
                if (editingId === post.id) f.featured.checked = nextState;
                renderList();
                showToast('Aggiornato in locale: clicca "Esporta JSON" per salvare data/blog-posts.json.');
            }
        }

        async function togglePublish(post) {
            const nextState = post.published === false;
            if (apiAvailable) {
                const res = await fetch(`${getBlogApiBase()}/${encodeURIComponent(post.id)}`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json', 'X-Admin-Token': adminToken },
                    body: JSON.stringify({ published: nextState })
                });
                if (!res.ok) return showToast('Errore aggiornamento stato (verifica il token).', true);
                await loadPosts();
                showToast(nextState ? 'Articolo pubblicato.' : 'Articolo spostato in bozza.');
            } else {
                post.published = nextState;
                renderList();
                showToast('Aggiornato in locale: clicca "Esporta JSON" per salvare il file.');
            }
        }

        async function deletePost(post) {
            if (!window.confirm(`Eliminare definitivamente "${post.title}"?`)) return;
            if (apiAvailable) {
                const res = await fetch(`${getBlogApiBase()}/${encodeURIComponent(post.id)}`, {
                    method: 'DELETE',
                    headers: { 'X-Admin-Token': adminToken }
                });
                if (!res.ok) return showToast('Errore eliminazione articolo.', true);
                if (editingId === post.id) resetEditor();
                await loadPosts();
                showToast('Articolo eliminato dal backend.');
            } else {
                posts = posts.filter((p) => p.id !== post.id);
                if (editingId === post.id) resetEditor();
                renderList();
                showToast('Eliminato in locale: clicca "Esporta JSON" per aggiornare data/blog-posts.json.');
            }
        }

        editorForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const payload = {
                title: f.title.value.trim(),
                category: f.category.value,
                date: f.date.value,
                readTime: f.readTime.value.trim() || '4 min',
                image: f.image.value,
                ctaUrl: f.ctaUrl.value.trim(),
                ctaLabel: f.ctaLabel.value.trim(),
                excerpt: f.excerpt.value.trim(),
                content: f.content.value.trim(),
                published: f.published.checked,
                featured: f.featured.checked
            };

            if (!payload.title || !payload.excerpt || !payload.content) {
                return showToast('Compila titolo, estratto e testo completo.', true);
            }

            if (apiAvailable) {
                const isEdit = Boolean(editingId);
                const url = isEdit ? `${getBlogApiBase()}/${encodeURIComponent(editingId)}` : getBlogApiBase();
                const res = await fetch(url, {
                    method: isEdit ? 'PUT' : 'POST',
                    headers: { 'Content-Type': 'application/json', 'X-Admin-Token': adminToken },
                    body: JSON.stringify(payload)
                });
                if (!res.ok) {
                    return showToast('Salvataggio rifiutato: verifica il token amministratore.', true);
                }
                await loadPosts();
                resetEditor();
                showToast(isEdit ? 'Articolo aggiornato su server!' : 'Nuovo articolo pubblicato su server!');
            } else {
                if (editingId) {
                    const idx = posts.findIndex((p) => p.id === editingId);
                    if (idx !== -1) posts[idx] = { ...posts[idx], ...payload };
                } else {
                    posts.unshift({ id: 'post-' + Date.now(), ...payload });
                }
                resetEditor();
                showToast('Salvato in anteprima: clicca "Esporta JSON" per sostituire data/blog-posts.json.');
            }
        });

        // Esporta data/blog-posts.json (per deploy statico / GitHub Pages)
        document.getElementById('btn-export-json').addEventListener('click', () => {
            const blob = new Blob([JSON.stringify(posts, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'blog-posts.json';
            a.click();
            URL.revokeObjectURL(url);
            showToast('File blog-posts.json scaricato! Sostituiscilo in data/blog-posts.json.');
        });

        document.getElementById('btn-new-post').addEventListener('click', resetEditor);
        document.getElementById('btn-reset-editor').addEventListener('click', resetEditor);
        document.getElementById('btn-logout').addEventListener('click', () => {
            sessionStorage.removeItem(SESSION_TOKEN_KEY);
            window.location.reload();
        });

        async function enterDashboard(token) {
            adminToken = token;
            sessionStorage.setItem(SESSION_TOKEN_KEY, token);
            authGate.hidden = true;
            adminApp.hidden = false;
            resetEditor();
            await loadPosts();
        }

        loginForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const entered = tokenInput.value.trim();
            if (!entered) return;

            // Se il backend Python è attivo, verifica il token lato server; altrimenti usa il default locale
            try {
                const health = await fetch('/api/v1/health');
                if (health.ok) {
                    const check = await fetch(`${getBlogApiBase()}?all=1`, { headers: { 'X-Admin-Token': entered } });
                    if (check.ok) {
                        authError.hidden = true;
                        return enterDashboard(entered);
                    }
                }
            } catch (_) {
                // modalità statica
            }

            if (entered === DEFAULT_LOCAL_TOKEN) {
                authError.hidden = true;
                return enterDashboard(entered);
            }

            authError.textContent = 'Token non valido (default locale: enos2026).';
            authError.hidden = false;
        });

        // Auto-login se già autenticato nella sessione corrente
        const savedToken = sessionStorage.getItem(SESSION_TOKEN_KEY);
        if (savedToken) {
            enterDashboard(savedToken);
        }
    });
})();
