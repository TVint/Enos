/* =========================================================================
   ENOS ENERGIA — BLOG DYNAMIC RENDERER (js/blog.js)
   Carica gli articoli dall'API backend (/api/v1/blog/posts) oppure in fallback
   dal file statico `data/blog-posts.json` (compatibile al 100% con GitHub Pages).
   ========================================================================= */

(function () {
    'use strict';

    const CATEGORY_META = {
        bolletta: { label: 'Guida alla Bolletta', badge: 'green' },
        mercato: { label: 'Mercato & Tariffe', badge: 'navy' },
        innovazione: { label: 'Innovazione & AI', badge: 'orange' },
        risparmio: { label: 'Consigli di Risparmio', badge: 'orange' }
    };

    const MONTHS_IT = [
        'Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno',
        'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'
    ];

    function formatItalianDate(isoDate) {
        if (!isoDate) return '';
        const parts = isoDate.split('-');
        if (parts.length !== 3) return isoDate;
        const year = parts[0];
        const monthIdx = Math.max(0, Math.min(11, parseInt(parts[1], 10) - 1));
        const day = parseInt(parts[2], 10);
        return `${day} ${MONTHS_IT[monthIdx]} ${year}`;
    }

    function escapeHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    async function fetchBlogPosts() {
        const cfg = window.ENOS_CRM && window.ENOS_CRM.config;
        const apiUrl = cfg && cfg.endpoints && cfg.endpoints.blog
            ? `${cfg.baseUrl || ''}${cfg.endpoints.blog}`
            : '/api/v1/blog/posts';

        // 1. Prova il backend REST API (se server/blog_api.py o CRM è attivo)
        try {
            const res = await fetch(apiUrl, { headers: { Accept: 'application/json' }, cache: 'no-cache' });
            if (res.ok) {
                const json = await res.json();
                if (Array.isArray(json.posts)) return json.posts;
                if (Array.isArray(json)) return json;
            }
        } catch (_) {
            // Fallback silenzioso su static JSON
        }

        // 2. Fallback statico (GitHub Pages / hosting statico)
        const staticRes = await fetch(`data/blog-posts.json?v=${Date.now()}`, { cache: 'no-cache' });
        if (!staticRes.ok) return [];
        const allPosts = await staticRes.json();
        return Array.isArray(allPosts) ? allPosts.filter((p) => p.published !== false) : [];
    }

    function openArticleModal(post) {
        let modal = document.getElementById('blog-reader-modal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'blog-reader-modal';
            modal.className = 'prev-modal-backdrop';
            modal.setAttribute('role', 'dialog');
            modal.setAttribute('aria-modal', 'true');
            modal.innerHTML = `
                <div class="prev-modal-dialog" style="max-width:720px;">
                    <button type="button" class="prev-modal-close" id="blog-modal-close" aria-label="Chiudi articolo">&times;</button>
                    <div id="blog-modal-content"></div>
                </div>
            `;
            document.body.appendChild(modal);

            modal.addEventListener('click', (e) => {
                if (e.target === modal || e.target.id === 'blog-modal-close') {
                    modal.hidden = true;
                }
            });
            document.addEventListener('keydown', (e) => {
                if (e.key === 'Escape' && !modal.hidden) modal.hidden = true;
            });
        }

        const meta = CATEGORY_META[post.category] || { label: post.category || 'News', badge: 'navy' };
        const paragraphs = (post.content || post.excerpt || '')
            .split(/\n+/)
            .filter(Boolean)
            .map((p) => `<p style="margin-bottom:14px;line-height:1.75;color:#2A334B;font-size:15.5px;">${escapeHtml(p)}</p>`)
            .join('');

        const ctaHtml = post.ctaUrl
            ? `<div style="margin-top:24px;"><a href="${escapeHtml(post.ctaUrl)}" ${post.ctaUrl.includes('.pdf') ? 'target="_blank" rel="noopener noreferrer"' : ''} class="btn-cta btn-solid">${escapeHtml(post.ctaLabel || 'Scopri di più')}</a></div>`
            : '';

        const bodyEl = document.getElementById('blog-modal-content');
        bodyEl.innerHTML = `
            <span class="post-cat-badge ${meta.badge}" style="margin-bottom:12px;display:inline-block;">${escapeHtml(meta.label)}</span>
            <h3 style="font-family:var(--font-heading);font-size:24px;color:var(--premium-navy);margin-bottom:10px;padding-right:34px;">${escapeHtml(post.title)}</h3>
            <div class="post-meta-row" style="margin-bottom:18px;">
                <time datetime="${escapeHtml(post.date)}">${formatItalianDate(post.date)}</time>
                <span>&bull; ${escapeHtml(post.readTime || '3 min')} di lettura</span>
            </div>
            <img src="${escapeHtml(post.image || 'img/A.jpg')}" alt="${escapeHtml(post.title)}" style="width:100%;height:240px;object-fit:cover;border-radius:16px;margin-bottom:20px;">
            <div>${paragraphs}</div>
            ${ctaHtml}
        `;
        modal.hidden = false;
    }

    document.addEventListener('DOMContentLoaded', async function () {
        const featuredSection = document.getElementById('blog-featured-container');
        const gridContainer = document.getElementById('blog-posts-grid');
        if (!featuredSection || !gridContainer) return;

        let posts = [];
        try {
            posts = await fetchBlogPosts();
        } catch (err) {
            console.warn('[Enos Blog] Impossibile caricare gli articoli:', err);
            return;
        }

        if (posts.length === 0) return;

        const featuredPosts = posts.filter((p) => Boolean(p.featured));
        const gridPosts = posts.filter((p) => !p.featured);

        // Render Featured Posts (0 -> nascosto e tutti in griglia; 1+ -> impilati a larghezza piena)
        if (featuredPosts.length === 0) {
            featuredSection.innerHTML = '';
            featuredSection.hidden = true;
        } else {
            featuredSection.hidden = false;
            featuredSection.innerHTML = featuredPosts
                .map((featured) => {
                    const fMeta = CATEGORY_META[featured.category] || { label: featured.category || 'News', badge: 'orange' };
                    return `
                        <article class="blog-featured-card" data-blog-category="${escapeHtml(featured.category)}">
                            <div class="featured-img-col">
                                <img src="${escapeHtml(featured.image || 'img/A.jpg')}" alt="${escapeHtml(featured.title)}" loading="lazy">
                                <span class="featured-ribbon">IN PRIMO PIANO</span>
                            </div>
                            <div class="featured-content-col">
                                <div class="post-meta-row">
                                    <span class="post-cat-badge ${fMeta.badge}">${escapeHtml(fMeta.label)}</span>
                                    <time datetime="${escapeHtml(featured.date)}">${formatItalianDate(featured.date)}</time>
                                    <span>&bull; ${escapeHtml(featured.readTime || '4 min')} di lettura</span>
                                </div>
                                <h2>${escapeHtml(featured.title)}</h2>
                                <p>${escapeHtml(featured.excerpt)}</p>
                                <div class="featured-footer" style="display:flex;gap:12px;flex-wrap:wrap;">
                                    <button type="button" class="btn-cta btn-solid" data-read-post="${escapeHtml(featured.id)}">Leggi articolo</button>
                                    ${featured.ctaUrl ? `<a href="${escapeHtml(featured.ctaUrl)}" class="btn-cta btn-outline-dark">${escapeHtml(featured.ctaLabel || 'Scopri di più')}</a>` : ''}
                                </div>
                            </div>
                        </article>
                    `;
                })
                .join('');
        }

        // Render Grid Posts (tutti quelli non in evidenza)
        gridContainer.innerHTML = gridPosts
            .map((post) => {
                const meta = CATEGORY_META[post.category] || { label: post.category || 'News', badge: 'navy' };
                return `
                    <article class="blog-post-card reveal-item is-visible" data-blog-category="${escapeHtml(post.category)}">
                        <div class="post-card-image">
                            <img src="${escapeHtml(post.image || 'img/B.jpg')}" alt="${escapeHtml(post.title)}" loading="lazy">
                            <span class="post-cat-badge ${meta.badge}">${escapeHtml(meta.label)}</span>
                        </div>
                        <div class="post-card-body">
                            <div class="post-meta-row">
                                <time datetime="${escapeHtml(post.date)}">${formatItalianDate(post.date)}</time>
                                <span>&bull; ${escapeHtml(post.readTime || '4 min')}</span>
                            </div>
                            <h3>${escapeHtml(post.title)}</h3>
                            <p>${escapeHtml(post.excerpt)}</p>
                            <button type="button" class="post-read-link" data-read-post="${escapeHtml(post.id)}" style="background:none;border:none;padding:0;cursor:pointer;">
                                <span>Leggi articolo completo</span>
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>
                            </button>
                        </div>
                    </article>
                `;
            })
            .join('');

        // Collega i pulsanti "Leggi articolo" al modale
        document.querySelectorAll('[data-read-post]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const id = btn.getAttribute('data-read-post');
                const target = posts.find((p) => p.id === id);
                if (target) openArticleModal(target);
            });
        });

        // Collega i filtri categoria sia agli articoli in evidenza sia a quelli in griglia
        const pills = document.querySelectorAll('.blog-cat-pill');
        pills.forEach((pill) => {
            pill.addEventListener('click', () => {
                const filter = pill.getAttribute('data-blog-filter') || 'all';
                pills.forEach((p) => p.classList.remove('active'));
                pill.classList.add('active');

                const allCards = document.querySelectorAll('#blog-featured-container .blog-featured-card, #blog-posts-grid .blog-post-card');
                allCards.forEach((card) => {
                    const cat = card.getAttribute('data-blog-category');
                    card.style.display = filter === 'all' || cat === filter ? '' : 'none';
                });

                if (featuredPosts.length > 0) {
                    const visibleFeatured = featuredSection.querySelectorAll('.blog-featured-card:not([style*="display: none"])').length;
                    featuredSection.hidden = visibleFeatured === 0;
                }
            });
        });
    });
})();
