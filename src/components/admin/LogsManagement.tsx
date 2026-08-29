import { useState, useEffect } from "react";
import { 
  fetchAdminActivities, 
  clearAdminActivities, 
  AdminActivityLog 
} from "@/lib/activityLogger";
import { Button } from "@/components/ui/button";
import { 
  Trash2, 
  Search, 
  X, 
  Loader2, 
  Database, 
  ClipboardList, 
  AlertCircle,
  Copy,
  Check,
  Filter
} from "lucide-react";
import { toast } from "sonner";

const ACTION_COLORS: Record<string, string> = {
  CREATE_PRODUCT: "bg-emerald-50 text-emerald-700 border border-emerald-200",
  UPDATE_PRODUCT: "bg-blue-50 text-blue-700 border border-blue-200",
  DELETE_PRODUCT: "bg-red-50 text-red-700 border border-red-200",
  CREATE_SALE: "bg-purple-50 text-purple-700 border border-purple-200",
  UPDATE_SALE: "bg-purple-50 text-purple-700 border border-purple-200",
  DELETE_SALE: "bg-red-50 text-red-700 border border-red-200",
  UPDATE_ORDER: "bg-amber-50 text-amber-700 border border-amber-200",
  REPLY_QUERY: "bg-indigo-50 text-indigo-700 border border-indigo-200",
  REPLY_REVIEW: "bg-pink-50 text-pink-700 border border-pink-200",
  UPDATE_SERVICE: "bg-sky-50 text-sky-700 border border-sky-200",
  CREATE_EVENT: "bg-teal-50 text-teal-700 border border-teal-200",
  DELETE_EVENT: "bg-red-50 text-red-700 border border-red-200",
};

const LOG_SQL = `-- 1. Create the admin_activity_logs table in Supabase SQL Editor
CREATE TABLE IF NOT EXISTS admin_activity_logs (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  admin_email text NOT NULL,
  action text NOT NULL,
  details text NOT NULL,
  created_at timestamp with time zone DEFAULT now()
);

-- 2. Enable RLS and add public access policies
ALTER TABLE admin_activity_logs ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='admin_activity_logs' AND policyname='Allow public all on admin_activity_logs') THEN
    CREATE POLICY "Allow public all on admin_activity_logs" ON admin_activity_logs FOR ALL USING (true) WITH CHECK (true);
  END IF;
END $$;`;

