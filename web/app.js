'use strict';

const API_BASE = 'https://api.opendota.com/api';
const STEAM_CDN = 'https://cdn.cloudflare.steamstatic.com';
const REQUEST_TIMEOUT_MS = 25_000;
const MAX_RENDERED_HEROES = 200;
const roles = ['Carry · Pos 1', 'Mid · Pos 2', 'Offlane · Pos 3', 'Soft support · Pos 4', 'Hard support · Pos 5'];
const allowedAvatarHosts = new Set(['avatars.steamstatic.com', 'community.akamai.steamstatic.com', 'steamcdn-a.akamaihd.net']);

const state = {
    heroes: [], rank: 'all', selectedHeroId: null,
    draft: { radiant: Array(5).fill(null), dire: Array(5).fill(null) },
    buildDraft: { myHero: null, enemies: Array(5).fill(null) },
    buildSelectedHeroId: null
};

const refs = {};

window.addEventListener('DOMContentLoaded', initialise);

function initialise() {
    Object.assign(refs, {
        radiantSlots: document.getElementById('radiant-slots'),
        direSlots: document.getElementById('dire-slots'),
        heroGrid: document.getElementById('hero-grid'),
        search: document.getElementById('search'),
        rankFilter: document.getElementById('rank-filter'),
        status: document.getElementById('status-text'),
        suggestions: document.getElementById('oracle-suggestions'),
        suggestionCards: document.getElementById('oracle-cards'),
        suggestionsSide: document.getElementById('suggestions-side'),
        selectionBar: document.getElementById('selection-bar'),
        selectedHeroName: document.getElementById('selected-hero-name'),
        clearSelection: document.getElementById('clear-selection'),
        resetButton: document.getElementById('reset-button'),
        scanButton: document.getElementById('scan-button'),
        counterRadiant: document.getElementById('counter-radiant'),
        counterDire: document.getElementById('counter-dire'),
        playerForm: document.getElementById('player-form'),
        playerId: document.getElementById('player-id'),
        playerStatus: document.getElementById('player-status'),
        profileButton: document.getElementById('profile-button'),
        playerProfile: document.getElementById('player-profile'),
        playerAvatar: document.getElementById('p-avatar'),
        playerName: document.getElementById('p-name'),
        playerMmr: document.getElementById('p-mmr'),
        playerWinrate: document.getElementById('p-winrate'),
        playerMatches: document.getElementById('p-matches'),
        signatureList: document.getElementById('signature-list'),
        
        buildMyHero: document.getElementById('build-my-hero'),
        buildEnemySlots: document.getElementById('build-enemy-slots'),
        generateBuildBtn: document.getElementById('generate-build-btn'),
        buildStatusText: document.getElementById('build-status-text'),
        buildSearch: document.getElementById('build-search'),
        buildHeroGrid: document.getElementById('build-hero-grid'),
        buildSelectionBar: document.getElementById('build-selection-bar'),
        buildSelectedHeroName: document.getElementById('build-selected-hero-name'),
        buildClearSelection: document.getElementById('build-clear-selection')
    });

    document.querySelectorAll('.tab-trigger').forEach(trigger => {
        trigger.addEventListener('click', () => {
            document.querySelectorAll('.tab-trigger').forEach(t => t.classList.remove('active'));
            document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
            trigger.classList.add('active');
            if (document.getElementById(trigger.dataset.tab)) {
                document.getElementById(trigger.dataset.tab).classList.add('active');
            }
        });
    });

    if (refs.search) refs.search.addEventListener('input', debounce(renderHeroGrid, 100));
    if (refs.rankFilter) refs.rankFilter.addEventListener('change', () => { state.rank = refs.rankFilter.value; renderAll(); });
    if (refs.clearSelection) refs.clearSelection.addEventListener('click', () => { state.selectedHeroId = null; renderAll(); });
    if (refs.resetButton) refs.resetButton.addEventListener('click', resetDraft);
    if (refs.counterRadiant) refs.counterRadiant.addEventListener('click', () => suggestCounters('radiant'));
    if (refs.counterDire) refs.counterDire.addEventListener('click', () => suggestCounters('dire'));
    if (refs.scanButton) refs.scanButton.addEventListener('click', scanDotaScreen);
    if (refs.playerForm) refs.playerForm.addEventListener('submit', fetchPlayerStats);

    if (refs.generateBuildBtn) refs.generateBuildBtn.addEventListener('click', generateAdaptiveBuild);
    if (refs.buildSearch) refs.buildSearch.addEventListener('input', debounce(renderBuildHeroGrid, 100));
    if (refs.buildClearSelection) refs.buildClearSelection.addEventListener('click', () => {
        state.buildSelectedHeroId = null;
        renderBuildSelection();
        renderBuildHeroGrid();
    });

    if (refs.buildMyHero) {
        refs.buildMyHero.addEventListener('dragover', e => e.preventDefault());
        refs.buildMyHero.addEventListener('drop', e => {
            e.preventDefault();
            const heroId = toHeroId(e.dataTransfer.getData('text/plain'));
            if (heroId) { state.buildDraft.myHero = getHero(heroId); renderBuildSlots(); }
        });
        refs.buildMyHero.addEventListener('click', () => {
            if (state.buildDraft.myHero) {
                state.buildDraft.myHero = null;
                renderBuildSlots();
            } else if (state.buildSelectedHeroId) {
                state.buildDraft.myHero = getHero(state.buildSelectedHeroId);
                state.buildSelectedHeroId = null;
                renderBuildSelection(); renderBuildHeroGrid(); renderBuildSlots();
            }
        });
    }

    renderDraft();
    fetchHeroes();
}

