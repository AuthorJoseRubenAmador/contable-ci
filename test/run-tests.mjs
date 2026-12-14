#!/usr/bin/env node
/**
 * Local test suite for Contable CI (no dependencies, run with plain Node).
 *
 * Usage: node test/run-tests.mjs
 *
 * Covers at least: balanced OK, unbalanced, malformed JSON, missing fields,
 * unknown account code, plus strict mode, duplicates and negative amounts.
 */

import { strict as nodeAssert } from "node:assert";
import { validateTrialBalance, validateTrialBalanceText } from "../src/validate.mjs";

let passed = 0;
let failed = 0;
const failures = [];

function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  ok   ${name}`);
  } catch (error) {
    failed += 1;
    failures.push({ name, error });
    console.log(`  FAIL ${name}\n       ${error.message}`);
  }
}

function balancedFixture() {
  return {
    company: "Demo Company SRL",
    period: { from: "2026-01-01", to: "2026-01-31" },
    accounts: [
      { code: "1101", name: "Cash", debit: 1500.5, credit: 0 },
      { code: "4101", name: "Sales revenue", debit: 0, credit: 1500.5 },
    ],
  };
}

console.log("Contable CI test suite");

test("case 1: balanced trial balance passes (debits = credits)", () => {
  const result = validateTrialBalance(balancedFixture());
  nodeAssert.equal(result.ok, true, JSON.stringify(result.errors));
  nodeAssert.equal(result.errors.length, 0);
  nodeAssert.equal(result.totals.debits, 1500.5);
  nodeAssert.equal(result.totals.credits, 1500.5);
  nodeAssert.equal(result.totals.difference, 0);
  nodeAssert.equal(result.accounts, 2);
});

test("case 2: unbalanced trial balance fails with BALANCE_NOT_EQUAL", () => {
  const doc = balancedFixture();
  doc.accounts[0].debit = 2000;
  const result = validateTrialBalance(doc);
  nodeAssert.equal(result.ok, false);
  const finding = result.errors.find(
    (e) => e.code === "ERR_BALANCE_NOT_EQUAL",
  );
  nodeAssert.ok(finding, "expected BALANCE_NOT_EQUAL error");
  nodeAssert.match(finding.message, /debits 2000\.00 != credits 1500\.50/);
  nodeAssert.equal(result.totals.difference, 499.5);
});

test("case 3: malformed JSON fails with MALFORMED_JSON", () => {
  const result = validateTrialBalanceText('{"company": "X", "accounts": [');
  nodeAssert.equal(result.ok, false);
  nodeAssert.equal(result.errors[0].code, "ERR_MALFORMED_JSON");
  nodeAssert.match(result.errors[0].message, /not valid JSON/);
});

test("case 4: missing required fields are reported with paths", () => {
  const result = validateTrialBalance({ accounts: [{ debit: 1, credit: 1 }] });
  nodeAssert.equal(result.ok, false);
  const codes = result.errors.map((e) => e.code);
  nodeAssert.ok(codes.includes("ERR_MISSING_FIELD"), JSON.stringify(result.errors));
  const missing = result.errors.filter((e) => e.code === "ERR_MISSING_FIELD");
  nodeAssert.ok(missing.some((e) => e.path === "$.company"));
  nodeAssert.ok(missing.some((e) => e.path === "$.accounts[0].code"));
  nodeAssert.ok(missing.some((e) => e.path === "$.accounts[0].name"));
});

test("case 5: account outside the standard chart warns (errors in strict mode)", () => {
  const doc = balancedFixture();
  doc.accounts.push({ code: "9901", name: "Weird", debit: 0, credit: 0 });
  const loose = validateTrialBalance(doc);
  nodeAssert.equal(loose.ok, true, JSON.stringify(loose.errors));
  nodeAssert.equal(loose.warnings.length, 1);
  nodeAssert.equal(loose.warnings[0].code, "ERR_UNKNOWN_ACCOUNT");

  const strict = validateTrialBalance(doc, { strict: true });
  nodeAssert.equal(strict.ok, false);
  nodeAssert.ok(
    strict.errors.some((e) => e.code === "ERR_UNKNOWN_ACCOUNT"),
  );
});

test("case 6: duplicate account codes are rejected", () => {
  const doc = balancedFixture();
  doc.accounts.push({ code: "1101", name: "Cash again", debit: 0, credit: 0 });
  const result = validateTrialBalance(doc);
  nodeAssert.equal(result.ok, false);
  nodeAssert.ok(
    result.errors.some((e) => e.code === "ERR_DUPLICATE_ACCOUNT"),
  );
});

test("case 7: non-numeric and negative amounts are typed errors", () => {
  const doc = balancedFixture();
  doc.accounts[0].debit = "1500.50";
  doc.accounts[1].credit = -10;
  const result = validateTrialBalance(doc);
  nodeAssert.equal(result.ok, false);
  const amountErrors = result.errors.filter(
    (e) => e.code === "ERR_INVALID_AMOUNT",
  );
  nodeAssert.equal(amountErrors.length, 2, JSON.stringify(result.errors));
  nodeAssert.equal(amountErrors[0].path, "$.accounts[0].debit");
  nodeAssert.equal(amountErrors[1].path, "$.accounts[1].credit");
});

test("case 8: top-level shape errors (non-object document, accounts not array)", () => {
  const notObject = validateTrialBalance([1, 2, 3]);
  nodeAssert.equal(notObject.ok, false);
  nodeAssert.equal(notObject.errors[0].code, "ERR_NOT_AN_OBJECT");

  const notArray = validateTrialBalance({ company: "X", accounts: "nope" });
  nodeAssert.equal(notArray.ok, false);
  nodeAssert.ok(
    notArray.errors.some(
      (e) => e.code === "ERR_INVALID_FIELD" && e.path === "$.accounts",
    ),
  );
});

test("case 9: class/type mismatch on a valid-shaped account warns", () => {
  const doc = balancedFixture();
  doc.accounts.push({
    code: "2101",
    name: "Loan",
    type: "asset",
    debit: 0,
    credit: 0,
  });
  const result = validateTrialBalance(doc);
  nodeAssert.equal(result.ok, true, JSON.stringify(result.errors));
  nodeAssert.ok(
    result.warnings.some((e) => e.code === "ERR_TYPE_MISMATCH"),
    JSON.stringify(result.warnings),
  );
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;