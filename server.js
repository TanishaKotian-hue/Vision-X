const express = require('express'), cors = require('cors'), Database = require('better-sqlite3');
const multer = require('multer'), bcrypt = require('bcryptjs'), jwt = require('jsonwebtoken');
const path = require('path'), fs = require('fs');

const PORT = process.env.PORT || 5000;
const SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';
const ADMIN_KEY = process.env.ADMIN_KEY || 'ecotrack-admin';
const CATS = ['Plastic', 'Organic', 'Electronic', 'Hazardous', 'Construction', 'Mixed'];
const STATUSES = ['Pending', 'In Progress', 'Resolved'];

fs.mkdirSync(path.join(__dirname, 'uploads'), { recursive: true });
const db = new Database(path.join(__dirname, 'ecotrack.db'));
db.pragma('journal_mode = WAL');
db.exec(`
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, email TEXT UNIQUE, hash TEXT);
CREATE TABLE IF NOT EXISTS reports(id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT, cat TEXT, loc TEXT, city TEXT,
  st TEXT DEFAULT 'Pending', date TEXT, x REAL, y REAL, descr TEXT, img TEXT, user_id INTEGER);
CREATE TABLE IF NOT EXISTS drives(id INTEGER PRIMARY KEY, t TEXT, d TEXT, v TEXT, o TEXT, n INTEGER, g INTEGER);
CREATE TABLE IF NOT EXISTS joins(user_id INTEGER, drive_id INTEGER, PRIMARY KEY(user_id, drive_id));
`);

// Seed sample data on first run
if (!db.prepare('SELECT COUNT(*) c FROM reports').get().c) {
  const ins = db.prepare('INSERT INTO reports(title,cat,loc,city,st,date,x,y,descr) VALUES(?,?,?,?,?,?,?,?,?)');
  [
    ['Overflowing bins at market gate', 'Mixed', 'Hampankatta Market Rd', 'Pending', '2 Dec 2026', 34, 40, 'Bins have not been cleared for four days; waste is spilling onto the road.'],
    ['Plastic dumped near lake', 'Plastic', 'Kadri Park Lake Rd', 'In Progress', '1 Dec 2026', 52, 24, 'Bags of plastic bottles and wrappers left along the lakeside walkway.'],
    ['Abandoned e-waste pile', 'Electronic', 'Bejai Main Rd', 'Pending', '30 Nov 2026', 44, 34, 'Old monitors and cables dumped beside the footpath.'],
    ['Construction debris blocking drain', 'Construction', 'Falnir Junction', 'In Progress', '29 Nov 2026', 28, 52, 'Broken tiles and cement bags are blocking a storm drain.'],
    ['Fruit waste outside vendor lane', 'Organic', 'Central Market Lane', 'Resolved', '27 Nov 2026', 38, 46, 'Rotting fruit attracting stray animals. Cleared by the municipal team.'],
    ['Syringes found near park bench', 'Hazardous', 'Pandeshwar Park', 'In Progress', '26 Nov 2026', 24, 30, 'Used medical waste found near the children’s play area.'],
    ['Roadside garbage burning', 'Mixed', 'Surathkal Beach Rd', 'Pending', '25 Nov 2026', 70, 14, 'Garbage being burned at night, causing heavy smoke.'],
    ['Plastic cups after weekend fair', 'Plastic', 'Lalbagh Ground', 'Resolved', '22 Nov 2026', 58, 56, 'Cleanup completed by volunteers and the ward team.'],
  ].forEach(r => ins.run(r[0], r[1], r[2], 'Mangaluru', r[3], r[4], r[5], r[6], r[7]));
  const d = db.prepare('INSERT INTO drives(id,t,d,v,o,n,g) VALUES(?,?,?,?,?,?,?)');
  d.run(1, 'Kadri Lake Cleanup', 'Sat 12 Dec, 7:00 AM', 'Kadri Park Gate 2', 'Green Mangaluru Collective', 48, 60);
  d.run(2, 'Beach Sweep at Surathkal', 'Sun 13 Dec, 6:30 AM', 'Surathkal Beach', 'Coastal Care Volunteers', 92, 120);
  d.run(3, 'E-Waste Collection Day', 'Sat 19 Dec, 10:00 AM', 'Town Hall Lawn', 'Ward 21 Residents', 23, 40);
  d.run(4, 'Market Lane Clean Sprint', 'Sun 20 Dec, 8:00 AM', 'Central Market', 'Traders’ Association', 31, 50);
}

const app = express();
app.use(cors());
app.use(express.json());
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

