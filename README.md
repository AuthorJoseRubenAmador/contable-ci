# Contable CI

**Validate an accounting trial balance (balance de comprobación) on every push or pull request.**

Contable CI is a JavaScript GitHub Action (Node 24, zero dependencies) that checks a trial-balance JSON file in CI:

- **Debits = credits** — exact balance compared in integer cents (no floating-point surprises).
- **Structure** — required fields (`company`, `accounts`, per-account `code`, `name`, `debit`, `credit`), `period` in `YYYY-MM-DD`.
- **Chart of accounts** — account codes must follow the standard 3–6 digit classes `1`–`6` (asset, liability, equity, income, expense, cost); mismatches between the code class and the declared `type` are flagged.
- **Typed errors** — every finding has a machine-readable `code`, the JSON `path` of the offending value, and a human message, printed as GitHub annotations (`::error` / `::warning`).
- **Strict mode** — promote warnings (unknown account codes, class/type mismatches) to errors.

## Usage

```yaml
name: Accounting checks
on:
  push:
    paths:
      - "accounting/**"
  pull_request:

jobs:
  trial-balance:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - name: Validate trial balance
        id: balance
        uses: OWNER/contable-ci@v1   # replace OWNER with the repository owner
        with:
          path: accounting/balance-2026-11.json
          strict: "true"

      - name: Print summary
        run: echo "Totals → ${{ steps.balance.outputs.result }}"
```

## Inputs

| Name | Required | Default | Description |
| --- | --- | --- | --- |
| `path` | ✅ | — | Path to the trial balance JSON file, relative to the repository root (`GITHUB_WORKSPACE`). |
| `strict` | ❌ | `false` | When `true`, warnings (account codes outside the standard chart, class/type mismatches) fail the check. |

## Outputs

| Name | Description |
| --- | --- |
| `result` | JSON summary: `ok`, `strict`, `file`, `errors[]`, `warnings[]`, `totals` (`debits`, `credits`, `difference`) and `accounts`. |

## Error codes

| Code | Meaning |
| --- | --- |
| `ERR_MALFORMED_JSON` | The file is not valid JSON. |
| `ERR_NOT_AN_OBJECT` | The document root is not a JSON object. |
| `ERR_MISSING_FIELD` | A required field is missing (`company`, `accounts`, or `code`/`name`/`debit`/`credit` on an account). |
| `ERR_INVALID_FIELD` | A field has the wrong type or format (e.g. `period.from` not `YYYY-MM-DD`). |
| `ERR_INVALID_AMOUNT` | An amount is not a finite number or is negative. |
| `ERR_DUPLICATE_ACCOUNT` | The same account code appears twice. |
| `ERR_UNKNOWN_ACCOUNT` | Account code outside the standard chart (warning; error in `strict` mode). |
| `ERR_TYPE_MISMATCH` | Account code class disagrees with the declared `type` (warning; error in `strict` mode). |
| `ERR_BALANCE_NOT_EQUAL` | Total debits ≠ total credits. |

## Expected input format

```json
{
  "company": "Acme Trading SRL",
  "period": { "from": "2026-11-01", "to": "2026-11-30" },
  "accounts": [
    { "code": "1101", "name": "Caja", "type": "asset", "debit": 125000.75, "credit": 0 },
    { "code": "4101", "name": "Ventas", "type": "income", "debit": 0, "credit": 125000.75 }
  ]
}
```

`period` and `type` are optional; everything else shown is validated when present. See [`examples/`](examples/) for a balanced and an unbalanced sample.

## Exit behavior

- Exit code `0` when the balance validates (warnings allowed unless `strict: "true"`).
- Exit code `1` on any error: unreadable/missing file, malformed JSON, structural problems, or a balance that does not tie out.

## Development

```bash
node test/run-tests.mjs   # 9 local tests, no dependencies
```

## License

MIT — contributions welcome.