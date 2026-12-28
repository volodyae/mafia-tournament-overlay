// frontend/admin/js/api.js

const API_BASE_URL = window.OVERLAY_CONFIG?.API_URL || 'http://localhost:3000/api';

const API = {
  // Получить токен из localStorage
  getToken() {
    return localStorage.getItem('auth_token');
  },

  setToken(token) {
    localStorage.setItem('auth_token', token);
  },

  removeToken() {
    localStorage.removeItem('auth_token');
    localStorage.removeItem('auth_user');
  },

  getUser() {
    try {
      return JSON.parse(localStorage.getItem('auth_user'));
    } catch {
      return null;
    }
  },

  setUser(user) {
    localStorage.setItem('auth_user', JSON.stringify(user));
  },

  isLoggedIn() {
    return !!this.getToken();
  },
  isAuthenticated() {
    return this.isLoggedIn();
  },

  isSuperadmin() {
    const user = this.getUser();
    return user && user.role === 'superadmin';
  },

  async request(path, options = {}) {
    const url = `${API_BASE_URL}${path}`;

    const defaultHeaders = {
      'Content-Type': 'application/json'
    };

    // Добавляем токен авторизации
    const token = this.getToken();
    if (token) {
      defaultHeaders['Authorization'] = `Bearer ${token}`;
    }

    const config = {
      method: options.method || 'GET',
      headers: { ...defaultHeaders, ...(options.headers || {}) }
    };

    if (options.body) {
      config.body = options.body;
    }

    try {
      const response = await fetch(url, config);

      // Если 401 — перенаправляем на логин
      if (response.status === 401) {
        this.removeToken();
        if (!window.location.pathname.includes('login.html')) {
          window.location.href = 'login.html';
        }
        throw new Error('Требуется авторизация');
      }

      if (response.status === 403) {
        const data = await response.json();
        throw new Error(data.error || 'Доступ запрещён');
      }

      if (!response.ok) {
        const text = await response.text();
        let errMsg = `HTTP ${response.status}: ${response.statusText}`;
        try {
          const parsed = JSON.parse(text);
          if (parsed && parsed.error) errMsg = parsed.error;
        } catch (_) {}
        console.error('API Error Response:', text);
        throw new Error(errMsg);
      }

      if (response.status === 204) return null;
      return await response.json();
    } catch (error) {
      console.error('API Error:', error);
      throw error;
    }
  },

  // ===== Auth =====
  async login(username, password) {
    const data = await this.request('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password })
    });
    this.setToken(data.token);
    this.setUser(data.user);
    return data;
  },

  logout() {
    this.removeToken();
    window.location.href = 'login.html';
  },

  async getMe() {
    return this.request('/auth/me');
  },

  async getUsers() {
    return this.request('/auth/users');
  },

  async createUser(data) {
    return this.request('/auth/users', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  },

  async updateUser(id, data) {
    return this.request(`/auth/users/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data)
    });
  },

  async deleteUser(id) {
    return this.request(`/auth/users/${id}`, {
      method: 'DELETE'
    });
  },

  // ===== Турниры =====
  async updateTournamentSceneLayouts(tournamentId, sceneLayouts) {
    return this.request(`/tournaments/${tournamentId}/scene-layouts`, {
      method: 'PUT',
      body: JSON.stringify({ scene_layouts: sceneLayouts })
    });
  },
  async getAudioTracks() {
    return this.request('/audio');
  },
  async uploadAudioTracks(fileList) {
    const formData = new FormData();
    Array.from(fileList).forEach(f => formData.append('tracks', f));
    const token = this.getToken();
    const resp = await fetch(`${API_BASE_URL}/audio/upload`, {
      method: 'POST',
      headers: token ? { 'Authorization': `Bearer ${token}` } : {},
      body: formData
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(data.error || `HTTP ${resp.status}`);
    return data;
  },
  async renameAudioTrack(id, name) {
    return this.request(`/audio/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ name })
    });
  },
  async deleteAudioTrack(id) {
    return this.request(`/audio/${id}`, { method: 'DELETE' });
  },
  async optimizeAudioLibrary() {
    return this.request('/audio/optimize-existing', { method: 'POST' });
  },
  async previewTournamentImport(input) {
    return this.request('/import/preview', {
      method: 'POST',
      body: JSON.stringify({ input })
    });
  },
  async executeTournamentImport(payload) {
    return this.request('/import/execute', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },
  async getTournaments() { return this.request('/tournaments'); },
  async getTournament(id) { return this.request(`/tournaments/${id}`); },
  async createTournament(data) {
    return this.request('/tournaments', { method: 'POST', body: JSON.stringify(data) });
  },
  async getTournamentTeamStandings(id) {
    return this.request(`/tournaments/${id}/team-standings`);
  },
  async bulkUpdateTournamentTeam(tournamentId, oldTeamName, newTeamName) {
    return this.request(`/tournaments/${tournamentId}/teams/bulk`, {
      method: 'PUT',
      body: JSON.stringify({ old_team_name: oldTeamName, new_team_name: newTeamName || null })
    });
  },
  async setTournamentPlayerTeam(tournamentId, playerId, teamName) {
    return this.request(`/tournaments/${tournamentId}/players/${playerId}/team`, {
      method: 'PUT',
      body: JSON.stringify({ team_name: teamName || null })
    });
  },
  async updateTournament(id, data) {
    return this.request(`/tournaments/${id}`, { method: 'PUT', body: JSON.stringify(data) });
  },
  async deleteTournament(id) {
    return this.request(`/tournaments/${id}`, { method: 'DELETE' });
  },
  async uploadPlayerPhoto(file) {
    const token = this.getToken();
    const formData = new FormData();
    formData.append('photo', file);
    const resp = await fetch(`${API_BASE_URL}/upload/player-photo`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: formData
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(data.error || 'Ошибка загрузки фотографии игрока');
    return { ...data, url: data.photo_url };
  },
  async uploadTournamentLogo(file) {
    const token = this.getToken();
    const formData = new FormData();
    formData.append('logo', file);
    const resp = await fetch(`${API_BASE_URL}/upload/tournament-logo`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: formData
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(data.error || 'Ошибка загрузки логотипа');
    return data;
  },

  // ===== Игроки =====
  async getPlayers() { return this.request('/players'); },
  async searchPlayers(query) {
    return this.request(`/players/search?q=${encodeURIComponent(query)}`);
  },
  async createPlayer(data) {
    return this.request('/players', { method: 'POST', body: JSON.stringify(data) });
  },
  async updatePlayer(id, data) {
    return this.request(`/players/${id}`, { method: 'PUT', body: JSON.stringify(data) });
  },
  async deletePlayer(id) {
    return this.request(`/players/${id}`, { method: 'DELETE' });
  },
  async getTournamentPlayers(tournamentId) {
    return this.request(`/tournaments/${tournamentId}/players`);
  },
  async addPlayersToTournament(tournamentId, playerIds) {
    return this.request(`/tournaments/${tournamentId}/players`, {
      method: 'POST', body: JSON.stringify({ player_ids: playerIds })
    });
  },
  async setPlayerCutoffStatus(tournamentId, playerId, isEliminated) {
    return this.request(`/tournaments/${tournamentId}/players/${playerId}/cutoff`, {
      method: 'PUT',
      body: JSON.stringify({ is_eliminated_after_cutoff: Boolean(isEliminated) })
    });
  },
  async applyAutoCutoff(tournamentId, keepTop = 10) {
    return this.request(`/tournaments/${tournamentId}/apply-cutoff`, {
      method: 'POST',
      body: JSON.stringify({ keep_top: keepTop })
    });
  },
  async removePlayerFromTournament(tournamentId, playerId) {
    return this.request(`/tournaments/${tournamentId}/players/${playerId}`, { method: 'DELETE' });
  },

  // ===== Игры =====
  async getGame(gameId) { return this.request(`/games/${gameId}`); },
  async createGame(data) {
    return this.request('/games', { method: 'POST', body: JSON.stringify(data) });
  },
  async getTournamentSeatingStats(tournamentId) {
    return this.request(`/tournaments/${tournamentId}/seating-stats`);
  },
  async generateTournamentSeating(tournamentId, options = {}) {
    return this.request(`/tournaments/${tournamentId}/generate-seating`, {
      method: 'POST',
      body: JSON.stringify(options)
    });
  },
  async getTournamentGames(tournamentId) {
    return this.request(`/tournaments/${tournamentId}/games`);
  },
  async setOverlayVisibility(gameId, overlay_hidden) {
    return this.request(`/games/${gameId}/overlay-visibility`, {
      method: 'POST', body: JSON.stringify({ overlay_hidden })
    });
  },
  async createSeating(gameId, seating) {
    return this.request(`/games/${gameId}/seating`, {
      method: 'POST', body: JSON.stringify({ seating })
    });
  },
  async assignRoles(gameId, roles) {
    return this.request(`/games/${gameId}/roles`, {
      method: 'POST', body: JSON.stringify({ roles })
    });
  },
  async updateNominees(gameId, player_ids) {
    return this.request(`/games/${gameId}/nominees`, {
      method: 'PUT', body: JSON.stringify({ player_ids })
    });
  },
  async addRound(gameId, roundData) {
    return this.request(`/games/${gameId}/rounds`, {
      method: 'POST', body: JSON.stringify(roundData)
    });
  },
  async updateRound(gameId, roundNumber, roundData) {
    return this.request(`/games/${gameId}/rounds/${roundNumber}`, {
      method: 'PUT', body: JSON.stringify(roundData)
    });
  },
  async setBestMove(gameId, data) {
    return this.request(`/games/${gameId}/best-move`, {
      method: 'POST', body: JSON.stringify(data)
    });
  },
  async setPlayerElimination(gameId, playerId, eliminated) {
    return this.request(`/games/${gameId}/player-elimination`, {
      method: 'POST', body: JSON.stringify({ player_id: playerId, eliminated })
    });
  },
  async setPlayerCard(gameId, playerId, card) {
    return this.request(`/games/${gameId}/player-card`, {
      method: 'POST', body: JSON.stringify({ player_id: playerId, card })
    });
  },
  async setPlayerCritical(gameId, playerId, is_critical) {
    return this.request(`/games/${gameId}/player-critical`, {
      method: 'POST', body: JSON.stringify({ player_id: playerId, is_critical })
    });
  },
  async setPlayerFoul(gameId, playerId, delta) {
  return this.request(`/games/${gameId}/player-foul`, {
    method: 'POST',
    body: JSON.stringify({ player_id: playerId, delta })
  });
},
  async getGameScores(gameId) {
    return this.request(`/games/${gameId}/scores`);
  },
async getTournamentAccess(tournamentId) {
    return this.request(`/tournaments/${tournamentId}/access`);
  },

  async grantTournamentAccess(tournamentId, userId, accessRole = 'judge') {
    return this.request(`/tournaments/${tournamentId}/access`, {
      method: 'POST',
      body: JSON.stringify({ user_id: userId, access_role: accessRole })
    });
  },

  async revokeTournamentAccess(tournamentId, userId) {
    return this.request(`/tournaments/${tournamentId}/access/${userId}`, {
      method: 'DELETE'
    });
  },

  async getTournamentAwards(tournamentId) {
    return this.request(`/tournaments/${encodeURIComponent(tournamentId)}/awards`);
  },

  async saveTournamentAwards(tournamentId, awardsOverrides) {
    return this.request(`/tournaments/${encodeURIComponent(tournamentId)}/awards`, {
      method: 'PUT',
      body: JSON.stringify({ awards_overrides: awardsOverrides })
    });
  },

  async getPresets() {
    return this.request('/presets');
  },

  async createPreset(payload) {
    return this.request('/presets', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },

  async updatePreset(presetId, payload) {
    return this.request(`/presets/${presetId}`, {
      method: 'PUT',
      body: JSON.stringify(payload)
    });
  },

  async deletePreset(presetId) {
    return this.request(`/presets/${presetId}`, {
      method: 'DELETE'
    });
  },

  async applyPresetToTournament(presetId, tournamentId, scope = 'all') {
    return this.request(`/presets/${presetId}/apply/${tournamentId}`, {
      method: 'POST',
      body: JSON.stringify({ scope })
    });
  },

  async getSeriesList() {
    return this.request('/series');
  },

  async getSeries() {
    return this.getSeriesList();
  },

  async saveSceneLayouts(tournamentId, sceneLayouts) {
    return this.updateTournament(tournamentId, { scene_layouts: sceneLayouts });
  },

  async createSeries(payload) {
    return this.request('/series', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },

  async updateSeries(seriesId, payload) {
    return this.request(`/series/${seriesId}`, {
      method: 'PUT',
      body: JSON.stringify(payload)
    });
  },

  async deleteSeries(seriesId) {
    return this.request(`/series/${seriesId}`, {
      method: 'DELETE'
    });
  },

  async getSeriesStandings(seriesId) {
    return this.request(`/series/${seriesId}/standings`);
  },

  async createSeriesGrandFinal(seriesId, payload = {}) {
    return this.request(`/series/${seriesId}/create-grand-final`, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },

  async syncInternalSeriesAnalytics(seriesId) {
    return this.request(`/series/${seriesId}/sync-analytics`, {
      method: 'POST'
    });
  },

  async getPlayerPhotos(playerId) {
    return this.request(`/players/${playerId}/photos`);
  },

  async addPlayerPhoto(playerId, payload) {
    return this.request(`/players/${playerId}/photos`, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },

  async setPrimaryPlayerPhoto(playerId, photoId) {
    return this.request(`/players/${playerId}/photos/${photoId}/primary`, {
      method: 'PUT'
    });
  },

  async updatePlayerPhotoLabel(playerId, photoId, label) {
    return this.request(`/players/${playerId}/photos/${photoId}`, {
      method: 'PUT',
      body: JSON.stringify({ label })
    });
  },

  async deletePlayerPhoto(playerId, photoId) {
    return this.request(`/players/${playerId}/photos/${photoId}`, {
      method: 'DELETE'
    });
  },

  async setTournamentPlayerPhoto(tournamentId, playerId, customPhotoUrl) {
    return this.request(`/tournaments/${tournamentId}/players/${playerId}/photo`, {
      method: 'PUT',
      body: JSON.stringify({ custom_photo_url: customPhotoUrl || null })
    });
  },

  async getCardPenalties(gameId) {
    return this.request(`/games/${gameId}/card-penalties`);
  },

  async syncSeriesStats(url, tournamentId = '', finalistsOnly = true) {
    return this.request('/series-stats/sync', {
      method: 'POST',
      body: JSON.stringify({ url, tournamentId, finalistsOnly })
    });
  },

  async getSeriesSnapshots() {
    return this.request('/series-stats/snapshots');
  },

  async getSeriesSnapshot(params = {}) {
    const qs = new URLSearchParams();
    if (params.key) qs.set('key', params.key);
    if (params.tournamentId) qs.set('tournamentId', params.tournamentId);
    qs.set('finalistsOnly', params.finalistsOnly === false ? '0' : '1');
    return this.request('/series-stats/snapshot?' + qs.toString());
  },

  async broadcastStudioDossier(payload) {
    return this.request('/series-stats/broadcast-dossier', {
      method: 'POST',
      body: JSON.stringify(payload || {})
    });
  },

  async broadcastPlayerDossier(payload) {
    return this.broadcastStudioDossier(payload);
  },

  async parseSeriesStats(urls) {
    return this.request('/series-stats/parse', {
      method: 'POST',
      body: JSON.stringify({ urls })
    });
  },

  async getCachedSeriesStats() {
    return this.request('/series-stats/cached');
  },

  async getGlobalLeaderboard(params = {}) {
    const qs = new URLSearchParams();
    if (params.search) qs.set('search', params.search);
    if (params.scoring) qs.set('scoring', params.scoring);
    if (params.series_id) qs.set('series_id', params.series_id);
    if (params.min_games) qs.set('min_games', String(params.min_games));
    if (params.sort) qs.set('sort', params.sort);
    return this.request('/players/leaderboard' + (qs.toString() ? '?' + qs.toString() : ''));
  },

  async getPlayersLeaderboard(params = {}) {
    return this.getGlobalLeaderboard(params);
  },

  async getPlayerProfile(playerId) {
    return this.request(`/players/${encodeURIComponent(playerId)}/profile`);
  }
};

window.API = API;