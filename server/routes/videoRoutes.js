import express from "express";
import fetch from "node-fetch";
import db from "../config/db.js";

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

const buildModelString = (model) =>
  `video/generation_async/${model.provider}/${model.model_id}`;

const startJob = async (prompt, modelString) => {
  const res = await fetch(
    "https://api.edenai.run/v3/universal-ai/async",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.EDEN_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: modelString,
        input: {
          text: prompt
        },
      }),
    }
  );
  if (!res.ok) throw new Error(`Eden AI Error: ${res.status}`);
  const data = await res.json();
  console.log(`data:`, data);
  return data.public_id;
};

const pollJob = async (public_id, maxAttempts = 240) => {
  for (let i = 0; i < maxAttempts; i++) {
    const res = await fetch(
      `https://api.edenai.run/v3/universal-ai/async/${public_id}`,
      { headers: { Authorization: `Bearer ${process.env.EDEN_API_KEY}` } }
    );
    if (!res.ok) throw new Error(`Eden AI error: ${res.status}`);
    const data = await res.json();
    if (data.status === "success") return data.output;
    if (data.status === "fail") throw new Error("Job failed");
    await delay(4000);
  }
  throw new Error("Polling timed out");
};

const getRandomModels = () => {
  return db.prepare("SELECT * FROM models ORDER BY RANDOM() LIMIT 2").all();
};

const calculateElo = (winnerRating, loserRating, k = 32) => {
  const expectedWinner = 1 / (1 + Math.pow(10, (loserRating - winnerRating) / 400));
  const expectedLoser  = 1 / (1 + Math.pow(10, (winnerRating - loserRating) / 400));

  return {
    newWinnerElo: winnerRating + k * (1 - expectedWinner),
    newLoserElo:  loserRating  + k * (0 - expectedLoser),
  };
};

const getLeastPlayedPair = () => {
  // 1. Get all models
  const models = db.prepare("SELECT id FROM models").all();
  if (models.length < 2) throw new Error("Need at least 2 models to matchmake");
  // 2. Enumerate all unordered pairs
  const pairs = [];
  for (let i = 0; i < models.length; i++) {
    for (let j = i + 1; j < models.length; j++) {
      pairs.push([models[i].id, models[j].id]);
    }
  }

  // 3. Count votes per unordered pair from battles+votes
  const voteCounts = db.prepare(`
    SELECT b.model_a_id, b.model_b_id, COUNT(v.id) as count
    FROM battles b
    LEFT JOIN votes v ON v.battle_id = b.id
    GROUP BY b.model_a_id, b.model_b_id
  `).all();

  // 4. Build a map of pair key -> count
  const countMap = new Map();
  for (const row of voteCounts) {
    const key = [row.model_a_id, row.model_b_id].sort().join(":");
    countMap.set(key, (countMap.get(key) || 0) + row.count);
  }

  const pairKey = ([a, b]) => [a, b].sort().join(":");

  // 5. Find minimum count across all pairs
  const minCount = Math.min(...pairs.map(p => countMap.get(pairKey(p)) || 0));

  // 6. Filter to only least-played pairs
  const leastPlayed = pairs.filter(p => (countMap.get(pairKey(p)) || 0) === minCount);

  // 7. Pick one randomly
  const chosen = leastPlayed[Math.floor(Math.random() * leastPlayed.length)];

  // 8. Random A/B swap so position isn't always the same
  const swap = Math.random() < 0.5;
  return swap ? [chosen[1], chosen[0]] : [chosen[0], chosen[1]];
};


const router = express.Router();

router.post("/generate", async (req, res) => {
  try {
    const { prompt } = req.body;
    if (!prompt) {
      return res.status(400).json({ success: false, error: "Missing prompt" });
    }

    const [modelAId, modelBId] = getLeastPlayedPair();
    const modelA = db.prepare("SELECT * FROM models WHERE id = ?").get(modelAId);
    const modelB = db.prepare("SELECT * FROM models WHERE id = ?").get(modelBId);

if (!modelA || !modelB) {
  return res.status(400).json({
    success: false,
    error: "Not enough models available",
  });
}
    

    const promptResult = db.prepare("INSERT INTO prompts (text) VALUES (?)").run(prompt);
    const promptId = promptResult.lastInsertRowid;

    const [jobIdA, jobIdB] = await Promise.all([
      startJob(prompt, buildModelString(modelA)),
      startJob(prompt, buildModelString(modelB)),
    ]);

    const [outputA, outputB] = await Promise.all([
      pollJob(jobIdA),
      pollJob(jobIdB),
    ]);

    const battleResult = db.prepare(`
      INSERT INTO battles (prompt_id, model_a_id, model_b_id, video_a_url, video_b_url)
      VALUES (?, ?, ?, ?, ?)
    `).run(promptId, modelA.id, modelB.id, outputA.video_resource_url, outputB.video_resource_url);

    return res.json({
      success: true,
      battle_id: battleResult.lastInsertRowid,
      video_a_url: outputA.video_resource_url,
      video_b_url: outputB.video_resource_url,
    });
  } catch (err) {
    console.error("Video generation error:", err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.get("/leaderboard", (req, res) => {
  try {
    const models = db.prepare(`
      SELECT 
        m.id,
        m.name,
        m.provider,
        m.elo_rating,
        m.wins,
        m.losses
      FROM models m
      GROUP BY m.id
      ORDER BY m.elo_rating DESC
    `).all();

    return res.json({
  success: true,
  leaderboard: models,
});
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.post("/vote", (req, res) => {
  const { battle_id, winner } = req.body;
  if (!battle_id || !winner) {
    return res.status(400).json({ success: false, error: "Missing fields" });
  }

  const battle = db.prepare("SELECT * FROM battles WHERE id = ?").get(battle_id);
  if (!battle) return res.status(404).json({ success: false, error: "Battle not found" });

  const winner_model_id = winner === "a" ? battle.model_a_id : battle.model_b_id;
  const loser_model_id  = winner === "a" ? battle.model_b_id : battle.model_a_id;

  db.prepare("INSERT INTO votes (battle_id, winner_model_id) VALUES (?, ?)").run(battle_id, winner_model_id);

  const winnerModel = db.prepare("SELECT * FROM models WHERE id = ?").get(winner_model_id);
  const loserModel  = db.prepare("SELECT * FROM models WHERE id = ?").get(loser_model_id);

  const { newWinnerElo, newLoserElo } = calculateElo(winnerModel.elo_rating, loserModel.elo_rating);

  db.prepare("UPDATE models SET elo_rating = ? WHERE id = ?").run(newWinnerElo, winner_model_id);
  db.prepare("UPDATE models SET elo_rating = ? WHERE id = ?").run(newLoserElo, loser_model_id);

  db.prepare("UPDATE models SET wins = wins + 1 WHERE id = ?").run(winner_model_id);
  db.prepare("UPDATE models SET losses = losses + 1 WHERE id = ?").run(loser_model_id);
  return res.json({ success: true, newWinnerElo, newLoserElo });
});

export default router;
