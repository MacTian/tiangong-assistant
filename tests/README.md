# Tests

Run the full local suite from the repository root:

```bash
npm test
npm run validate
```

The tests use Node's built-in `node:test` runner and do not need real cloud credentials.
Cloud function tests load pure helpers from `cloudfunctions/*/lib.js`; page tests use a small
in-memory `Page`/`wx` harness under `tests/helpers/`.