async function fetchHeroes() {
    setStatus('Синхронизация реестра героев…');
    try {
        const payload = await fetchJson(`${API_BASE}/heroStats`);
        if (!Array.isArray(payload)) throw new Error('Неверный ответ API.');
        state.heroes = payload.map(normaliseHero).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
        setStatus(`Реестр готов: ${state.heroes.length} героев.`, 'success');
        renderAll();
        if (refs.buildHeroGrid) renderBuildHeroGrid(); 
        if (refs.buildMyHero) renderBuildSlots();
    } catch (error) {
        setStatus('Ошибка загрузки героев.', 'error');
    }
}

function normaliseHero(value) {
    if (!value || typeof value !== 'object') return null;
    const id = toHeroId(value.id);
    const name = sanitiseText(value.localized_name, 48);
    if (!id || !name) return null;
    const hero = { id, name, img: steamImageUrl(value.img), icon: steamImageUrl(value.icon), ranks: {}, proPick: boundedNumber(value.pro_pick), proWin: boundedNumber(value.pro_win) };
    for (let rank = 1; rank <= 8; rank += 1) { hero.ranks[rank] = { pick: boundedNumber(value[`${rank}_pick`]), win: boundedNumber(value[`${rank}_win`]) }; }
    return hero;
}

function renderAll() { renderDraft(); renderSelection(); renderHeroGrid(); }

function renderDraft() {
    renderTeamSlots('radiant', refs.radiantSlots);
    renderTeamSlots('dire', refs.direSlots);
}

function renderTeamSlots(side, container) {
    container.replaceChildren();
    state.draft[side].forEach((hero, index) => container.append(createSlot(side, index, hero)));
}

function createSlot(side, index, hero) {
    const slot = makeElement('button', 'draft-slot');
    slot.type = 'button';
    
    slot.addEventListener('dragover', (e) => e.preventDefault());
    slot.addEventListener('drop', (e) => {
        e.preventDefault();
        const heroId = toHeroId(e.dataTransfer.getData('text/plain'));
        if (heroId) {
            const droppedHero = getHero(heroId);
            if (droppedHero && !isHeroUsed(droppedHero.id)) {
                state.draft[side][index] = droppedHero;
                state.selectedHeroId = null;
                hideSuggestions();
                renderAll();
            }
        }
    });

    slot.addEventListener('click', () => {
        if (hero) { 
            state.draft[side][index] = null; 
            hideSuggestions(); 
            renderAll(); 
        } else if (state.selectedHeroId) {
            const sh = getHero(state.selectedHeroId);
            if (sh && !isHeroUsed(sh.id)) { 
                state.draft[side][index] = sh; 
                state.selectedHeroId = null; 
                hideSuggestions(); 
                renderAll(); 
            }
        }
    });

    const role = roles[index];
    if (!hero) {
        const copy = makeElement('span', 'slot-copy');
        copy.append(makeElement('span', 'slot-role', role), makeElement('span', 'slot-placeholder', 'Слот пуст'));
        slot.append(copy);
        return slot;
    }
    
    slot.classList.add('is-occupied');
    const media = makeElement('span', 'slot-media');
    media.append(createHeroImage(hero.icon, hero.name));
    const copy = makeElement('span', 'slot-copy');
    copy.append(makeElement('span', 'slot-role', role), makeElement('span', 'slot-name', hero.name));
    const winrate = calculateWinrate(hero);
    slot.append(media, copy, makeElement('span', `slot-winrate ${winrate.value >= 50 ? 'is-win' : 'is-loss'}`, `${winrate.label}%`));
    return slot;
}

function renderSelection() {
    const hero = getHero(state.selectedHeroId);
    if (refs.selectionBar) refs.selectionBar.hidden = !hero;
    if (hero && refs.selectedHeroName) refs.selectedHeroName.textContent = hero.name;
}

