function mlSmartPlayerMatch(nickname, rawQuery) {
    const q = String(rawQuery || '').trim();
    if (!q) return 1;
    const EN = "\x60qwertyuiop[]asdfghjkl;'zxcvbnm,./~QWERTYUIOP{}ASDFGHJKL:\x22ZXCVBNM<>?";
    const RU = "ёйцукенгшщзхъфывапролджэячсмитьбю.ЁЙЦУКЕНГШЩЗХЪФЫВАПРОЛДЖЭЯЧСМИТЬБЮ,";
    let toRu = '', toEn = '';
    for (const ch of q) {
        const iEn = EN.indexOf(ch);
        const iRu = RU.indexOf(ch);
        toRu += iEn >= 0 ? RU[iEn] : ch;
        toEn += iRu >= 0 ? EN[iRu] : ch;
    }
    const skel = (str) => {
        const map = {'а':'a','б':'b','в':'v','г':'g','д':'d','е':'e','ё':'e','ж':'zh','з':'z','и':'i','й':'i','к':'k','л':'l','м':'m','н':'n','о':'o','п':'p','р':'r','с':'s','т':'t','у':'u','ф':'f','х':'h','ц':'ts','ч':'ch','ш':'sh','щ':'sh','ы':'i','э':'e','ю':'yu','я':'ya'};
        let s = String(str || '').toLowerCase().replace(/toxic/g,'токсик').replace(/phoenix/g,'феникс').replace(/sh/g,'ш').replace(/ch/g,'ч').replace(/ph/g,'ф').replace(/ck/g,'к').replace(/x/g,'кс').replace(/c/g,'к').replace(/w/g,'в').replace(/q/g,'к').replace(/y/g,'и');
        let o = '';
        for (const c of s) { if (map[c] !== undefined) o += map[c]; else if (/[a-z0-9]/.test(c)) o += c; }
        return o.replace(/([a-z])\1+/g, '$1');
    };
    const nLow = String(nickname || '').toLowerCase().replace(/ё/g, 'е');
    const cands = [q.toLowerCase().replace(/ё/g, 'е'), toRu.toLowerCase().replace(/ё/g, 'е'), toEn.toLowerCase()];
    for (const c of cands) {
        if (!c) continue;
        if (nLow === c) return 100;
        if (nLow.startsWith(c)) return 92;
        if (nLow.includes(c)) return 85;
    }
    const nSk = skel(nickname);
    if (nSk) {
        for (const c of [q, toRu, toEn]) {
            const cSk = skel(c);
            if (cSk.length >= 2 && nSk.startsWith(cSk)) return 78;
            if (cSk.length >= 2 && nSk.includes(cSk)) return 70;
        }
    }
    return 0;
}

let players = [];
let filteredPlayers = [];
let editingPlayerId = null;

const playersList = document.getElementById('playersList');
const addPlayerBtn = document.getElementById('addPlayerBtn');
const playerModal = document.getElementById('playerModal');
const playerForm = document.getElementById('playerForm');
const closePlayerModal = document.getElementById('closePlayerModal');
const cancelPlayerBtn = document.getElementById('cancelPlayerBtn');
const searchInput = document.getElementById('searchInput');
const modalTitle = document.getElementById('modalTitle');
const photoFileInput = document.getElementById('photoFileInput');
const uploadPhotoBtn = document.getElementById('uploadPhotoBtn');
const removePhotoBtn = document.getElementById('removePhotoBtn');
const photoImg = document.getElementById('photoImg');
const photoPlaceholder = document.getElementById('photoPlaceholder');
const playerPhotoInput = document.getElementById('playerPhoto');

document.addEventListener('DOMContentLoaded', () => {
    loadPlayers();
    setupEventListeners();
});

async function loadPlayers() {
    try {
        UI.showLoading(playersList);
        players = await API.getPlayers();
        filteredPlayers = players;
        const cntChip = document.getElementById('playersCountChip');
        if (cntChip) cntChip.textContent = String(players.length);
        renderPlayers();
    } catch (error) {
        UI.showToast('Ошибка загрузки игроков', 'error');
    }
}

