# Sarkari Result Portal — Full Stack (Node.js + Express + Admin Panel)

## Folder Structure
- `server.js` — Express REST API backend (`GET/POST/PUT/DELETE /api/posts`, Admin Auth)
- `data/posts.json` — Database file storing all jobs, results, admit cards, and updates
- `public/index.html` — Your main Sarkari Result website frontend
- `public/admin.html` — Protected Admin Panel to publish, edit & delete posts
- `.env.example` — Environment variables (`PORT`, `ADMIN_PASSWORD`)

## Local Run (Apne PC par kaise chalayein)
1. Node.js (v18+) install hona chahiye.
2. Zip extract karein aur folder mein terminal kholein:
   ```bash
   npm install
   npm start
   ```
3. Browser mein kholein:
   - Website: `http://localhost:3000`
   - Admin Panel: `http://localhost:3000/admin.html` (Default password: `SarkariAdmin@2027`)

## Live Hosting (Free Options)
- **Render.com / Railway.app**: Folder ko GitHub par push karein, Start Command `npm start` set karein, aur Environment Variable mein strong `ADMIN_PASSWORD` add karein.
