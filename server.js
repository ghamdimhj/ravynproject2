// Huddle — server.js
// Zero-dependency Node.js backend using the built-in http module and
// Node's built-in SQLite (node:sqlite, available in Node 22+).
// Run with: node server.js   (listens on process.env.PORT || 3000)

const http = require('http');
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const PORT = process.env.PORT || 3000;
const DB_PATH = path.join(__dirname, 'huddle.db');
const PUBLIC_DIR = path.join(__dirname, 'public');

// ---------------------------------------------------------------------------
// Database setup
// ---------------------------------------------------------------------------
const db = new DatabaseSync(DB_PATH);

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    color TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS challenges (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    type TEXT NOT NULL,       -- 'steps' or 'minutes'
    goal INTEGER NOT NULL,
    days_left INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS participants (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    challenge_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    score INTEGER NOT NULL DEFAULT 0,
    UNIQUE(challenge_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS activities (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    type TEXT NOT NULL,
    value INTEGER NOT NULL,
    logged_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS badges (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    badge_key TEXT NOT NULL,
    name TEXT NOT NULL,
    icon TEXT NOT NULL,
    earned_at TEXT,
    UNIQUE(user_id, badge_key)
  );
`);

// ---------------------------------------------------------------------------
// Seed data (only runs once, if the users table is empty)
// ---------------------------------------------------------------------------
function seedIfEmpty() {
  const countRow = db.prepare('SELECT COUNT(*) AS n FROM users').get();
  if (countRow.n > 0) return;

  const insertUser = db.prepare('INSERT INTO users (name, color) VALUES (?, ?)');
  const users = [
    ['Maya Chen', '#DC7633'],
    ['Raj Patel', '#F5B041'],
    ['Elena Voss', '#7CA6C9'],
    ['David Kim', '#A9C7DE'],
    ['Priya Nair', '#B8A9DE'],
  ];
  const userIds = users.map(u => insertUser.run(u[0], u[1]).lastInsertRowid);

  const insertChallenge = db.prepare('INSERT INTO challenges (name, type, goal, days_left) VALUES (?, ?, ?, ?)');
  const weekendId = insertChallenge.run('Weekend Warriors', 'steps', 70000, 2).lastInsertRowid;
  const streakId = insertChallenge.run('10K Step Streak', 'steps', 10000, 3).lastInsertRowid;
  const stairId = insertChallenge.run('Stair Climber Sprint', 'minutes', 300, 5).lastInsertRowid;

  const insertParticipant = db.prepare('INSERT INTO participants (challenge_id, user_id, score) VALUES (?, ?, ?)');
  // Weekend Warriors: everyone except David/Priya joined
  insertParticipant.run(weekendId, userIds[0], 42000); // Maya
  insertParticipant.run(weekendId, userIds[1], 64200); // Raj
  insertParticipant.run(weekendId, userIds[2], 58900); // Elena
  insertParticipant.run(weekendId, userIds[3], 52310); // David
  insertParticipant.run(weekendId, userIds[4], 47810); // Priya

  // 10K Step Streak: Maya only (personal challenge)
  insertParticipant.run(streakId, userIds[0], 8420);

  // Stair Climber Sprint: Raj + Elena only, Maya has not joined
  insertParticipant.run(stairId, userIds[1], 210);
  insertParticipant.run(stairId, userIds[2], 185);

  const insertBadge = db.prepare('INSERT INTO badges (user_id, badge_key, name, icon, earned_at) VALUES (?, ?, ?, ?, ?)');
  insertBadge.run(userIds[0], 'champion', 'Champion', '\u{1F3C6}', new Date().toISOString());

  const insertActivity = db.prepare('INSERT INTO activities (user_id, type, value, logged_at) VALUES (?, ?, ?, ?)');
  insertActivity.run(userIds[1], 'run', 5000, new Date(Date.now() - 12 * 60000).toISOString());
  insertActivity.run(userIds[2], 'badge', 0, new Date(Date.now() - 60 * 60000).toISOString());

  console.log('Seeded database with demo users, challenges, and activity.');
}
seedIfEmpty();

// Badge unlock rules, checked after every activity log
const BADGE_RULES = [
  { key: 'goal_crusher', name: 'Goal Crusher', icon: '\u{1F3AF}', test: (steps) => steps >= 10000 },
  { key: 'early_bird', name: 'Early Bird', icon: '\u{1F305}', test: (steps) => steps >= 5000 },
  { key: 'social_butterfly', name: 'Social Butterfly', icon: '\u{1F98B}', test: (steps, joinedCount) => joinedCount >= 3 },
];

function checkAndAwardBadges(userId) {
  const stepsRow = db.prepare(`
    SELECT COALESCE(SUM(value), 0) AS total FROM activities WHERE user_id = ? AND type = 'steps'
  `).get(userId);
  const joinedRow = db.prepare('SELECT COUNT(*) AS n FROM participants WHERE user_id = ?').get(userId);

  const newlyAwarded = [];
  for (const rule of BADGE_RULES) {
    const already = db.prepare('SELECT 1 FROM badges WHERE user_id = ? AND badge_key = ?').get(userId, rule.key);
    if (already) continue;
    if (rule.test(stepsRow.total, joinedRow.n)) {
      db.prepare('INSERT INTO badges (user_id, badge_key, name, icon, earned_at) VALUES (?, ?, ?, ?, ?)')
        .run(userId, rule.key, rule.name, rule.icon, new Date().toISOString());
      newlyAwarded.push({ key: rule.key, name: rule.name, icon: rule.icon });
    }
  }
  return newlyAwarded;
}

const ALL_BADGE_DEFS = [
  { key: 'champion', name: 'Champion', icon: '\u{1F3C6}' },
  { key: 'goal_crusher', name: 'Goal Crusher', icon: '\u{1F3AF}' },
  { key: 'early_bird', name: 'Early Bird', icon: '\u{1F305}' },
  { key: 'social_butterfly', name: 'Social Butterfly', icon: '\u{1F98B}' },
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function sendJSON(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(body),
    'Access-Control-Allow-Origin': '*',
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString())); }
      catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
};

function serveStatic(req, res) {
  let filePath = req.url === '/' ? '/index.html' : req.url;
  filePath = path.join(PUBLIC_DIR, filePath.split('?')[0]);
  if (!filePath.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end('Forbidden'); }
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  });
}

// ---------------------------------------------------------------------------
// API handlers
// ---------------------------------------------------------------------------
function getUsers() {
  return db.prepare('SELECT id, name, color FROM users ORDER BY id').all();
}

function getProfile(userId) {
  const user = db.prepare('SELECT id, name, color FROM users WHERE id = ?').get(userId);
  if (!user) return null;
  const stepsRow = db.prepare(`SELECT COALESCE(SUM(value),0) AS total FROM activities WHERE user_id = ? AND type='steps'`).get(userId);
  const challengeCount = db.prepare('SELECT COUNT(*) AS n FROM participants WHERE user_id = ?').get(userId).n;
  const earnedBadges = db.prepare('SELECT badge_key FROM badges WHERE user_id = ?').all(userId).map(b => b.badge_key);
  const badges = ALL_BADGE_DEFS.map(b => ({ ...b, earned: earnedBadges.includes(b.key) }));
  return {
    id: user.id, name: user.name, color: user.color,
    totalSteps: stepsRow.total,
    goal: 10000,
    challengeCount,
    badgeCount: earnedBadges.length,
    badges,
  };
}

function getChallenges(userId) {
  const challenges = db.prepare('SELECT * FROM challenges ORDER BY id').all();
  return challenges.map(c => {
    const board = db.prepare(`
      SELECT p.score, u.id as user_id, u.name, u.color
      FROM participants p JOIN users u ON u.id = p.user_id
      WHERE p.challenge_id = ? ORDER BY p.score DESC
    `).all(c.id);
    const joined = board.some(p => p.user_id === userId);
    const rank = joined ? board.findIndex(p => p.user_id === userId) + 1 : null;
    return {
      id: c.id, name: c.name, type: c.type, goal: c.goal, daysLeft: c.days_left,
      participantCount: board.length, joined, rank,
      board: board.map(p => ({ userId: p.user_id, name: p.name, color: p.color, score: p.score })),
    };
  });
}

function getFeed() {
  return db.prepare(`
    SELECT a.id, a.type, a.value, a.logged_at, u.name, u.color
    FROM activities a JOIN users u ON u.id = a.user_id
    ORDER BY a.logged_at DESC LIMIT 10
  `).all();
}

async function router(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const parts = url.pathname.split('/').filter(Boolean);

  if (parts[0] !== 'api') return serveStatic(req, res);

  try {
    // GET /api/users
    if (req.method === 'GET' && parts[1] === 'users') {
      return sendJSON(res, 200, getUsers());
    }

    // GET /api/profile?userId=1
    if (req.method === 'GET' && parts[1] === 'profile') {
      const userId = Number(url.searchParams.get('userId'));
      const profile = getProfile(userId);
      if (!profile) return sendJSON(res, 404, { error: 'User not found' });
      return sendJSON(res, 200, profile);
    }

    // GET /api/challenges?userId=1
    if (req.method === 'GET' && parts[1] === 'challenges') {
      const userId = Number(url.searchParams.get('userId'));
      return sendJSON(res, 200, getChallenges(userId));
    }

    // POST /api/challenges/:id/join   body: { userId }
    if (req.method === 'POST' && parts[1] === 'challenges' && parts[3] === 'join') {
      const challengeId = Number(parts[2]);
      const { userId } = await readBody(req);
      const exists = db.prepare('SELECT 1 FROM participants WHERE challenge_id=? AND user_id=?').get(challengeId, userId);
      if (!exists) {
        db.prepare('INSERT INTO participants (challenge_id, user_id, score) VALUES (?, ?, 0)').run(challengeId, userId);
      }
      const newBadges = checkAndAwardBadges(userId);
      return sendJSON(res, 200, { joined: true, newBadges, challenges: getChallenges(userId), profile: getProfile(userId) });
    }

    // GET /api/feed
    if (req.method === 'GET' && parts[1] === 'feed') {
      return sendJSON(res, 200, getFeed());
    }

    // POST /api/activity   body: { userId, type: 'steps'|'minutes', value }
    if (req.method === 'POST' && parts[1] === 'activity') {
      const { userId, type, value } = await readBody(req);
      if (!userId || !type || !value) return sendJSON(res, 400, { error: 'userId, type, and value are required' });

      db.prepare('INSERT INTO activities (user_id, type, value, logged_at) VALUES (?, ?, ?, ?)')
        .run(userId, type, value, new Date().toISOString());

      // update score in every challenge of matching type that this user has joined
      const joined = db.prepare(`
        SELECT p.id, c.type FROM participants p JOIN challenges c ON c.id = p.challenge_id
        WHERE p.user_id = ? AND c.type = ?
      `).all(userId, type);
      const updateScore = db.prepare('UPDATE participants SET score = score + ? WHERE id = ?');
      joined.forEach(row => updateScore.run(value, row.id));

      const newBadges = checkAndAwardBadges(userId);

      return sendJSON(res, 200, {
        ok: true,
        newBadges,
        profile: getProfile(userId),
        challenges: getChallenges(userId),
        feed: getFeed(),
      });
    }

    return sendJSON(res, 404, { error: 'Not found' });
  } catch (err) {
    console.error(err);
    return sendJSON(res, 500, { error: 'Server error', detail: String(err.message || err) });
  }
}

const server = http.createServer((req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    });
    return res.end();
  }
  router(req, res);
});

server.listen(PORT, () => {
  console.log(`Huddle server running at http://localhost:${PORT}`);
});