function renderPlayers() {
    if (filteredPlayers.length === 0) {
        UI.showEmpty(playersList, searchInput.value ? 'Никого не найдено' : 'База пуста. Добавьте первого игрока.');
        return;
    }

    playersList.innerHTML = filteredPlayers.map(player => {
        const safeNick = UI.escapeHtml(player.nickname);
        const safePhoto = player.photo_url ? UI.escapeHtml(player.photo_url) : '';
        const cnt = Number(player.photos_count) || (safePhoto ? 1 : 0);
        return `
        <div class="player-card open-player-profile" data-id="${player.id}" style="cursor:pointer;">
            ${safePhoto
                ? `<img src="${safePhoto}" alt="${safeNick}" class="player-photo" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';">
                   <div class="player-placeholder" style="display: none;"><svg class="ic" viewBox="0 0 24 24"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg></div>`
                : `<div class="player-placeholder"><svg class="ic" viewBox="0 0 24 24"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg></div>`
            }
            <div class="player-info">
                <h4 title="${safeNick}">${safeNick}</h4>
                <small>${cnt > 0 ? (cnt + ' фото') : 'Без фото'}</small>
            </div>
            <div class="player-actions">
                <button class="btn btn-secondary btn-sm media-player" data-id="${player.id}" data-nick="${safeNick}" title="Загрузить или кадрировать портрет">
                    Фото${cnt > 1 ? ' · ' + cnt : ''}
                </button>
                <button class="ml-icon-btn edit-player" data-id="${player.id}" title="Переименовать">
                    <svg class="ic" viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
                </button>
                <button class="btn btn-ghost-danger delete-player" data-id="${player.id}" title="Удалить">
                    <svg class="ic" viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                </button>
            </div>
        </div>`;
    }).join('');

    document.querySelectorAll('.open-player-profile').forEach(card => {
        card.addEventListener('click', (e) => {
            if (e.target.closest('button')) return;
            if (window.MafLegendPlayerProfile) window.MafLegendPlayerProfile.open(card.dataset.id);
        });
    });
    document.querySelectorAll('.media-player').forEach(btn => {
        btn.addEventListener('click', () => {
            if (window.MafLegendPlayerPhotos) {
                window.MafLegendPlayerPhotos.open({
                    playerId: btn.dataset.id,
                    nickname: btn.dataset.nick,
                    onUpdated: () => loadPlayers()
                });
            }
        });
    });
    document.querySelectorAll('.edit-player').forEach(btn => {
        btn.addEventListener('click', () => openEditModal(btn.dataset.id));
    });
    document.querySelectorAll('.delete-player').forEach(btn => {
        btn.addEventListener('click', () => deletePlayer(btn.dataset.id));
    });
}

searchInput.addEventListener('input', (e) => {
    const raw = e.target.value;
    if (!raw || !raw.trim()) {
        filteredPlayers = players;
    } else {
        filteredPlayers = players
            .map(p => ({ p, s: mlSmartPlayerMatch(p.nickname, raw) }))
            .filter(x => x.s > 0)
            .sort((a, b) => b.s - a.s || a.p.nickname.localeCompare(b.p.nickname, 'ru'))
            .map(x => x.p);
    }
    renderPlayers();
});

function setPhotoPreview(url) {
    if (url) {
        photoImg.src = url;
        photoImg.style.display = 'block';
        photoPlaceholder.style.display = 'none';
        removePhotoBtn.style.display = 'inline-flex';
    } else {
        photoImg.src = '';
        photoImg.style.display = 'none';
        photoPlaceholder.style.display = '';
        removePhotoBtn.style.display = 'none';
    }
}

uploadPhotoBtn.addEventListener('click', () => photoFileInput.click());

photoFileInput.addEventListener('change', async () => {
    const file = photoFileInput.files[0];
    if (!file) return;
    uploadPhotoBtn.textContent = 'Загрузка...';
    uploadPhotoBtn.disabled = true;
    try {
        const result = await API.uploadPlayerPhoto(file);
        playerPhotoInput.value = result.photo_url;
        setPhotoPreview(result.photo_url);
        UI.showToast('Фото загружено');
    } catch (err) {
        UI.showToast('Ошибка: ' + err.message, 'error');
    } finally {
        uploadPhotoBtn.textContent = 'Выбрать файл';
        uploadPhotoBtn.disabled = false;
        photoFileInput.value = '';
    }
});

removePhotoBtn.addEventListener('click', () => {
    playerPhotoInput.value = '';
    setPhotoPreview('');
});

playerPhotoInput.addEventListener('input', () => {
    const val = playerPhotoInput.value.trim();
    setPhotoPreview(val || '');
});

addPlayerBtn.addEventListener('click', () => {
    editingPlayerId = null;
    modalTitle.textContent = 'Новый игрок';
    playerForm.reset();
    setPhotoPreview('');
    playerModal.classList.add('active');
});

function openEditModal(playerId) {
    const player = players.find(p => p.id === playerId);
    if (!player) return;
    editingPlayerId = playerId;
    modalTitle.textContent = 'Редактировать игрока';
    document.getElementById('playerNickname').value = player.nickname;
    playerPhotoInput.value = player.photo_url || '';
    setPhotoPreview(player.photo_url || '');
    playerModal.classList.add('active');
}

playerForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = {
        nickname: document.getElementById('playerNickname').value.trim(),
        photo_url: playerPhotoInput.value.trim() || null
    };
    try {
        if (editingPlayerId) {
            await API.updatePlayer(editingPlayerId, data);
            UI.showToast('Сохранено');
        } else {
            await API.createPlayer(data);
            UI.showToast('Игрок добавлен');
        }
        playerModal.classList.remove('active');
        playerForm.reset();
        setPhotoPreview('');
        loadPlayers();
    } catch (error) {
        UI.showToast(error.message || 'Ошибка сохранения', 'error');
    }
});

async function deletePlayer(playerId) {
    const player = players.find(p => p.id === playerId);
    if (!player || !UI.confirm(`Удалить игрока "${player.nickname}"?`)) return;
    try {
        await API.deletePlayer(playerId);
        UI.showToast('Игрок удалён');
        loadPlayers();
    } catch (error) {
        UI.showToast('Ошибка удаления', 'error');
    }
}

function setupEventListeners() {
    closePlayerModal.addEventListener('click', () => playerModal.classList.remove('active'));
    cancelPlayerBtn.addEventListener('click', () => playerModal.classList.remove('active'));
    playerModal.addEventListener('click', (e) => {
        if (e.target === playerModal) playerModal.classList.remove('active');
    });
}