const LogsManagement = () => {
  const [logs, setLogs] = useState<AdminActivityLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [selectedActionFilter, setSelectedActionFilter] = useState("all");
  const [showSqlGuide, setShowSqlGuide] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  useEffect(() => {
    loadLogs();
  }, []);

  const loadLogs = async () => {
    setLoading(true);
    const data = await fetchAdminActivities();
    setLogs(data);
    setLoading(false);
  };

  const handleClearLogs = async () => {
    if (!confirm("Are you sure you want to clear all admin activity logs? This will clear both local storage and database logs.")) return;
    await clearAdminActivities();
    setLogs([]);
    toast.success("Activity logs cleared successfully.");
  };

  const copySql = () => {
    navigator.clipboard.writeText(LOG_SQL);
    setCopiedSql(true);
    toast.success("SQL Query copied to clipboard!");
    setTimeout(() => setCopiedSql(false), 2500);
  };

  const filteredLogs = logs.filter((log) => {
    const matchesSearch = 
      log.details.toLowerCase().includes(search.trim().toLowerCase()) ||
      log.admin_email.toLowerCase().includes(search.trim().toLowerCase()) ||
      log.action.toLowerCase().includes(search.trim().toLowerCase());
    
    const matchesAction = 
      selectedActionFilter === "all" || log.action === selectedActionFilter;
    
    return matchesSearch && matchesAction;
  });

  const getActionBadgeClass = (action: string) => {
    return ACTION_COLORS[action] || "bg-gray-50 text-gray-700 border border-gray-200";
  };

  const formatActionLabel = (action: string) => {
    return action.replace(/_/g, " ");
  };

  return (
    <div className="space-y-6">
      {/* DB Setup Warning/Banner */}
      <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 flex items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <Database className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
          <div>
            <h4 className="text-sm font-bold text-blue-900">
              Admin Logging System Active
            </h4>
            <p className="text-xs text-blue-700 mt-0.5">
              Logs are automatically saved to browser Local Storage as a fallback. To synchronize logs globally across all admin devices, set up the Supabase database table.
            </p>
          </div>
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={() => setShowSqlGuide(true)}
          className="shrink-0 border-blue-300 bg-white text-blue-900 hover:bg-blue-100 text-xs font-semibold"
        >
          Setup Database Log Table
        </Button>
      </div>

      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">Activity Logs</h2>
          <p className="text-sm text-gray-500 mt-0.5">
            Track all product updates, order changes, queries, and administrative events
          </p>
        </div>
        <Button 
          variant="destructive" 
          onClick={handleClearLogs} 
          disabled={logs.length === 0}
          className="gap-2 text-xs font-semibold rounded-xl"
        >
          <Trash2 className="w-4 h-4" /> Clear Logs
        </Button>
      </div>

      {/* Search + Action Filter Row */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search details, admin email, action..."
            className="w-full pl-9 pr-9 py-2.5 border border-gray-300 rounded-xl text-sm focus:outline-none focus:border-gray-500 bg-white"
          />
          {search && (
            <button
              onClick={() => setSearch("")}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
        
        <div className="flex items-center gap-2">
          <Filter className="w-4 h-4 text-gray-400" />
          <select
            value={selectedActionFilter}
            onChange={(e) => setSelectedActionFilter(e.target.value)}
            className="border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-gray-500"
          >
            <option value="all">All Actions</option>
            <optgroup label="Products">
              <option value="CREATE_PRODUCT">Create Product</option>
              <option value="UPDATE_PRODUCT">Update Product</option>
              <option value="DELETE_PRODUCT">Delete Product</option>
            </optgroup>
            <optgroup label="Sales">
              <option value="CREATE_SALE">Create Sale</option>
              <option value="UPDATE_SALE">Update Sale</option>
              <option value="DELETE_SALE">Delete Sale</option>
            </optgroup>
            <optgroup label="Updates & Statuses">
              <option value="UPDATE_ORDER">Update Order</option>
              <option value="UPDATE_SERVICE">Update Service</option>
            </optgroup>
            <optgroup label="Replies & Events">
              <option value="REPLY_QUERY">Reply to Query</option>
              <option value="REPLY_REVIEW">Reply to Review</option>
              <option value="CREATE_EVENT">Create Event</option>
              <option value="DELETE_EVENT">Delete Event</option>
            </optgroup>
          </select>
        </div>
      </div>

      {/* Logs List */}
      {loading ? (
        <div className="flex flex-col items-center justify-center py-20 text-muted-foreground">
          <Loader2 className="w-8 h-8 animate-spin text-primary mb-3" />
          <span>Loading activity logs...</span>
        </div>
      ) : filteredLogs.length === 0 ? (
        <div className="bg-white border border-gray-200 rounded-2xl p-12 text-center text-gray-400 flex flex-col items-center">
          <ClipboardList className="w-12 h-12 mb-3 text-gray-300" />
          <h3 className="font-semibold text-gray-700">No activity logs found</h3>
          <p className="text-xs text-gray-500 mt-1 max-w-sm">
            {search || selectedActionFilter !== "all" 
              ? "Try adjusting your search query or action filter."
              : "Logs will appear here once administrative actions are performed in the admin portal."}
          </p>
        </div>
      ) : (
        <div className="bg-white border border-gray-200 rounded-2xl overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-gray-50 text-[10px] font-heading font-black uppercase tracking-wider text-gray-400 border-b border-gray-200">
                  <th className="py-3 px-5">Time</th>
                  <th className="py-3 px-5">Admin</th>
                  <th className="py-3 px-5">Action</th>
                  <th className="py-3 px-5">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-150">
                {filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-gray-50/50 transition-colors">
                    <td className="py-3.5 px-5 text-xs text-gray-400 font-medium whitespace-nowrap">
                      {new Date(log.created_at).toLocaleString("en-IN", {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                    </td>
                    <td className="py-3.5 px-5 text-xs text-gray-900 font-semibold font-body whitespace-nowrap">
                      {log.admin_email}
                    </td>
                    <td className="py-3.5 px-5 whitespace-nowrap">
                      <span className={`inline-flex px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${getActionBadgeClass(log.action)}`}>
                        {formatActionLabel(log.action)}
                      </span>
                    </td>
                    <td className="py-3.5 px-5 text-xs text-gray-600 font-body leading-normal">
                      {log.details}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SQL Setup Guide Modal */}
      {showSqlGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between p-5 border-b border-gray-200 bg-gray-50">
              <h3 className="font-bold text-gray-900 text-sm flex items-center gap-2">
                <Database className="w-5 h-5 text-primary" />
                Setup Supabase Logs Table
              </h3>
              <button onClick={() => setShowSqlGuide(false)} className="text-gray-400 hover:text-gray-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            
            <div className="p-5 overflow-y-auto space-y-4 text-xs text-gray-600">
              <p>
                To enable persistent administrative logs across all devices, paste and execute the following SQL code in your Supabase SQL Editor:
              </p>
              
              <div className="relative">
                <pre className="bg-gray-950 text-gray-100 p-4 rounded-xl font-mono text-[10px] overflow-x-auto leading-relaxed max-h-[300px]">
                  {LOG_SQL}
                </pre>
                <button
                  onClick={copySql}
                  className="absolute top-3 right-3 p-2 bg-white/10 hover:bg-white/20 text-white rounded-lg transition-all"
                  title="Copy SQL Query"
                >
                  {copiedSql ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>

              <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                <p className="text-[10px] text-blue-800">
                  This SQL script creates the <code className="bg-blue-100 font-mono px-1 rounded">admin_activity_logs</code> table and adds Row Level Security policies allowing public select and inserts, so logs can be logged from the client application.
                </p>
              </div>
            </div>
            
            <div className="p-4 border-t border-gray-100 bg-gray-50 flex justify-end">
              <Button onClick={() => setShowSqlGuide(false)} size="sm" className="rounded-xl">
                Close
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default LogsManagement;
