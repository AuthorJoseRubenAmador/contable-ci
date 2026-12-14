/**
 * Contable CI — trial balance validator (zero dependencies).
 *
 * Validates an accounting trial balance (balance de comprobación) JSON file:
 *   - debits must equal credits (exact, compared in integer cents)
 *   - required structure (company/period/accounts, per-account fields)
 *   - account codes must follow a standard 6-digit-class chart (1-6 prefix)
 *   - duplicated codes, non-numeric or negative amounts
 *
 * Every finding carries a machine-readable `code`, a `path` to the offending
 * JSON location and a human message, so CI logs and annotations are precise.
 */

/** @typedef {{code: string, path: string, message: string}} Finding */

export const ERROR_CODES = Object.freeze({
  MALFORMED_JSON: "ERR_MALFORMED_JSON",
  NOT_AN_OBJECT: "ERR_NOT_AN_OBJECT",
  MISSING_FIELD: "ERR_MISSING_FIELD",
  INVALID_FIELD: "ERR_INVALID_FIELD",
  INVALID_AMOUNT: "ERR_INVALID_AMOUNT",
  DUPLICATE_ACCOUNT: "ERR_DUPLICATE_ACCOUNT",
  UNKNOWN_ACCOUNT: "ERR_UNKNOWN_ACCOUNT",
  TYPE_MISMATCH: "ERR_TYPE_MISMATCH",
  BALANCE_NOT_EQUAL: "ERR_BALANCE_NOT_EQUAL",
});

/** Top-level classes of the standard chart of accounts (plan contable). */
const ACCOUNT_CLASSES = Object.freeze({
  1: "asset",
  2: "liability",
  3: "equity",
  4: "income",
  5: "expense",
  6: "cost",
});

const REQUIRED_ACCOUNT_FIELDS = ["code", "name", "debit", "credit"];
const REQUIRED_ROOT_FIELDS = ["company", "accounts"];

/** Round to integer cents so binary floats cannot fake a balanced total. */
function toCents(value) {
  return Math.round(value * 100);
}

function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function findAccountClass(code) {
  const match = /^([1-6])/u.exec(String(code));
  return match ? ACCOUNT_CLASSES[match[1]] : undefined;
}

/**
 * Validate a parsed trial balance document.
 *
 * @param {unknown} document Parsed JSON value.
 * @param {{strict?: boolean}} [options] Strict mode turns warnings into errors.
 * @returns {{ok: boolean, errors: Finding[], warnings: Finding[], totals: {debits: number, credits: number, difference: number}, accounts: number}}
 */