function renderHeroGrid() {
    if (!refs.heroGrid) return;
    refs.heroGrid.replaceChildren();
    const query = sanitiseText(refs.search.value, 64).toLocaleLowerCase('ru');
    const heroes = state.heroes.filter(h => !query || h.name.toLocaleLowerCase('ru').includes(query)).slice(0, MAX_RENDERED_HEROES);
    
    heroes.forEach(h => {
        const card = makeElement('button', 'hero-card');
        const used = isHeroUsed(h.id);
        card.disabled = used;
        
        card.draggable = !used;
        card.addEventListener('dragstart', (event) => {
            event.dataTransfer.effectAllowed = 'copy';
            event.dataTransfer.setData('text/plain', String(h.id));
        });

        if (state.selectedHeroId === h.id) card.classList.add('is-selected');
        
        card.addEventListener('click', () => { 
            if(!used) {
                state.selectedHeroId = (state.selectedHeroId === h.id) ? null : h.id; 
                renderAll(); 
            }
        });
        
        card.append(createHeroImage(h.img, h.name));
        card.append(makeElement('span', 'hero-card-name', h.name));
        const wr = calculateWinrate(h);
        card.append(makeElement('span', `hero-card-rate ${wr.value >= 50 ? 'is-win' : 'is-loss'}`, `${wr.label}%`));
        refs.heroGrid.append(card);
    });
}

function calculateWinrate(hero) {
    let p = 0, w = 0;
    if (state.rank === 'all') { for (let r = 1; r <= 8; r++) { p += hero.ranks[r].pick; w += hero.ranks[r].win; } }
    else if (state.rank === 'pro') { p = hero.proPick; w = hero.proWin; }
    else { const r = Number(state.rank); if (hero.ranks[r]) { p = hero.ranks[r].pick; w = hero.ranks[r].win; } }
    const val = p > 0 ? (w / p) * 100 : 0;
    return { value: val, label: val.toFixed(1) };
}

async function suggestCounters(enemySide) {
    const enemies = state.draft[enemySide].filter(Boolean);
    if (enemies.length === 0) { setStatus('Добавьте врагов для расчета контрпиков!', 'warning'); return; }
    const button = enemySide === 'radiant' ? refs.counterRadiant : refs.counterDire;
    setButtonLoading(button, true); setStatus('Анализ базы данных матчапов…');

    try {
        const matchupLists = [];
        for (const enemy of enemies) {
            const payload = await window.eel.get_matchups(enemy.id)();
            if (Array.isArray(payload)) matchupLists.push(payload);
        }
        const candidates = aggregateCounters(matchupLists);
        renderSuggestions(candidates.slice(0, 5), enemySide);
        setStatus(candidates.length ? 'Контрпики рассчитаны.' : 'Недостаточно статистики.', candidates.length ? 'success' : 'warning');
    } catch {
        setStatus('Ошибка вызова локального сервера.', 'error');
    } finally { setButtonLoading(button, false); }
}

function aggregateCounters(matchupLists) {
    const stats = new Map();
    matchupLists.forEach(list => {
        list.forEach(m => {
            const id = toHeroId(m?.hero_id);
            const games = boundedNumber(m?.games_played);
            const enemyWins = Math.min(games, boundedNumber(m?.wins));
            if (!id || games === 0 || !getHero(id) || isHeroUsed(id)) return;
            const cur = stats.get(id) || { id, games: 0, enemyWins: 0 };
            cur.games += games; cur.enemyWins += enemyWins;
            stats.set(id, cur);
        });
    });

    const all = [...stats.values()].map(c => ({ id: c.id, games: c.games, winrate: (c.games - c.enemyWins) / c.games }));
    let filtered = all.filter(c => c.games >= 50);
    if (filtered.length === 0) filtered = all.filter(c => c.winrate > 0.5); 
    return filtered.sort((a, b) => b.winrate - a.winrate);
}

function renderSuggestions(candidates, side) {
    refs.suggestionCards.replaceChildren(); refs.suggestions.hidden = false;
    refs.suggestionsSide.textContent = `против ${side === 'radiant' ? 'Radiant' : 'Dire'}`;
    if (!candidates.length) { refs.suggestionCards.append(makeElement('p', '', 'Нет подходящих героев.')); return; }

    candidates.forEach(c => {
        const h = getHero(c.id); if (!h) return;
        const card = makeElement('button', 'suggestion-card');
        card.addEventListener('click', () => { state.selectedHeroId = h.id; renderAll(); });
        card.append(createHeroImage(h.img, h.name));
        card.append(makeElement('strong', '', h.name));
        
        const percent = c.winrate * 100;
        let tier = 'B-Тир'; 
        if (percent >= 55) tier = '⭐ S-Тир';
        else if (percent >= 52) tier = '🔥 A-Тир';
        
        card.append(makeElement('span', '', `${percent.toFixed(1)}% [${tier}]`));
        refs.suggestionCards.append(card);
    });
}

