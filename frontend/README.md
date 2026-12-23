# CCP8 frontend

Run `npm ci` then `npm run dev` from this directory. Open http://localhost:5173 with the backend running on port 5001. Set VITE_API_BASE_URL only if the backend address changes. Never store the grading service API key in frontend variables.

See [setup](../README.md), [page states](../docs/ccp8/pages.md) and [API contracts](../docs/ccp8/api.md). Run `npm run build` and `npm run lint` to verify frontend changes.

In the teacher workspace, reopen a graded sheet under **Saved teacher work** or grade a new one. Use **Edit marks** and **Save marks** on a question. The server returns the revised sheet, including the read-only total and updated topic report. Run `npm test` for print and equation rendering checks.
