import { useMemo, useState } from "react";
import { toast } from "sonner";
import { supabase, type AccountingExportRow } from "@/lib/supabase";
import { parseRpcError } from "@/lib/cart";
import { buildAccountingCsv, accountingCsvFilename } from "@/lib/accountingCsv";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Download, FileSpreadsheet, Loader2 } from "lucide-react";

/** `YYYY-MM-DD` in the browser's local time (never `toISOString()`, which converts to UTC and can land on the
 * wrong calendar day near midnight). */
const fmtLocal = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Default range: the whole of last calendar month. */
function lastMonthRange(): { from: string; to: string } {
  const now = new Date();
  const firstOfThisMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const lastOfPrevMonth = new Date(firstOfThisMonth.getTime() - 1);
  const firstOfPrevMonth = new Date(lastOfPrevMonth.getFullYear(), lastOfPrevMonth.getMonth(), 1);
  return { from: fmtLocal(firstOfPrevMonth), to: fmtLocal(lastOfPrevMonth) };
}

const currency = (n: number) => `Rs. ${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const AccountingExport = () => {
  const initial = useMemo(lastMonthRange, []);
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<AccountingExportRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const totalAmount = useMemo(() => (rows ?? []).reduce((sum, r) => sum + Number(r.line_total ?? 0), 0), [rows]);
  const orderLineCount = useMemo(() => (rows ?? []).filter((r) => r.kind === "order_line").length, [rows]);
  const serviceCount = useMemo(() => (rows ?? []).filter((r) => r.kind === "service").length, [rows]);

  const fetchRows = async (): Promise<AccountingExportRow[] | null> => {
    setLoading(true);
    setError(null);
    try {
      const { data, error: rpcError } = await supabase.rpc("admin_accounting_export", { p_from: from, p_to: to });
      if (rpcError) {
        const message = parseRpcError(rpcError.message);
        setError(message);
        toast.error(message);
        setRows(null);
        return null;
      }
      const result = (data ?? []) as AccountingExportRow[];
      setRows(result);
      return result;
    } catch {
      const message = "Something went wrong. Please try again.";
      setError(message);
      toast.error(message);
      setRows(null);
      return null;
    } finally {
      setLoading(false);
    }
  };

  const handlePreview = async () => {
    const result = await fetchRows();
    if (result) toast.success(result.length ? `Found ${result.length} line(s).` : "No delivered orders or services in this range.");
  };

  const handleDownload = async () => {
    const result = await fetchRows();
    if (!result) return;
    if (result.length === 0) {
      toast.info("Nothing to export for this range.");
      return;
    }
    const csv = buildAccountingCsv(result);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = accountingCsvFilename(from, to);
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${result.length} line(s).`);
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-gray-900 font-heading">Accounting Export</h2>
        <p className="text-sm text-gray-500 mt-0.5 font-body">
          Download a CSV of delivered orders and completed services for Zoho Books (manual import, see
          "Zoho next steps" in the handoff).
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base font-heading">Date range</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap items-end gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="accounting-export-from">From</Label>
            <Input id="accounting-export-from" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="w-44" />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="accounting-export-to">To</Label>
            <Input id="accounting-export-to" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className="w-44" />
          </div>
          <Button variant="outline" onClick={handlePreview} disabled={loading}>
            {loading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <FileSpreadsheet className="w-4 h-4 mr-2" />}
            Preview
          </Button>
          <Button onClick={handleDownload} disabled={loading}>
            {loading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Download className="w-4 h-4 mr-2" />}
            Download CSV
          </Button>
        </CardContent>
      </Card>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 text-red-700 text-sm px-4 py-3">{error}</div>
      )}

      {rows !== null && !error && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base font-heading">
              {rows.length} line{rows.length === 1 ? "" : "s"} ({orderLineCount} order, {serviceCount} service) &middot;{" "}
              {currency(totalAmount)}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {rows.length === 0 ? (
              <p className="text-sm text-gray-500">No delivered orders or completed services in this range.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-gray-500 border-b border-gray-200">
                      <th className="py-2 pr-4">Kind</th>
                      <th className="py-2 pr-4">Reference</th>
                      <th className="py-2 pr-4">Date</th>
                      <th className="py-2 pr-4">Customer</th>
                      <th className="py-2 pr-4">Item</th>
                      <th className="py-2 pr-4 text-right">Qty</th>
                      <th className="py-2 pr-4 text-right">Line Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, i) => (
                      <tr key={`${r.kind}-${r.doc_number}-${i}`} className="border-b border-gray-100">
                        <td className="py-2 pr-4 capitalize">{r.kind === "order_line" ? "Order" : "Service"}</td>
                        <td className="py-2 pr-4">{r.doc_number}</td>
                        <td className="py-2 pr-4">{r.doc_date}</td>
                        <td className="py-2 pr-4">{r.customer_name}</td>
                        <td className="py-2 pr-4">
                          {r.item_name}
                          {r.variant ? <span className="text-gray-400"> ({r.variant})</span> : null}
                        </td>
                        <td className="py-2 pr-4 text-right">{r.quantity}</td>
                        <td className="py-2 pr-4 text-right">{currency(Number(r.line_total))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
};

export default AccountingExport;