function hideSuggestions() { if (refs.suggestions) refs.suggestions.hidden = true; }

async function scanDotaScreen() {
    setButtonLoading(refs.scanButton, true); setStatus('Запуск OpenCV сканера…');
    try {
        const response = await window.eel.scan_dota_screen()();
        if (!Array.isArray(response)) throw new Error();
        let added = 0;
        for (const rid of response.slice(0, 5)) {
            const h = getHero(toHeroId(rid));
            const slot = state.draft.dire.indexOf(null);
            if (!h || slot === -1 || isHeroUsed(h.id)) continue;
            state.draft.dire[slot] = h; added++;
        }
        renderAll();
        if (added > 0) { setStatus(`Успешно добавлено врагов: ${added}`, 'success'); await suggestCounters('dire'); }
        else setStatus('Новых героев на экране не обнаружено.', 'warning');
    } catch { setStatus('Ошибка связи со сканером экрана.', 'error'); }
    finally { setButtonLoading(refs.scanButton, false); }
}

async function fetchPlayerStats(event) {
    event.preventDefault();
    const id = normalisePlayerIdentifier(refs.playerId.value);
    if (!id) { setInlineStatus(refs.playerStatus, 'Неверный формат ID.', 'error'); return; }
    setButtonLoading(refs.profileButton, true); setInlineStatus(refs.playerStatus, 'Анализ логов игрока…');

    try {
        const res = await window.eel.get_player_stats(id)();
        if (!res) throw new Error();
        
        refs.playerName.textContent = res.personaname ?? 'Игрок';
        refs.playerMmr.textContent = res.mmr_estimate?.estimate ? res.mmr_estimate.estimate.toLocaleString() : 'Скрыт';
        
        const m = boundedNumber(res.matches);
        const w = boundedNumber(res.wins);
        refs.playerWinrate.textContent = m > 0 ? `${((w / m) * 100).toFixed(1)}%` : '—';
        refs.playerMatches.textContent = m > 0 ? `${w} Поб / ${m - w} Пор` : '—';
        
        refs.playerAvatar.src = safeAvatarUrl(res.avatarfull) ?? '';
        
        refs.signatureList.replaceChildren();
        if (Array.isArray(res.top_heroes) && res.top_heroes.length > 0) {
            res.top_heroes.forEach(th => {
                const h = getHero(toHeroId(th.hero_id));
                if (!h) return;
                const hcard = makeElement('div', 'signature-hero-card', '');
                hcard.style.cssText = "background:var(--surface-raised); padding:12px; border-radius:10px; border:1px solid var(--line); text-align:center;";
                
                const himg = createHeroImage(h.img, h.name);
                himg.style.cssText = "width:100%; border-radius:6px; margin-bottom:8px;";
                const hname = makeElement('div', '', h.name);
                hname.style.cssText = "font-weight:700; font-size:0.85rem; margin-bottom:4px;";
                
                const tgames = boundedNumber(th.games);
                const twins = boundedNumber(th.win);
                const twr = tgames > 0 ? ((twins / tgames) * 100).toFixed(1) : 0;
                
                const hstats = makeElement('div', 'is-win', `${twr}% винрейт`);
                hstats.style.fontSize = "0.75rem";
                const hcount = makeElement('div', '', `${tgames} игр всего`);
                hcount.style.cssText = "font-size:0.7rem; color:var(--text-dim); margin-top:2px;";
                const rankEl = document.getElementById('p-rank');
        if (rankEl) rankEl.textContent = getRankName(res.rank_tier, res.leaderboard_rank);
                hcard.append(himg, hname, hstats, hcount);
                refs.signatureList.append(hcard);
            });
        } else {
            refs.signatureList.append(makeElement('p', '', 'Доступ к истории матчей скрыт в настройках Dota 2.'));
        }

        refs.playerProfile.style.display = 'block';
        setInlineStatus(refs.playerStatus, 'Профиль успешно обновлен.', 'success');
    } catch {
        setInlineStatus(refs.playerStatus, 'Профиль не найден или скрыт настройками приватности.', 'error');
    } finally { setButtonLoading(refs.profileButton, false); }
}

