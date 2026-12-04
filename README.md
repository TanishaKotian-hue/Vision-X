# EcoTrack – full-stack

## Run it
1. Install Node.js LTS from https://nodejs.org (then reopen your terminal).
2. In this folder run:
   npm install
   npm start
3. Open http://localhost:5000

The first start creates `ecotrack.db` and fills it with sample reports and drives.

## What is real now
- Sign up / log in (bcrypt passwords, JWT sessions)
- Reports saved to SQLite, photos stored in /uploads
- Drive sign-ups saved per user, live volunteer counts
- Profile stats come from your own saved reports

## Change a complaint's status (staff)
curl -X PATCH http://localhost:5000/api/reports/1/status -H "Content-Type: application/json" -H "x-admin-key: ecotrack-admin" -d "{\"st\":\"Resolved\"}"
(On Windows PowerShell use curl.exe.) Set ADMIN_KEY and JWT_SECRET environment variables before real use.

## Troubleshooting
- better-sqlite3 fails to install: use Node LTS, delete node_modules, run npm install again.
- Port busy: set PORT=5001 before npm start.
