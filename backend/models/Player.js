const pool = require('../config/database');
const { v4: uuidv4 } = require('uuid');
const { smartMatchScore } = require('../utils/nickMatcher');

class Player {
    static async getAll() {
        const result = await pool.query(
            `SELECT p.*,
                    (SELECT COUNT(*)::int FROM player_photos pp WHERE pp.player_id = p.id) AS photos_count
             FROM players p
             ORDER BY p.nickname ASC`
        );
        return result.rows;
    }

    static async getById(id) {
        const result = await pool.query('SELECT * FROM players WHERE id = $1', [id]);
        return result.rows[0];
    }

    static async create({ nickname, photo_url, photo_label }) {
        const id = uuidv4();
        const cleanUrl = photo_url ? String(photo_url).trim() : null;
        const result = await pool.query(
            'INSERT INTO players (id, nickname, photo_url) VALUES ($1, $2, $3) RETURNING *',
            [id, nickname, cleanUrl]
        );
        if (cleanUrl) {
            await pool.query(
                'INSERT INTO player_photos (id, player_id, photo_url, label, is_primary) VALUES ($1, $2, $3, $4, TRUE)',
                [uuidv4(), id, cleanUrl, String(photo_label || 'Основной').trim().slice(0, 100)]
            );
        }
        return result.rows[0];
    }

    static async update(id, { nickname, photo_url }) {
        const cleanUrl = photo_url ? String(photo_url).trim() : null;
        const result = await pool.query(
            'UPDATE players SET nickname = $1, photo_url = $2 WHERE id = $3 RETURNING *',
            [nickname, cleanUrl, id]
        );
        if (result.rows[0] && cleanUrl) {
            const exists = await pool.query('SELECT id FROM player_photos WHERE player_id = $1 AND photo_url = $2 LIMIT 1', [id, cleanUrl]);
            await pool.query('UPDATE player_photos SET is_primary = FALSE WHERE player_id = $1', [id]);
            if (exists.rows.length) {
                await pool.query('UPDATE player_photos SET is_primary = TRUE WHERE id = $1', [exists.rows[0].id]);
            } else {
                await pool.query(
                    'INSERT INTO player_photos (id, player_id, photo_url, label, is_primary) VALUES ($1, $2, $3, $4, TRUE)',
                    [uuidv4(), id, cleanUrl, 'Основной']
                );
            }
        }
        return result.rows[0];
    }

    static async delete(id) {
        const result = await pool.query('DELETE FROM players WHERE id = $1 RETURNING *', [id]);
        return result.rows[0];
    }

    static async search(query) {
        const q = String(query || '').trim();
        const all = await pool.query(
            `SELECT p.*,
                    (SELECT COUNT(*)::int FROM player_photos pp WHERE pp.player_id = p.id) AS photos_count
             FROM players p
             ORDER BY p.nickname ASC`
        );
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
