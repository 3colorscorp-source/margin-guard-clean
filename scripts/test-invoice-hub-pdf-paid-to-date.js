#!/usr/bin/env node
/**
 * Email and download PDFs must keep the project deposit.
 * A progress or material invoice with nothing paid on that invoice
 * still prints the project paid-to-date. A known deposit is never
 * replaced with $0. The complete summary still includes Contract total.
 * Run: node scripts/test-invoice-hub-pdf-paid-to-date.js
 */
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const app = fs.readFileSync(path.join(ROOT, "public/js/app.js"), "utf8");

let passed = 0;
function ok(label, cond) {
  assert.ok(cond, label);
  passed += 1;
  console.log("PASS " + label);
}
function eq(label, a, b) {
  assert.strictEqual(a, b, label + " expected " + JSON.stringify(b) + " got " + JSON.stringify(a));
  passed += 1;
  console.log("PASS " + label);
}

function extractFunction(source, name) {
  const asyncAt = source.indexOf("async function " + name);
  const plainAt = source.indexOf("function " + name);
  const start = asyncAt >= 0 ? asyncAt : plainAt;
  assert.ok(start >= 0, "missing " + name);
  const brace = source.indexOf("{", start);
  let depth = 0;
  for (let i = brace; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error("unclosed " + name);
}

function finiteNumber(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

let ledgerPaid = 0;
let ledgerThrows = false;
function hubRowIsProjectPaymentInvoice(row) {
  return row && row.kind === "progress";
}
function hubRowIsMaterialCostInvoice(row) {
  return row && row.kind === "material";
}
async function hubRowResolveProjectPaymentTotals() {
  if (ledgerThrows) throw new Error("ledger down");
  return { paidToDate: ledgerPaid };
}

const paidFn = eval("(" + extractFunction(app, "hubInvoicePdfPaidToDate") + ")");
const remainFn = eval("(" + extractFunction(app, "hubInvoicePdfRemainingBalance") + ")");

async function main() {
  ok(
    "pdf paid-to-date uses the project ledger helper",
    /paidToDate:\s*await hubInvoicePdfPaidToDate\(row\)/.test(app)
  );
  ok(
    "pdf does not print only this invoice's own paid",
    !/paidToDate:\s*finiteNumber\(row\?\.paid/.test(app)
  );
  ok(
    "progress and material invoices both use the project deposit",
    /hubRowIsProjectPaymentInvoice\(row\) \|\| hubRowIsMaterialCostInvoice\(row\)/.test(app)
  );
  ok(
    "a project deposit is never replaced by a smaller invoice paid",
    /return Math\.max\(projectPaid, onThisInvoice\)/.test(app)
  );
  ok(
    "complete pdf still prints the contract total line",
    /contractTotalLabel:\s*"Contract total"/.test(app)
  );
  ok(
    "pdf remaining stays this invoice balance",
    /remainingBalance:\s*hubInvoicePdfRemainingBalance\(row, sendExtras\.extraDue\)/.test(app)
  );

  ledgerPaid = 8755;
  ledgerThrows = false;
  eq(
    "progress invoice with nothing paid on it still shows the 8755 deposit",
    await paidFn({ kind: "progress", paid: 0 }),
    8755
  );
  eq(
    "material invoice keeps the 8755 deposit",
    await paidFn({ kind: "material", paid: 8755 }),
    8755
  );

  ledgerPaid = 0;
  eq(
    "a zero ledger does not wipe a deposit already on the material invoice",
    await paidFn({ kind: "material", paid: 8755 }),
    8755
  );

  ledgerThrows = true;
  eq(
    "a missing ledger keeps the deposit already on the invoice",
    await paidFn({ kind: "progress", paid: 8755 }),
    8755
  );

  ledgerThrows = false;
  ledgerPaid = 8755;
  eq(
    "an unrelated invoice does not borrow the project deposit",
    await paidFn({ kind: "other", paid: 0 }),
    0
  );
  eq(
    "pdf remaining is this invoice balance, not the contract left over",
    remainFn({ balance: 965.23 }, 0),
    965.23
  );
  eq(
    "progress remaining stays the progress amount",
    remainFn({ balance: 8795 }, 0),
    8795
  );

  console.log(passed + " passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
