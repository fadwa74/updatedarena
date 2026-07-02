// controllers/battleController.js
import db from '../config/db.js';

export const createBattle = (req, res) => {
  const { prompt_id, model_a_id, model_b_id, video_a_url, video_b_url } = req.body;
  try {
    const stmt = db.prepare(`
      INSERT INTO battles (prompt_id, model_a_id, model_b_id, video_a_url, video_b_url)
      VALUES (?, ?, ?, ?, ?)
    `);
    const result = stmt.run(prompt_id, model_a_id, model_b_id, video_a_url, video_b_url);
    res.status(201).json({ id: result.lastInsertRowid, prompt_id, model_a_id, model_b_id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};