const upload = multer({
  storage: multer.diskStorage({
    destination: path.join(__dirname, 'uploads'),
    filename: (req, file, cb) => cb(null, Date.now() + '-' + Math.round(Math.random() * 1e6) + path.extname(file.originalname).toLowerCase()),
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(file.mimetype.startsWith('image/') ? null : new Error('Only image files are allowed.'), file.mimetype.startsWith('image/')),
});

// Auth helpers
const sign = u => jwt.sign({ id: u.id }, SECRET, { expiresIn: '7d' });
function readToken(req) {
  const h = req.headers.authorization || '';
  if (!h.startsWith('Bearer ')) return null;
  try { return jwt.verify(h.slice(7), SECRET).id; } catch { return null; }
}
const optionalAuth = (req, res, next) => { req.uid = readToken(req); next(); };
const requireAuth = (req, res, next) => {
  req.uid = readToken(req);
  req.uid ? next() : res.status(401).json({ error: 'Please log in to continue.' });
};

const toReport = (r, uid) => ({ id: r.id, title: r.title, cat: r.cat, loc: r.loc, city: r.city, st: r.st, date: r.date,
  x: r.x, y: r.y, desc: r.descr, img: r.img, mine: !!uid && r.user_id === uid });
const toDrive = (d, uid) => ({
  id: d.id, t: d.t, d: d.d, v: d.v, o: d.o, g: d.g,
  n: d.n + db.prepare('SELECT COUNT(*) c FROM joins WHERE drive_id=?').get(d.id).c,
  j: !!uid && !!db.prepare('SELECT 1 FROM joins WHERE user_id=? AND drive_id=?').get(uid, d.id),
});

app.get('/api/health', (req, res) => res.json({ ok: true }));

app.post('/api/auth/register', (req, res) => {
  const { name = '', email = '', password = '' } = req.body;
  if (name.trim().length < 2) return res.status(400).json({ error: 'Enter your full name.' });
  if (!/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
  if (password.length < 6) return res.status(400).json({ error: 'Use at least 6 characters for the password.' });
  if (db.prepare('SELECT 1 FROM users WHERE email=?').get(email.toLowerCase())) return res.status(409).json({ error: 'That email is already registered. Log in instead.' });
  const id = db.prepare('INSERT INTO users(name,email,hash) VALUES(?,?,?)').run(name.trim(), email.toLowerCase(), bcrypt.hashSync(password, 10)).lastInsertRowid;
  res.json({ token: sign({ id }), user: { name: name.trim(), email: email.toLowerCase() } });
});

app.post('/api/auth/login', (req, res) => {
  const { email = '', password = '' } = req.body;
  const u = db.prepare('SELECT * FROM users WHERE email=?').get(email.toLowerCase());
  if (!u || !bcrypt.compareSync(password, u.hash)) return res.status(401).json({ error: 'Email or password is incorrect.' });
  res.json({ token: sign(u), user: { name: u.name, email: u.email } });
});

app.get('/api/me', requireAuth, (req, res) => {
  const u = db.prepare('SELECT name,email FROM users WHERE id=?').get(req.uid);
  u ? res.json(u) : res.status(401).json({ error: 'Session expired. Log in again.' });
});

app.get('/api/reports', optionalAuth, (req, res) =>
  res.json(db.prepare('SELECT * FROM reports ORDER BY id DESC').all().map(r => toReport(r, req.uid))));

app.post('/api/reports', requireAuth, upload.single('image'), (req, res) => {
  const loc = (req.body.loc || '').trim(), cat = req.body.cat, desc = (req.body.desc || '').trim();
  if (loc.length < 3) return res.status(400).json({ error: 'Enter the location.' });
  if (!CATS.includes(cat)) return res.status(400).json({ error: 'Choose a valid category.' });
  if (desc.length < 15) return res.status(400).json({ error: 'Describe the issue in at least 15 characters.' });
  const title = desc.slice(0, 38) + (desc.length > 38 ? '…' : '');
  const date = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const img = req.file ? '/uploads/' + req.file.filename : null;
  const id = db.prepare('INSERT INTO reports(title,cat,loc,city,date,x,y,descr,img,user_id) VALUES(?,?,?,?,?,?,?,?,?,?)')
    .run(title, cat, loc, 'Mangaluru', date, 20 + Math.random() * 60, 15 + Math.random() * 40, desc, img, req.uid).lastInsertRowid;
  res.status(201).json(toReport(db.prepare('SELECT * FROM reports WHERE id=?').get(id), req.uid));
});

// Staff route: update a complaint's status (send header x-admin-key)
app.patch('/api/reports/:id/status', (req, res) => {
  if (req.headers['x-admin-key'] !== ADMIN_KEY) return res.status(403).json({ error: 'Not allowed.' });
  if (!STATUSES.includes(req.body.st)) return res.status(400).json({ error: 'Invalid status.' });
  const r = db.prepare('UPDATE reports SET st=? WHERE id=?').run(req.body.st, req.params.id);
  r.changes ? res.json({ ok: true }) : res.status(404).json({ error: 'Report not found.' });
});

app.get('/api/drives', optionalAuth, (req, res) =>
  res.json(db.prepare('SELECT * FROM drives ORDER BY id').all().map(d => toDrive(d, req.uid))));

app.post('/api/drives/:id/join', requireAuth, (req, res) => {
  const d = db.prepare('SELECT * FROM drives WHERE id=?').get(req.params.id);
  if (!d) return res.status(404).json({ error: 'Drive not found.' });
  const has = db.prepare('SELECT 1 FROM joins WHERE user_id=? AND drive_id=?').get(req.uid, d.id);
  has ? db.prepare('DELETE FROM joins WHERE user_id=? AND drive_id=?').run(req.uid, d.id)
      : db.prepare('INSERT INTO joins VALUES(?,?)').run(req.uid, d.id);
  res.json(toDrive(d, req.uid));
});

// Serve the frontend
app.use(express.static(path.join(__dirname, 'public')));

// JSON error handler (covers upload errors)
app.use((err, req, res, next) => res.status(400).json({ error: err.message || 'Something went wrong.' }));

app.listen(PORT, () => console.log(`EcoTrack running at http://localhost:${PORT}`));
