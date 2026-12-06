# Clovercroft save API

A tiny save-game service for Clovercroft. Players pick a name and a 4 to 6 digit PIN, and their finished levels and dog name follow them between devices. It uses only the Python standard library and one SQLite file.

## Endpoints

All JSON, all under `/api`. Send `Authorization: Bearer <token>` where noted.

- `GET /api/health`: `{"ok": true}`
- `POST /api/register` with `{"username", "pin"}`: 201 with `{"token", "username"}`, or 409 `taken`, or 400 with a reason
- `POST /api/login` with `{"username", "pin"}`: 200 with `{"token", "username"}`, 401 `wrong`, or 429 `locked` with `retryAfter` seconds
- `GET /api/progress` (token): `{"completed": [ints], "dogName": "", "lastLevel": int or null}`
- `PUT /api/progress` (token): same shape. Finished levels are merged with what is stored, so an old device never erases progress.
- `POST /api/logout` (token): 204, that token stops working
- `DELETE /api/account` (token): 204, removes the user, progress and tokens

Other paths give 404, wrong methods give 405, a missing or bad token gives 401.

## Rules in short

- Names: 3 to 20 letters, digits, spaces, `_` or `-`, unique ignoring case.
- PINs are hashed with scrypt and a per-user salt. Tokens are stored only as SHA-256 hashes and last 180 days.
- 5 failed logins per name or 20 per IP in 15 minutes locks that name or IP for a while. 10 registrations per IP per hour.
- The client IP is read from the `X-Real-IP` header (set it in the reverse proxy).
- Request bodies are capped at 4 KB. No CORS headers: same origin only.

## Environment

- `SAVE_DB`: database path (default `/data/saves.db`)
- `PORT`: listen port (default `8081`)
- `HOST`: listen address (default `0.0.0.0`)

## Run and test

```bash
python server.py
python -m unittest -v
```

Run the tests from this folder. They start a server on a free port with a temporary database.
