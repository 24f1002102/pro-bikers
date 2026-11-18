/**
 * Pure, client-side CSV builder for the admin "Accounting export" (docs/orchestration/phase-08-contract.md,
 * "Slice C" item 3). Follows the Zoho Books sales-import column mapping in
 * docs/research/zoho-books-inventory-evaluation.md SS2.3 as closely as this schema allows: every column that
 * needs data this schema doesn't have yet (GST treatment, place of supply, is_inclusive_tax, HSN/SAC, tax ID) is
 * left blank, with a header note so a blank cell is never mistaken for "zero" or "not applicable".
 *
 * Security: every field value is passed through `neutraliseFormulaInjection()` before CSV-escaping, so a
 * customer name, product name or add-on summary that starts with '=', '+', '-', '@', a tab or a carriage return
 * can never be interpreted as a formula by Excel/Sheets/LibreOffice when the file is opened (prefixing a leading
 * apostrophe forces the cell to plain text in every one of those programs). This runs in addition to, not
 * instead of, normal CSV escaping (commas, quotes, embedded newlines).
 *
 * This file never talks to Supabase: it only shapes `AccountingExportRow[]` (the result of the
 * `admin_accounting_export` RPC, src/lib/supabase.ts) into CSV text. `AccountingExport.tsx` is the only caller.
 */
import type { AccountingExportRow } from "./supabase";

export const ACCOUNTING_CSV_HEADER_NOTE =
  "Note: GST Treatment, Place of Supply, Is Inclusive Tax, HSN or SAC and Tax ID are left blank on purpose - " +
  "that data does not exist in this system yet. See docs/research/zoho-books-inventory-evaluation.md section 1 " +
  "(owner questions Q2, Q3, Q9) and supabase/sql/phase-08/README.md \"Zoho next steps\".";

export const ACCOUNTING_CSV_COLUMNS = [
  "Kind",
  "Reference Number",
  "Invoice Date",
  "Customer Name",
  "Customer Email",
  "Customer Phone",
  "Payment Method",
  "Payment Status",
  "GST Treatment",
  "Place of Supply",
  "Is Inclusive Tax",
  "Item Name",
  "Variant / Add-ons",
  "HSN or SAC",
  "Tax ID",
  "Quantity",
  "Rate",
  "Line Total",
  "Invoice Total",
] as const;

/**
 * A leading '=', '+', '-', '@', tab or carriage return makes some spreadsheet programs evaluate a cell as a
 * formula instead of showing it as text (the classic "CSV injection" issue). Prefixing the value with a single
 * quote forces plain-text interpretation; every mainstream spreadsheet program strips that leading apostrophe on
 * display, so a normal (non-malicious) value that happens to start with one of these characters still reads
 * correctly - the apostrophe is never visible to someone opening the file.
 */
export function neutraliseFormulaInjection(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

/**
 * RFC 4180 field escaping: wraps the field in double quotes (doubling any internal quote) whenever it contains a
 * comma, a quote or a newline. Always runs `neutraliseFormulaInjection` first, so an injected-formula value is
 * both defused and correctly quoted (e.g. `=1+1` -> `'=1+1` -> written as `'=1+1` since it has no comma/quote/
 * newline; `=SUM(A1,A2)` -> `'=SUM(A1,A2)` -> quoted as `"'=SUM(A1,A2)"` because of the embedded comma).
 */
export function escapeCsvField(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  const str = neutraliseFormulaInjection(String(value));
  return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

function csvLine(fields: Array<string | number | null | undefined>): string {
  return fields.map(escapeCsvField).join(",");
}

/** One CSV row for a given export line, in `ACCOUNTING_CSV_COLUMNS` order. Exported for the unit tests. */
export function accountingExportRowToCsvFields(row: AccountingExportRow): Array<string | number | null | undefined> {
  return [
    row.kind === "order_line" ? "Order" : "Service",
    row.doc_number,
    row.doc_date,
    row.customer_name,
    row.customer_email ?? "",
    row.customer_phone,
    row.payment_method ?? "",
    row.payment_status ?? "",
    "", // GST Treatment - not captured anywhere in this schema yet
    "", // Place of Supply - would need a structured delivery-address state field
    "", // Is Inclusive Tax - pending owner Q9
    row.item_name,
    row.variant ?? "",
    "", // HSN or SAC - pending owner Q9 / a per-category reference table
    "", // Tax ID - pending owner Q2/Q4
    row.quantity,
    row.unit_price,
    row.line_total,
    row.doc_total,
  ];
}

/**
 * Builds the full CSV text: a leading note row, the column header, then one row per export line. `\r\n` line
 * endings, per RFC 4180 (and what Excel expects on Windows, where the owner is most likely to open this).
 */
export function buildAccountingCsv(rows: AccountingExportRow[]): string {
  const lines = [csvLine([ACCOUNTING_CSV_HEADER_NOTE]), csvLine([...ACCOUNTING_CSV_COLUMNS])];
  for (const row of rows) lines.push(csvLine(accountingExportRowToCsvFields(row)));
  return lines.join("\r\n");
}

/** `accounting-export_<from>_<to>.csv`, e.g. `accounting-export_2026-10-01_2026-10-31.csv`. */
export function accountingCsvFilename(from: string, to: string): string {
  return `accounting-export_${from}_${to}.csv`;
}
