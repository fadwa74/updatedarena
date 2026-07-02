// controllers/voteController.js
import db from '../config/db.js';

export const createVote = (req, res) => {
  const { battle_id, winner_model_id } = req.body;
  try {
    const stmt = db.prepare('INSERT INTO votes (battle_id, winner_model_id) VALUES (?, ?)');
    const result = stmt.run(battle_id, winner_model_id);

    // Elo recalculation would go here — fetch the battle's two models,
    // compute new ratings, UPDATE models table

    res.status(201).json({ id: result.lastInsertRowid, battle_id, winner_model_id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};
