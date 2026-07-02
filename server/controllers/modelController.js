// controllers/modelController.js
import db from '../config/db.js';

export const createModel = (req, res) => {
  const { name, provider } = req.body;
  try {
    const stmt = db.prepare('INSERT INTO models (name, provider) VALUES (?, ?)');
    const result = stmt.run(name, provider);
    res.status(201).json({ id: result.lastInsertRowid, name, provider, elo_rating: 1200 });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};