function renderBuildHeroGrid() {
    if (!refs.buildHeroGrid) return;
    refs.buildHeroGrid.replaceChildren();
    const query = sanitiseText(refs.buildSearch.value, 64).toLocaleLowerCase('ru');
    const heroes = state.heroes.filter(h => !query || h.name.toLocaleLowerCase('ru').includes(query));
    
    heroes.forEach(h => {
        const card = makeElement('button', 'hero-card');
        const selected = state.buildSelectedHeroId === h.id;
        if (selected) card.classList.add('is-selected');
        
        card.addEventListener('click', () => { 
            state.buildSelectedHeroId = selected ? null : h.id; 
            renderBuildSelection(); 
            renderBuildHeroGrid(); 
        });
        
        card.draggable = true;
        card.addEventListener('dragstart', (event) => {
            event.dataTransfer.effectAllowed = 'copy';
            event.dataTransfer.setData('text/plain', String(h.id));
        });

        card.append(createHeroImage(h.img, h.name));
        card.append(makeElement('span', 'hero-card-name', h.name));
        refs.buildHeroGrid.append(card);
    });
}

function renderBuildSelection() {
    if (!refs.buildSelectionBar) return;
    const hero = getHero(state.buildSelectedHeroId);
    refs.buildSelectionBar.hidden = !hero;
    if (hero) refs.buildSelectedHeroName.textContent = hero.name;
}

function renderBuildSlots() {
    if (!refs.buildMyHero || !refs.buildEnemySlots) return;

    if (state.buildDraft.myHero) {
        refs.buildMyHero.classList.add('is-occupied');
        refs.buildMyHero.replaceChildren(createHeroImage(state.buildDraft.myHero.icon, state.buildDraft.myHero.name));
    } else {
        refs.buildMyHero.classList.remove('is-occupied');
        refs.buildMyHero.innerHTML = '<span class="slot-copy"><span class="slot-placeholder">Перетащите героя</span></span>';
    }

    refs.buildEnemySlots.replaceChildren();
    for (let i = 0; i < 5; i++) {
        const slot = makeElement('div', 'draft-slot');
        slot.style.width = '60px'; slot.style.height = '60px';
        slot.style.cursor = 'pointer';
        const hero = state.buildDraft.enemies[i];
        
        slot.addEventListener('dragover', e => e.preventDefault());
        slot.addEventListener('drop', e => {
            e.preventDefault();
            const heroId = toHeroId(e.dataTransfer.getData('text/plain'));
            if (heroId && heroId !== state.buildDraft.myHero?.id) {
                state.buildDraft.enemies[i] = getHero(heroId);
                renderBuildSlots();
            }
        });
        slot.addEventListener('click', () => {
            if (hero) {
                state.buildDraft.enemies[i] = null;
                renderBuildSlots();
            } else if (state.buildSelectedHeroId) {
                const sh = getHero(state.buildSelectedHeroId);
                if (sh && sh.id !== state.buildDraft.myHero?.id) {
                    state.buildDraft.enemies[i] = sh;
                    state.buildSelectedHeroId = null;
                    renderBuildSelection(); renderBuildHeroGrid(); renderBuildSlots();
                }
            }
        });

        if (hero) {
            slot.classList.add('is-occupied');
            slot.append(createHeroImage(hero.icon, hero.name));
        } else {
            slot.classList.remove('is-occupied');
            slot.append(makeElement('span', 'slot-placeholder', '+'));
        }
        refs.buildEnemySlots.append(slot);
    }
}

async function generateAdaptiveBuild() {
    if (!state.buildDraft.myHero) {
        setInlineStatus(refs.buildStatusText, 'Выберите своего героя для генерации сборки.', 'warning');
        return;
    }

    setButtonLoading(refs.generateBuildBtn, true);
    setInlineStatus(refs.buildStatusText, 'Анализируем базу данных и синергии матчапа...', 'info');

    try {
        const enemyIds = state.buildDraft.enemies.filter(Boolean).map(h => h.id);
        const buildData = await window.eel.generate_item_build(state.buildDraft.myHero.id, enemyIds)();

        if (!buildData) throw new Error();

        document.getElementById('build-result-container').style.display = 'block';
        
        const renderItemCards = (containerId, items) => {
            const container = document.getElementById(containerId);
            container.replaceChildren();
            items.forEach(itemName => {
                const img = document.createElement('img');
                img.src = `https://cdn.cloudflare.steamstatic.com/apps/dota2/images/items/${itemName.replace('recipe_', '')}_lg.png`;
                img.className = 'item-icon';
                img.title = itemName.replace(/_/g, ' ');
                img.onerror = () => img.style.display = 'none';
                container.append(img);
            });
        };

        renderItemCards('build-stage-early', buildData.early || []);
        renderItemCards('build-stage-mid', buildData.mid || []);
        renderItemCards('build-stage-late', buildData.late || []);
        renderItemCards('build-stage-extensions', buildData.extensions || []);

        const sitContainer = document.getElementById('build-stage-situational');
        sitContainer.replaceChildren();
        buildData.situational.forEach(sit => {
            const row = makeElement('div', '');
            row.style.display = 'flex'; row.style.alignItems = 'center'; row.style.gap = '15px';
            
            const img = document.createElement('img');
            img.src = `https://cdn.cloudflare.steamstatic.com/apps/dota2/images/items/${sit.item}_lg.png`;
            img.style.width = '50px'; img.style.borderRadius = '5px';
            
            const text = makeElement('span', '', sit.reason);
            text.style.color = '#e2e8f0'; text.style.fontSize = '0.9rem';
            
            row.append(img, text);
            sitContainer.append(row);
        });

        setInlineStatus(refs.buildStatusText, 'Сборка успешно сгенерирована.', 'success');
    } catch (error) {
        setInlineStatus(refs.buildStatusText, 'Ошибка серверов статистики.', 'error');
    } finally {
        setButtonLoading(refs.generateBuildBtn, false);
    }
}

