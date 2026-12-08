Browser smoke test (Playwright, headless Chrome). Runs the full flow: signup → project → blueprint
upload → revisions/compare/duplicate → PDF upload → sample model → 3D studio material edit →
save revision → geometry edit → walk mode → dashboard. Screenshots go to /tmp/shots.

    npm i -D playwright-core   # once
    node e2e/smoke.mjs          # from the repo root, with API on :8000 and web on :3000

Set `executablePath` in the script to your Chrome/Chromium binary.
