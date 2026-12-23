# Lutoria AI

A cinematic color grading studio featuring a linear-light WebGL2 engine (with WebGL1 and Canvas 2D fallbacks), custom `.cube` 3D LUT support, instant reference matching, and server-side Gemini AI image grading.

## Run Locally

**Prerequisites:** Node.js 22+

1. Install dependencies:
   `npm install`
2. Set `GEMINI_API_KEY` in `.env.local` (or in **Settings > Secrets** when hosted). See `.env.example` for the variable name.
3. Start development server:
   `npm run dev`
4. Production build & server:
   `npm run build && npm start`

When `GEMINI_API_KEY` is configured on the server, selecting any preset or **Instant Match** invokes the server-side `/api/gemini/grade` route and displays the newly graded frame in the comparison viewer. On any API error, exact details are shown with options to retry or switch to local WebGL grading.