function resetDraft() {
    if (!window.confirm('Сбросить всех выбранных героев?')) return;
    state.draft = { radiant: Array(5).fill(null), dire: Array(5).fill(null) };
    state.selectedHeroId = null;
    if (refs.search) refs.search.value = '';
    hideSuggestions();
    setStatus('Драфт очищен.', 'success');
    renderAll();
}

async function fetchJson(url) {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
        const response = await fetch(url, { method: 'GET', signal: controller.signal });
        if (!response.ok) throw new Error();
        return response.json();
    } finally {
        window.clearTimeout(timeout);
    }
}

function normalisePlayerIdentifier(v) {
    const s = sanitiseText(v, 128); if (/^\d{1,20}$/.test(s)) return s;
    return /^https:\/\/steamcommunity\.com\/profiles\/\d{17}\/?$/i.test(s) ? s : null;
}
function safeAvatarUrl(v) { if (typeof v !== 'string') return null; try { const u = new URL(v); return u.protocol === 'https:' && allowedAvatarHosts.has(u.hostname) ? u.href : null; } catch { return null; } }
function steamImageUrl(p) { if (typeof p !== 'string') return null; const c = p.trim().split('?')[0]; return /^\/apps\/dota2\/images\/[A-Za-z0-9_./-]+\.(?:png|jpe?g|webp)$/i.test(c) ? `${STEAM_CDN}${c}` : null; }
function getHero(id) { return state.heroes.find(h => h.id === id) || null; }
function isHeroUsed(id) { return [...state.draft.radiant, ...state.draft.dire].some(h => h?.id === id); }
function toHeroId(v) { const id = Number(v); return Number.isSafeInteger(id) && id > 0 ? id : null; }
function boundedNumber(v) { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0; }
function sanitiseText(v, m) { return String(v ?? '').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, m); }
function makeElement(t, c = '', txt = null) { const e = document.createElement(t); if (c) e.className = c; if (txt !== null) e.textContent = txt; return e; }
function createHeroImage(src, alt) { const i = document.createElement('img'); i.alt = alt; if (src) i.src = src; return i; }
function setStatus(m, k = 'info') { setInlineStatus(refs.status, m, k); }
function setInlineStatus(e, m, k = 'info') { e.textContent = m; e.dataset.kind = k; }
function setButtonLoading(b, l) { b.disabled = l; b.classList.toggle('is-loading', l); }
function debounce(cb, w) { let t; return (...args) => { clearTimeout(t); t = setTimeout(() => cb(...args), w); }; }
function getRankName(tier, leaderboard) {
    if (!tier) return 'Скрыт / Нет калибровки';
    if (tier === 80) return leaderboard ? `Immortal (Топ ${leaderboard})` : 'Immortal (Титан)';
    
    const badge = Math.floor(tier / 10);
    const stars = tier % 10;
    const names = {
        1: 'Рекрут', 2: 'Страж', 3: 'Рыцарь',
        4: 'Герой', 5: 'Легенда', 6: 'Властелин', 7: 'Божество'
    };
    return names[badge] ? `${names[badge]} ${stars}` : 'Неизвестно';
}

// ==========================================
// ЛОГИКА ДЛЯ МЕТЫ И НОВОСТЕЙ (ФИНАЛЬНЫЙ МОНОЛИТ)
// ==========================================
// --- 1. МЕТА ГЕРОЕВ (УМНЫЙ КАЛЬКУЛЯТОР ВИНРЕЙТОВ) ---
const metaGrid = document.getElementById('meta-grid');

