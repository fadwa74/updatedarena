import db from './config/db.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');

db.exec(schema);
const insert = db.prepare(`
    INSERT OR IGNORE INTO models (name, provider, model_id)
    VALUES (?, ?, ?)
`);

[
    ["Nova Reel", "amazon", "amazon.nova-reel-v1:1"],
    ["PixVerse V6", "pixverse", "v6"],
    ["Veo 3", "google", "veo-3.0-fast-generate-001"],
].forEach(model => insert.run(...model));
console.log('Database initialized.');
