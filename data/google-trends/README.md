# Fictional Google Trends sample for end-to-end tests

This sample is entirely fictional. It is not data downloaded from Google Trends and it is never written to a migration. `scripts/e2e-environment-setup.ts` loads it into the local D1 database used by the end-to-end tests, under the search term 漫画 that the book categories map to.

Regenerate the sample with `node scripts/generate-fictional-google-trends-sample.mjs`.