async function fetchAndRenderMeta() {
    if (!metaGrid) return; 

    metaGrid.innerHTML = '<p class="inline-status">Собираю глобальную статистику матчей...</p>';
    
    try {
        const response = await fetch('https://api.opendota.com/api/heroStats');
        const heroes = await response.json();
        
        if (!heroes || heroes.length === 0) {
            metaGrid.innerHTML = '<p class="inline-status" data-kind="error">Данные не пришли.</p>';
            return;
        }

        // 1. УМНЫЙ РАСЧЕТ ВИНРЕЙТА
        heroes.forEach(h => {
            // Пытаемся взять хай-ММР (Титаны [8] + Божества [7])
            let picks = (h['8_pick'] || 0) + (h['7_pick'] || 0);
            let wins = (h['8_win'] || 0) + (h['7_win'] || 0);
            
            // Защита от багов OpenDota: если хай-ММР стата пустая, берем ВСЕ ранги (от 1 до 8)
            if (picks < 100) {
                picks = 0; 
                wins = 0;
                for (let i = 1; i <= 8; i++) {
                    picks += (h[`${i}_pick`] || 0);
                    wins += (h[`${i}_win`] || 0);
                }
            }

            h.real_wr = picks > 0 ? (wins / picks) * 100 : 0;
            h.display_picks = picks;
        });

        // 2. Сортируем от лучших к худшим по реальному винрейту
        const sortedHeroes = heroes.sort((a, b) => b.real_wr - a.real_wr); 

        metaGrid.innerHTML = '';
        sortedHeroes.forEach((h, index) => {
            const card = document.createElement('div');
            card.className = 'hero-card';
            
            const borderColor = index < 3 ? '#fbbf24' : 'var(--line)'; 
            const wrColor = h.real_wr >= 50 ? '#10b981' : '#ef4444'; 
            
            card.style = `background: rgba(0,0,0,0.2); border: 1px solid ${borderColor}; border-radius: 8px; padding: 10px; display: flex; flex-direction: column; align-items: center; position: relative;`;
            
            // Форматируем число пиков для красоты (например, 15000 -> 15.0k)
            const formatPicks = h.display_picks > 1000 ? (h.display_picks / 1000).toFixed(1) + 'k' : h.display_picks;

            card.innerHTML = `
                <div style="position: absolute; top: -10px; left: -10px; background: ${borderColor}; color: #11111b; font-weight: 900; font-size: 0.75rem; padding: 4px 8px; border-radius: 6px; box-shadow: 0 4px 10px rgba(0,0,0,0.5);">#${index + 1}</div>
                <img src="https://cdn.cloudflare.steamstatic.com${h.img}" style="width: 100%; border-radius: 6px; margin-bottom: 8px; box-shadow: 0 2px 8px rgba(0,0,0,0.5);">
                <div style="font-size: 0.85rem; font-weight: bold; color: #fff; text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; width: 100%;">${h.localized_name}</div>
                <div style="font-size: 1.05rem; font-weight: 900; color: ${wrColor}; margin-top: 4px;">${h.real_wr.toFixed(1)}%</div>
                <div style="font-size: 0.65rem; color: var(--text-dim); margin-top: 4px; text-transform: uppercase; font-weight: 600;">Пиков: ${formatPicks}</div>
            `;
            metaGrid.appendChild(card);
        });
    } catch(err) {
        console.error("Ошибка API:", err);
        metaGrid.innerHTML = '<p class="inline-status" data-kind="error">Ошибка подключения к серверам.</p>';
    }
}

const metaTabTrigger = document.querySelector('[data-tab="pane-meta"]');
if (metaTabTrigger) {
    metaTabTrigger.addEventListener('click', fetchAndRenderMeta);
}
// --- 2. НОВОСТИ И ПАРСЕР ---
const newsContainer = document.getElementById('news-container');
const newsTabBtn = document.querySelector('[data-tab="pane-news"]'); 
let currentNewsData = [];

