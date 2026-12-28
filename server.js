const express = require('express');
const cors = require('cors');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');

const app = express();
const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'SarkariAdmin@2027';
const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_KEY = process.env.SUPABASE_KEY || '';
const DATA_FILE = path.join(__dirname, 'data', 'posts.json');

const useSupabase = Boolean(SUPABASE_URL && SUPABASE_KEY);
const supabase = useSupabase
  ? createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } })
  : null;

// In-memory session tokens (for multi-instance prod, use Redis/JWT)
const activeTokens = new Set();

app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));
app.get('/admin.html', (req, res) => res.sendFile(path.join(__dirname, 'admin.html')));
// --- Field mapping helpers (DB snake_case <-> API camelCase) ---
function fromDbRow(row) {
  return {
    id: row.id,
    title: row.title,
    category: row.category,
    org: row.org || 'Official Board',
    lastDate: row.last_date || 'Open',
    badge: row.badge || '',
    summary: row.summary || '',
    ageLimit: row.age_limit || 'As per official rules',
    eligibility: row.eligibility || 'Refer to official notification',
    url: row.url || 'https://www.sarkariresult.com/',
    updated: row.updated_at
      ? new Date(row.updated_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' })
      : 'Recently Updated'
  };
}

function toDbRow(p) {
  return {
    id: p.id,
    title: p.title,
    category: p.category,
    org: p.org || 'Official Board',
    last_date: p.lastDate || 'Open',
    badge: ['NEW', 'OUT', ''].includes(p.badge) ? p.badge : '',
    summary: p.summary || '',
    age_limit: p.ageLimit || 'As per official notification rules',
    eligibility: p.eligibility || 'Refer to official notification',
    url: (p.url && /^https?:\/\//i.test(p.url)) ? p.url.trim() : 'https://www.sarkariresult.com/',
    updated_at: new Date().toISOString()
  };
}

// --- Local JSON fallback helpers ---
function readLocalPosts() {
  try {
    if (!fs.existsSync(DATA_FILE)) return [];
    return JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8'));
  } catch (err) {
    console.error('Error reading local posts:', err);
    return [];
  }
}

function writeLocalPosts(posts) {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  fs.writeFileSync(DATA_FILE, JSON.stringify(posts, null, 2), 'utf-8');
}

// --- Unified Storage Layer ---
async function listPosts() {
  if (useSupabase) {
    const { data, error } = await supabase
      .from('posts')
      .select('*')
      .order('updated_at', { ascending: false });
    if (error) throw error;
    return (data || []).map(fromDbRow);
  }
  return readLocalPosts();
}

async function getPostById(id) {
  if (useSupabase) {
    const { data, error } = await supabase.from('posts').select('*').eq('id', id).maybeSingle();
    if (error) throw error;
    return data ? fromDbRow(data) : null;
  }
  return readLocalPosts().find(p => p.id === id) || null;
}

async function createPost(post) {
  if (useSupabase) {
    const { data, error } = await supabase.from('posts').insert(toDbRow(post)).select().single();
    if (error) throw error;
    return fromDbRow(data);
  }
  const posts = readLocalPosts();
  posts.unshift(post);
  writeLocalPosts(posts);
  return post;
}

async function updatePost(id, patch) {
  if (useSupabase) {
    const dbPatch = { updated_at: new Date().toISOString() };
    if (patch.title !== undefined) dbPatch.title = String(patch.title).trim();
    if (patch.category !== undefined) dbPatch.category = String(patch.category).trim();
    if (patch.org !== undefined) dbPatch.org = String(patch.org).trim();
    if (patch.lastDate !== undefined) dbPatch.last_date = String(patch.lastDate).trim();
    if (patch.badge !== undefined) dbPatch.badge = ['NEW', 'OUT', ''].includes(patch.badge) ? patch.badge : '';
    if (patch.summary !== undefined) dbPatch.summary = String(patch.summary).trim();
    if (patch.ageLimit !== undefined) dbPatch.age_limit = String(patch.ageLimit).trim();
    if (patch.eligibility !== undefined) dbPatch.eligibility = String(patch.eligibility).trim();
    if (patch.url !== undefined && /^https?:\/\//i.test(patch.url)) dbPatch.url = patch.url.trim();

    const { data, error } = await supabase.from('posts').update(dbPatch).eq('id', id).select().maybeSingle();
    if (error) throw error;
    return data ? fromDbRow(data) : null;
  }
  const posts = readLocalPosts();
  const idx = posts.findIndex(p => p.id === id);
  if (idx === -1) return null;
  const allowed = ['title', 'category', 'org', 'lastDate', 'badge', 'summary', 'url', 'ageLimit', 'eligibility'];
  for (const k of allowed) {
    if (patch[k] !== undefined) posts[idx][k] = patch[k];
  }
  posts[idx].updated = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' });
  writeLocalPosts(posts);
  return posts[idx];
}

async function deletePost(id) {
  if (useSupabase) {
    const { error, count } = await supabase.from('posts').delete({ count: 'exact' }).eq('id', id);
    if (error) throw error;
    return (count || 0) > 0;
  }
  const posts = readLocalPosts();
  const next = posts.filter(p => p.id !== id);
  if (next.length === posts.length) return false;
  writeLocalPosts(next);
  return true;
}

// --- Auth Middleware ---
function requireAdmin(req, res, next) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token || !activeTokens.has(token)) {
    return res.status(401).json({ error: 'Unauthorized: Invalid or missing admin token' });
  }
  next();
}

// --- Routes ---
app.get('/api/health', async (req, res) => {
  try {
    const posts = await listPosts();
    res.json({ ok: true, storage: useSupabase ? 'supabase' : 'local-json', count: posts.length });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.get('/api/posts', async (req, res) => {
  try {
    let posts = await listPosts();
    const { category, q, badge } = req.query;
    if (category && category !== 'all') posts = posts.filter(p => p.category === category);
    if (badge === 'true') posts = posts.filter(p => Boolean(p.badge));
    if (q && q.trim()) {
      const query = q.trim().toLowerCase();
      posts = posts.filter(p =>
        (p.title || '').toLowerCase().includes(query) ||
        (p.org || '').toLowerCase().includes(query) ||
        (p.summary || '').toLowerCase().includes(query)
      );
    }
    res.json({ posts });
  } catch (err) {
    console.error('GET /api/posts error:', err);
    res.status(500).json({ error: 'Database error while fetching posts' });
  }
});

app.get('/api/posts/:id', async (req, res) => {
  try {
    const post = await getPostById(req.params.id);
    if (!post) return res.status(404).json({ error: 'Post not found' });
    res.json({ post });
  } catch (err) {
    res.status(500).json({ error: 'Database error' });
  }
});

app.post('/api/admin/login', (req, res) => {
  const { password } = req.body || {};
  if (!password || password !== ADMIN_PASSWORD) {
    return res.status(401).json({ error: 'Wrong admin password' });
  }
  const token = crypto.randomBytes(24).toString('hex');
  activeTokens.add(token);
  res.json({ token });
});

app.post('/api/admin/logout', requireAdmin, (req, res) => {
  const token = (req.headers.authorization || '').slice(7).trim();
  activeTokens.delete(token);
  res.json({ ok: true });
});

app.post('/api/posts', requireAdmin, async (req, res) => {
  try {
    const { title, category, org, lastDate, badge, summary, url, ageLimit, eligibility } = req.body || {};
    if (!title || !category) return res.status(400).json({ error: 'title and category are required' });
    const newPost = {
      id: 'post-' + Date.now(),
      title: String(title).trim(),
      category: String(category).trim(),
      org: String(org || 'Official Board').trim(),
      lastDate: String(lastDate || 'Open').trim(),
      badge: ['NEW', 'OUT', ''].includes(badge) ? badge : '',
      summary: String(summary || 'Read full official notification before applying.').trim(),
      ageLimit: String(ageLimit || 'As per official notification rules').trim(),
      eligibility: String(eligibility || 'Refer to official notification').trim(),
      url: (url && /^https?:\/\//i.test(url)) ? url.trim() : 'https://www.sarkariresult.com/',
      updated: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' })
    };
    const saved = await createPost(newPost);
    res.status(201).json({ post: saved });
  } catch (err) {
    console.error('POST /api/posts error:', err);
    res.status(500).json({ error: 'Database error while creating post' });
  }
});

app.put('/api/posts/:id', requireAdmin, async (req, res) => {
  try {
    const updated = await updatePost(req.params.id, req.body || {});
    if (!updated) return res.status(404).json({ error: 'Post not found' });
    res.json({ post: updated });
  } catch (err) {
    console.error('PUT /api/posts error:', err);
    res.status(500).json({ error: 'Database error while updating post' });
  }
});

app.delete('/api/posts/:id', requireAdmin, async (req, res) => {
  try {
    const ok = await deletePost(req.params.id);
    if (!ok) return res.status(404).json({ error: 'Post not found' });
    res.json({ ok: true });
  } catch (err) {
    console.error('DELETE /api/posts error:', err);
    res.status(500).json({ error: 'Database error while deleting post' });
  }
});

app.listen(PORT, () => {
  console.log(`Sarkari Result Portal running at http://localhost:${PORT}`);
  console.log(`Storage mode: ${useSupabase ? 'Supabase PostgreSQL' : 'Local JSON (data/posts.json)'}`);
  console.log(`Admin Panel: http://localhost:${PORT}/admin.html`);
});
