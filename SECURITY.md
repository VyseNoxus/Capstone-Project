# Security Notes

## Implemented

- JWT-protected API routes use role checks and short-lived (8 hour) signed tokens. Production-style startup requires `JWT_SECRET` to be configured and at least 32 characters long.
- Demo identities are created only when `DEMO_MODE=true` and `NODE_ENV=development`. They are neither created nor reset by default.
- Login attempts are limited to 10 per IP per 15 minutes. `/api` has a separate 600-request per 15-minute limit.
- CORS permits only comma-separated `ALLOWED_ORIGINS`; arbitrary browser origins are rejected.
- Uploads are not statically exposed. Authenticated document and evidence download endpoints stream approved files.
- Multipart uploads have a 50 MB limit and validate extension, declared MIME type, empty content, safe server filenames, and signatures for PDF, PNG, JPEG, OLE documents, and OpenXML DOCX/XLSX containers.
- Uploads pass through `FileSecurityScanner`. The current `NoOpScanner` explicitly performs no malware scan.
- Document preview HTML is sanitised with DOMPurify before rendering.
- Login and user creation have strict Zod payload validation. Query and service SQL uses parameterized values; dynamic audit filters use numbered parameters.
- Microsoft Graph uses SPA delegated OAuth/PKCE through MSAL. No Graph client secret is configured in frontend code, and Graph access tokens are not returned by backend APIs.
- `xlsx` was removed in favor of ExcelJS. Legacy `.xls` imports are rejected; `.xlsx` import behavior remains supported.

## Development Limitations

- The application JWT remains in browser `localStorage`. Moving to HttpOnly, Secure, SameSite cookies needs a dedicated authentication/session migration and UAT browser-flow testing.
- The default file scanner is a no-op. UAT/production must configure a real malware-scanning implementation before accepting untrusted files.
- CSP uses Helmet defaults. A tighter CSP for Microsoft authentication, Graph, and document previews should be tested in UAT.
- Existing development tooling retains audit findings, including Jest/Tailwind/Vite dependency trees. These are not exposed in the deployed browser/API runtime but must be upgraded in a separately tested tooling modernization pass.
- Docker Compose intentionally remains a local-development topology. It now requires `DB_PASSWORD` and `JWT_SECRET`, but production needs managed secrets, restricted database/network exposure, TLS, and CI/CD secret injection.

## Operational Configuration

Set `ALLOWED_ORIGINS`, `DB_PASSWORD`, and a random `JWT_SECRET` of at least 32 characters in the environment. Keep `DEMO_MODE=false` outside local development. Values prefixed with `VITE_` are public browser configuration and must never contain secrets.