import { describe, it, expect } from "vitest";
import {
  buildAccountingCsv,
  escapeCsvField,
  neutraliseFormulaInjection,
  accountingCsvFilename,
  ACCOUNTING_CSV_COLUMNS,
  ACCOUNTING_CSV_HEADER_NOTE,
} from "../lib/accountingCsv";
import type { AccountingExportRow } from "../lib/supabase";

const orderRow: AccountingExportRow = {
  kind: "order_line",
  doc_number: "PB-261118-00001",
  doc_date: "2026-11-18",
  customer_name: "Jane Doe",
  customer_email: "jane@example.com",
  customer_phone: "9876543210",
  payment_method: "cod",
  payment_status: "pending",
  item_name: "Trail Helmet",
  variant: "M / Red",
  quantity: 2,
  unit_price: 1500,
  line_total: 3000,
  doc_total: 3000,
};

const serviceRow: AccountingExportRow = {
  kind: "service",
  doc_number: "SR-261118-00001",
  doc_date: "2026-11-18",
  customer_name: "John Rider",
  customer_email: "john@example.com",
  customer_phone: "9000000001",
  payment_method: null,
  payment_status: null,
  item_name: "Safety Check (Hybrid / MTB)",
  variant: "Pickup & delivery, Priority booking",
  quantity: 1,
  unit_price: 798,
  line_total: 798,
  doc_total: 798,
};

describe("neutraliseFormulaInjection", () => {
  it("prefixes a leading '=', '+', '-' or '@' with a single quote", () => {
    expect(neutraliseFormulaInjection("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)");
    expect(neutraliseFormulaInjection("+1234567890")).toBe("'+1234567890");
    expect(neutraliseFormulaInjection("-2+3")).toBe("'-2+3");
    expect(neutraliseFormulaInjection("@cmd|'/c calc'!A0")).toBe("'@cmd|'/c calc'!A0");
  });

  it("prefixes a leading tab or carriage return", () => {
    expect(neutraliseFormulaInjection("\t=1+1")).toBe("'\t=1+1");
    expect(neutraliseFormulaInjection("\r=1+1")).toBe("'\r=1+1");
  });

  it("leaves an ordinary value, including one with '=' or '-' in the middle, unchanged", () => {
    expect(neutraliseFormulaInjection("Jane Doe")).toBe("Jane Doe");
    expect(neutraliseFormulaInjection("a=b")).toBe("a=b");
    expect(neutraliseFormulaInjection("M / Red")).toBe("M / Red");
    expect(neutraliseFormulaInjection("mail-order")).toBe("mail-order");
  });
});

describe("escapeCsvField", () => {
  it("passes through a plain value unescaped", () => {
    expect(escapeCsvField("Jane Doe")).toBe("Jane Doe");
    expect(escapeCsvField(42)).toBe("42");
  });

  it("quotes a value containing a comma", () => {
    expect(escapeCsvField("Chennai, Tamil Nadu")).toBe('"Chennai, Tamil Nadu"');
  });

  it("quotes a value containing a double quote, doubling it", () => {
    expect(escapeCsvField('Say "hello"')).toBe('"Say ""hello"""');
  });

  it("quotes a value containing a newline", () => {
    expect(escapeCsvField("line one\nline two")).toBe('"line one\nline two"');
    expect(escapeCsvField("line one\r\nline two")).toBe('"line one\r\nline two"');
  });

  it("neutralises formula injection before quoting, when the field also needs quoting", () => {
    // '=SUM(A1,A2)' has a comma, so it needs quoting AND the leading apostrophe.
    expect(escapeCsvField("=SUM(A1,A2)")).toBe('"\'=SUM(A1,A2)"');
  });

  it("renders null/undefined as an empty field", () => {
    expect(escapeCsvField(null)).toBe("");
    expect(escapeCsvField(undefined)).toBe("");
  });
});

describe("buildAccountingCsv", () => {
  it("starts with the header note row, then the column header row", () => {
    const csv = buildAccountingCsv([]);
    const lines = csv.split("\r\n");
    expect(lines[0]).toBe(escapeCsvField(ACCOUNTING_CSV_HEADER_NOTE));
    expect(lines[1]).toBe(ACCOUNTING_CSV_COLUMNS.join(","));
  });

  it("leaves every GST/HSN/tax column blank", () => {
    const csv = buildAccountingCsv([orderRow]);
    const dataLine = csv.split("\r\n")[2].split(",");
    const idx = (name: string) => ACCOUNTING_CSV_COLUMNS.indexOf(name as (typeof ACCOUNTING_CSV_COLUMNS)[number]);
    expect(dataLine[idx("GST Treatment")]).toBe("");
    expect(dataLine[idx("Place of Supply")]).toBe("");
    expect(dataLine[idx("Is Inclusive Tax")]).toBe("");
    expect(dataLine[idx("HSN or SAC")]).toBe("");
    expect(dataLine[idx("Tax ID")]).toBe("");
  });

  it("renders an order_line row with every field in the right column", () => {
    const csv = buildAccountingCsv([orderRow]);
    const dataLine = csv.split("\r\n")[2];
    expect(dataLine).toBe(
      [
        "Order",
        "PB-261118-00001",
        "2026-11-18",
        "Jane Doe",
        "jane@example.com",
        "9876543210",
        "cod",
        "pending",
        "",
        "",
        "",
        "Trail Helmet",
        "M / Red",
        "",
        "",
        "2",
        "1500",
        "3000",
        "3000",
      ].join(",")
    );
  });

  it("renders a service row with null payment fields as blank, and quotes the comma-separated add-ons", () => {
    const csv = buildAccountingCsv([serviceRow]);
    const dataLine = csv.split("\r\n")[2];
    // Payment Method/Status are both null -> two consecutive empty fields right after "9000000001,".
    expect(dataLine).toContain("Service,SR-261118-00001,2026-11-18,John Rider,john@example.com,9000000001,,,");
    // The add-ons field contains a comma, so it must be quoted as a single field (not split in two).
    expect(dataLine).toContain('"Pickup & delivery, Priority booking"');
  });

  it("neutralises a formula-injecting customer name or product name end to end", () => {
    const hostile: AccountingExportRow = { ...orderRow, customer_name: "=cmd|' /c calc'!A0", item_name: "+1;DROP TABLE orders" };
    const csv = buildAccountingCsv([hostile]);
    const dataLine = csv.split("\r\n")[2];
    expect(dataLine).toContain("'=cmd|' /c calc'!A0");
    expect(dataLine).toContain("'+1;DROP TABLE orders");
    expect(dataLine).not.toMatch(/(?<!')=cmd/);
  });

  it("produces one line per row, in order, with no header repeated", () => {
    const csv = buildAccountingCsv([orderRow, serviceRow]);
    const lines = csv.split("\r\n");
    expect(lines).toHaveLength(4); // note + header + 2 data rows
    expect(lines[2]).toContain("PB-261118-00001");
    expect(lines[3]).toContain("SR-261118-00001");
  });
});

describe("accountingCsvFilename", () => {
  it("builds a filename from the from/to dates", () => {
    expect(accountingCsvFilename("2026-10-01", "2026-10-31")).toBe("accounting-export_2026-10-01_2026-10-31.csv");
  });
});
