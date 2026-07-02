// controllers/promptController.js
import db from '../config/db.js';

export const createPrompt = (req, res) => {
  const { text } = req.body;
  try {
    const stmt = db.prepare('INSERT INTO prompts (text) VALUES (?)');
    const result = stmt.run(text);
    res.status(201).json({ id: result.lastInsertRowid, text });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};
