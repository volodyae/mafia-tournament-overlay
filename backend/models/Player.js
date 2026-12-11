const pool = require('../config/database');
const { v4: uuidv4 } = require('uuid');
const { smartMatchScore } = require('../utils/nickMatcher');

class Player {
    static async getAll() {
        const result = await pool.query('SELECT * FROM players ORDER BY nickname ASC');
        return result.rows;
    }

    static async getById(id) {
        const result = await pool.query('SELECT * FROM players WHERE id = $1', [id]);
        return result.rows[0];
    }

    static async create({ nickname, photo_url }) {
        const id = uuidv4();
        const result = await pool.query(
            'INSERT INTO players (id, nickname, photo_url) VALUES ($1, $2, $3) RETURNING *',
            [id, nickname, photo_url || null]
        );
        return result.rows[0];
    }

    static async update(id, { nickname, photo_url }) {
        const result = await pool.query(
            'UPDATE players SET nickname = $1, photo_url = $2 WHERE id = $3 RETURNING *',
            [nickname, photo_url, id]
        );
        return result.rows[0];
    }

    static async delete(id) {
        const result = await pool.query('DELETE FROM players WHERE id = $1 RETURNING *', [id]);
        return result.rows[0];
    }

    static async search(query) {
        const q = String(query || '').trim();
        const all = await pool.query('SELECT * FROM players ORDER BY nickname ASC');
        if (!q) return all.rows;
        const scored = [];
        for (const row of all.rows) {
            const score = smartMatchScore(row.nickname, q);
            if (score > 0) scored.push({ row, score });
        }
        scored.sort((a, b) => b.score - a.score || String(a.row.nickname).localeCompare(String(b.row.nickname), 'ru'));
        return scored.map(s => s.row);
    }
}

module.exports = Player;