export function validateTrialBalance(document, options = {}) {
  const strict = options.strict === true;
  /** @type {Finding[]} */
  const errors = [];
  /** @type {Finding[]} */
  const warnings = [];
  const totals = { debits: 0, credits: 0, difference: 0 };

  const error = (code, path, message) => errors.push({ code, path, message });
  const warn = (code, path, message) => {
    const finding = { code, path, message };
    if (strict) errors.push(finding);
    else warnings.push(finding);
  };

  if (!isPlainObject(document)) {
    error(
      ERROR_CODES.NOT_AN_OBJECT,
      "$",
      "The trial balance must be a JSON object with company and accounts.",
    );
    return { ok: false, errors, warnings, totals, accounts: 0 };
  }

  for (const field of REQUIRED_ROOT_FIELDS) {
    if (document[field] === undefined || document[field] === null) {
      error(
        ERROR_CODES.MISSING_FIELD,
        `$.${field}`,
        `Required field "${field}" is missing.`,
      );
    }
  }

  if (typeof document.company !== "string" || document.company.trim() === "") {
    if (document.company !== undefined) {
      error(
        ERROR_CODES.INVALID_FIELD,
        "$.company",
        'Field "company" must be a non-empty string.',
      );
    }
  }

  if (document.period !== undefined) {
    const period = document.period;
    if (!isPlainObject(period)) {
      error(
        ERROR_CODES.INVALID_FIELD,
        "$.period",
        'Field "period" must be an object like {"from":"YYYY-MM-DD","to":"YYYY-MM-DD"}.',
      );
    } else {
      for (const bound of ["from", "to"]) {
        const value = period[bound];
        if (value !== undefined && !/^\d{4}-\d{2}-\d{2}$/u.test(String(value))) {
          error(
            ERROR_CODES.INVALID_FIELD,
            `$.period.${bound}`,
            `Field "period.${bound}" must use the YYYY-MM-DD format.`,
          );
        }
      }
    }
  }

  const accounts = document.accounts;
  if (accounts !== undefined && accounts !== null && !Array.isArray(accounts)) {
    error(
      ERROR_CODES.INVALID_FIELD,
      "$.accounts",
      'Field "accounts" must be an array of account objects.',
    );
  }

  if (Array.isArray(accounts)) {
    if (accounts.length === 0) {
      error(
        ERROR_CODES.INVALID_FIELD,
        "$.accounts",
        'Field "accounts" must contain at least one account.',
      );
    }

    const seen = new Map();
    let debitCents = 0;
    let creditCents = 0;

    accounts.forEach((account, index) => {
      const path = `$.accounts[${index}]`;
      if (!isPlainObject(account)) {
        error(
          ERROR_CODES.INVALID_FIELD,
          path,
          "Each account must be an object.",
        );
        return;
      }

      for (const field of REQUIRED_ACCOUNT_FIELDS) {
        if (account[field] === undefined || account[field] === null) {
          error(
            ERROR_CODES.MISSING_FIELD,
            `${path}.${field}`,
            `Account is missing required field "${field}".`,
          );
        }
      }

      const code = account.code;
      if (code !== undefined && code !== null) {
        if (typeof code !== "string" && typeof code !== "number") {
          error(
            ERROR_CODES.INVALID_FIELD,
            `${path}.code`,
            'Field "code" must be a string or a number.',
          );
        } else {
          const key = String(code).trim();
          if (key === "") {
            error(
              ERROR_CODES.INVALID_FIELD,
              `${path}.code`,
              'Field "code" must not be empty.',
            );
          } else {
            if (seen.has(key)) {
              error(
                ERROR_CODES.DUPLICATE_ACCOUNT,
                `${path}.code`,
                `Duplicate account code "${key}" (first seen at ${seen.get(key)}).`,
              );
            } else {
              seen.set(key, path);
            }
            if (!/^[1-6]\d{2,5}$/u.test(key)) {
              warn(
                ERROR_CODES.UNKNOWN_ACCOUNT,
                `${path}.code`,
                `Account code "${key}" is outside the standard chart of accounts (expected a 3-6 digit code starting with 1-6).`,
              );
            } else {
              const expectedClass = ACCOUNT_CLASSES[key[0]];
              const declared = account.type;
              if (
                typeof declared === "string" &&
                declared.trim() !== "" &&
                declared.trim().toLowerCase() !== expectedClass
              ) {
                warn(
                  ERROR_CODES.TYPE_MISMATCH,
                  `${path}.type`,
                  `Account "${key}" starts with ${key[0]} (${expectedClass}) but declares type "${declared}".`,
                );
              }
            }
          }
        }
      }

      if (account.name !== undefined && typeof account.name !== "string") {
        error(
          ERROR_CODES.INVALID_FIELD,
          `${path}.name`,
          'Field "name" must be a string.',
        );
      }

      for (const side of ["debit", "credit"]) {
        const value = account[side];
        if (value === undefined || value === null) continue;
        if (typeof value !== "number" || !Number.isFinite(value)) {
          error(
            ERROR_CODES.INVALID_AMOUNT,
            `${path}.${side}`,
            `Field "${side}" must be a finite number (got ${JSON.stringify(value)}).`,
          );
        } else if (value < 0) {
          error(
            ERROR_CODES.INVALID_AMOUNT,
            `${path}.${side}`,
            `Field "${side}" must not be negative (got ${value}).`,
          );
        } else if (Number.isFinite(value)) {
          if (side === "debit") debitCents += toCents(value);
          else creditCents += toCents(value);
        }
      }
    });

    totals.debits = debitCents / 100;
    totals.credits = creditCents / 100;
    totals.difference = (debitCents - creditCents) / 100;

    if (debitCents !== creditCents) {
      error(
        ERROR_CODES.BALANCE_NOT_EQUAL,
        "$.accounts",
        `Trial balance does not balance: debits ${totals.debits.toFixed(2)} != credits ${totals.credits.toFixed(2)} (difference ${totals.difference.toFixed(2)}).`,
      );
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    totals,
    accounts: Array.isArray(accounts) ? accounts.length : 0,
  };
}

/**
 * Parse raw file contents and validate them.
 *
 * @param {string} raw File contents.
 * @param {{strict?: boolean}} [options]
 */
export function validateTrialBalanceText(raw, options = {}) {
  let document;
  try {
    document = JSON.parse(raw);
  } catch (parseError) {
    return {
      ok: false,
      errors: [
        {
          code: ERROR_CODES.MALFORMED_JSON,
          path: "$",
          message: `File is not valid JSON: ${parseError.message}`,
        },
      ],
      warnings: [],
      totals: { debits: 0, credits: 0, difference: 0 },
      accounts: 0,
    };
  }
  return validateTrialBalance(document, options);
}