async function fetchAndRenderNews() {
    if (currentNewsData.length > 0) return; 
    if (!newsContainer) return;

    newsContainer.innerHTML = '<p class="inline-status">Связываюсь с серверами Valve...</p>';
    currentNewsData = await eel.get_dota_news()();
    
    if (!currentNewsData || currentNewsData.length === 0) {
        newsContainer.innerHTML = '<p class="inline-status" data-kind="error">Ошибка загрузки новостей.</p>';
        return;
    }

    newsContainer.innerHTML = '';
    currentNewsData.forEach(item => {
        const date = new Date(item.date * 1000).toLocaleDateString('ru-RU');
        
        let cleanContent = item.contents
            .replace(/{STEAM_CLAN_(LOC_)?IMAGE}\/?[^\s"'>]*\.(png|jpg|jpeg|gif)/gis, '') 
            .replace(/<img[^>]*>/gis, '') 
            .replace(/(<([^>]+)>|\[.*?\])/ig, ' ') 
            .substring(0, 200) + '...'; 
        
        const newsItem = document.createElement('div');
        newsItem.style = 'background: rgba(0,0,0,0.2); border: 1px solid var(--line); padding: 20px; border-radius: 12px;';
        newsItem.innerHTML = `
            <div style="color: var(--text-dim); font-size: 0.8rem; margin-bottom: 8px; text-transform: uppercase;">🕒 ${date} &nbsp;·&nbsp; ${item.feedlabel}</div>
            <h3 style="margin: 0 0 10px 0; color: #fff; font-size: 1.25rem;">${item.title}</h3>
            <p style="color: var(--text-dim); font-size: 0.95rem; line-height: 1.5; margin-bottom: 15px;">${cleanContent}</p>
            <button class="read-more-btn" data-id="${item.gid}" style="background: none; border: none; color: #a855f7; text-decoration: underline; font-weight: 600; cursor: pointer; padding: 0; font-size: 0.95rem;">Читать полностью ↗</button>
        `;
        newsContainer.appendChild(newsItem);
    });
}

if (newsTabBtn) {
    newsTabBtn.addEventListener('click', fetchAndRenderNews);
}

// --- 3. МОДАЛЬНОЕ ОКНО ---
document.addEventListener('click', (e) => {
    const btn = e.target.closest('.read-more-btn');
    if (btn) {
        const newsId = btn.getAttribute('data-id');
        const article = currentNewsData.find(n => n.gid == newsId);
        
        if (article) {
            let modal = document.getElementById('news-modal');
            if (!modal) {
                modal = document.createElement('div');
                modal.id = 'news-modal';
                modal.style = 'display: none; position: fixed; top: 0; left: 0; width: 100%; height: 100%; background: rgba(0,0,0,0.8); z-index: 9999; align-items: center; justify-content: center; backdrop-filter: blur(5px);';
                modal.innerHTML = `
                    <div style="background: #11111b; border: 1px solid var(--line); border-radius: 12px; width: 85%; max-width: 800px; max-height: 85vh; display: flex; flex-direction: column; box-shadow: 0 10px 30px rgba(0,0,0,0.8);">
                        <div style="padding: 20px 25px; border-bottom: 1px solid var(--line); display: flex; justify-content: space-between; align-items: center; background: #181825; border-radius: 12px 12px 0 0;">
                            <h2 id="modal-title" style="margin: 0; font-size: 1.3rem; color: #fff;">Заголовок</h2>
                            <button id="close-modal-btn" style="background: transparent; border: none; color: #a1a1aa; font-size: 2rem; cursor: pointer; line-height: 1;">&times;</button>
                        </div>
                        <div id="modal-body" style="padding: 25px; overflow-y: auto; color: #d4d4d8; font-size: 1rem; line-height: 1.7;">
                        </div>
                    </div>
                `;
                document.body.appendChild(modal);
            }

            document.getElementById('modal-title').textContent = article.title;
            
            let htmlContent = article.contents
                .replace(/{STEAM_CLAN_IMAGE}\/?/gis, 'https://clan.akamai.steamstatic.com/images/')
                .replace(/{STEAM_CLAN_LOC_IMAGE}\/?/gis, 'https://clan.akamai.steamstatic.com/images/')
                .replace(/\[img\]\s*(.*?)\s*\[\/img\]/gis, '<img src="$1">')
                .replace(/<img\s+[^>]*src=["']?([^"'\s>]+)["']?[^>]*>/gis, '<img src="$1" onerror="this.remove()" style="max-width: 100%; border-radius: 8px; margin: 15px 0; display: block; box-shadow: 0 4px 15px rgba(0,0,0,0.5);">')
                .replace(/\[b\](.*?)\[\/b\]/gis, '<strong style="color:#fff;">$1</strong>')
                .replace(/\[i\](.*?)\[\/i\]/gis, '<em>$1</em>')
                .replace(/\[u\](.*?)\[\/u\]/gis, '<u>$1</u>')
                .replace(/\[url=(.*?)\](.*?)\[\/url\]/gis, '<a href="$1" target="_blank" style="color: #a855f7;">$2</a>')
                .replace(/\[url\](.*?)\[\/url\]/gis, '<a href="$1" target="_blank" style="color: #a855f7;">$1</a>')
                .replace(/\[list\]/gis, '<ul style="margin-left: 20px; margin-bottom: 15px;">')
                .replace(/\[\/list\]/gis, '</ul>')
                .replace(/\[\*\](.*?)(\n|$)/gis, '<li style="margin-bottom: 5px;">$1</li>')
                .replace(/\n/g, '<br>');

            document.getElementById('modal-body').innerHTML = htmlContent;
            document.getElementById('news-modal').style.display = 'flex';
        }
    }

    if (e.target.closest('#close-modal-btn')) {
        const modal = document.getElementById('news-modal');
        if (modal) modal.style.display = 'none';
    }
    if (e.target.id === 'news-modal') {
        e.target.style.display = 'none';
    }
});