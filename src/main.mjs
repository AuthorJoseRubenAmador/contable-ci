#!/usr/bin/env node
/**
 * GitHub Action entry point for Contable CI.
 *
 * Reads the `path` and `strict` inputs (GitHub exposes them as INPUT_PATH /
 * INPUT_STRICT environment variables), validates the trial balance and:
 *   - writes a `result` JSON summary to GITHUB_OUTPUT (if present)
 *   - prints an annotated log (warning/error annotations via ::error/::warning)
 *   - exits 1 when validation fails, 0 otherwise
 */

import { appendFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { validateTrialBalanceText } from "./validate.mjs";

function input(name) {
  return process.env[`INPUT_${name.toUpperCase()}`] ?? "";
}

function annotation(kind, finding) {
  const text = `[${finding.code}] ${finding.path}: ${finding.message}`
    .replaceAll("%", "%25")
    .replaceAll("\r", "%0D")
    .replaceAll("\n", "%0A");
  console.log(`::${kind} title=Contable CI ${finding.code}::${text}`);
}

function run() {
  const path = input("path").trim();
  const strict = input("strict").trim().toLowerCase() === "true";

  if (path === "") {
    console.error(
      "[ERR_MISSING_INPUT] input \"path\" is required (path to the trial balance JSON file).",
    );
    process.exitCode = 1;
    return;
  }

  const filePath = resolve(process.env.GITHUB_WORKSPACE ?? process.cwd(), path);
  let raw;
  try {
    raw = readFileSync(filePath, "utf8");
  } catch (readError) {
    console.error(
      `[ERR_INVALID_FIELD] $.: cannot read trial balance file "${path}": ${readError.message}`,
    );
    process.exitCode = 1;
    return;
  }

  const result = validateTrialBalanceText(raw, { strict });
  const summary = {
    ok: result.ok,
    strict,
    file: path,
    errors: result.errors,
    warnings: result.warnings,
    totals: result.totals,
    accounts: result.accounts,
  };

  console.log(
    `Contable CI: validated ${path} — ${result.accounts} account(s), ` +
      `debits ${result.totals.debits.toFixed(2)}, credits ${result.totals.credits.toFixed(2)}, ` +
      `difference ${result.totals.difference.toFixed(2)} (strict: ${strict}).`,
  );
  for (const finding of result.warnings) annotation("warning", finding);
  for (const finding of result.errors) annotation("error", finding);

  if (result.ok) {
    console.log("Contable CI: trial balance OK (debits = credits).");
  } else {
    console.error(
      `Contable CI: FAILED with ${result.errors.length} error(s).`,
    );
    process.exitCode = 1;
  }

  const encoded = JSON.stringify(summary).replaceAll("%", "%25")
    .replaceAll("\r", "%0D").replaceAll("\n", "%0A");
  if (process.env.GITHUB_OUTPUT) {
    try {
      appendFileSync(process.env.GITHUB_OUTPUT, `result=${encoded}\n`);
    } catch (outputError) {
      console.log(`::warning::could not write to GITHUB_OUTPUT: ${outputError.message}`);
      console.log(`result=${encoded}`);
    }
  } else {
    console.log(`result=${encoded}`);
  }
}

run();