
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, Check, CheckCircle, Loader2, MessageSquare, X, XCircle } from "lucide-react";
import { useState } from "react";
import { supabase, ServiceEstimate } from "@/lib/supabase";
import { parseRpcError } from "@/lib/cart";
import { toast } from "sonner";

interface EstimateApprovalProps {
  /** The pending estimate to show, straight from `service_estimates` (see UserDashboard.tsx). */
  estimate: ServiceEstimate;
  /** Called with the server's new request status ("in-service" on approve, "ready" on reject) once the RPC succeeds. */
  onDecided?: (newStatus: string) => void;
}

/**
 * Rewired for Phase 6 (docs/orchestration/phase-04-06-07-contract.md, "Phase 6" -> UserDashboard.tsx): shows a
 * real admin-authored estimate (not a hardcoded number) and calls `customer_decide_estimate` -- never a direct
 * `.update()` -- for both Approve and Reject ("Request Changes" renamed to match the contract's decision shape).
 */
const EstimateApproval = ({ estimate, onDecided }: EstimateApprovalProps) => {
  const [showChangeRequest, setShowChangeRequest] = useState(false);
  const [changeMessage, setChangeMessage] = useState("");
  const [status, setStatus] = useState<"pending" | "approved" | "changes-requested">("pending");
  const [submitting, setSubmitting] = useState(false);

  const decide = async (decision: "approve" | "reject", note?: string) => {
    setSubmitting(true);
    const { data, error } = await supabase.rpc("customer_decide_estimate", {
      p_estimate_id: estimate.id,
      p_decision: decision,
      p_note: note || null,
    });
    setSubmitting(false);
    if (error) {
      toast.error(parseRpcError(error.message));
      return;
    }
    const newStatus = (data as { status?: string } | null)?.status ?? (decision === "approve" ? "in-service" : "ready");
    setStatus(decision === "approve" ? "approved" : "changes-requested");
    setShowChangeRequest(false);
    onDecided?.(newStatus);
  };

  const handleApprove = () => decide("approve");

  const handleRequestChanges = () => {
    if (changeMessage.trim()) {
      decide("reject", changeMessage.trim());
    }
  };

  const total = estimate.total;

  return (
    <Card className="w-full">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <AlertTriangle className="w-5 h-5 text-yellow-500" />
          Service Estimate
        </CardTitle>
        <CardDescription>Please review and approve the estimated cost for your service</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* Line items */}
        {Array.isArray(estimate.items) && estimate.items.length > 0 && (
          <div className="space-y-1.5 bg-muted/50 rounded-lg p-4">
            {estimate.items.map((item, idx) => (
              <div key={idx} className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">{item.description}</span>
                <span className="font-medium">₹{Number(item.amount).toLocaleString("en-IN")}</span>
              </div>
            ))}
          </div>
        )}

        {estimate.note && (
          <div className="bg-muted/30 rounded-lg p-3 text-sm text-muted-foreground italic">"{estimate.note}"</div>
        )}

        {/* Estimated Cost Display */}
        <div className="bg-muted rounded-lg p-6 text-center">
          <p className="text-sm text-muted-foreground mb-2">Estimated Cost</p>
          <motion.p
            className="font-heading text-4xl font-bold text-primary"
            initial={{ scale: 0.8, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: "spring", stiffness: 200 }}
          >
            ₹{total.toLocaleString("en-IN")}
          </motion.p>
          <p className="text-xs text-muted-foreground mt-2">
            Final cost may vary based on actual work required
          </p>
        </div>

        {/* Status Display */}
        <AnimatePresence mode="wait">
          {status === "approved" && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="bg-green-500/10 border border-green-500/20 rounded-lg p-4 text-center"
            >
              <CheckCircle className="w-8 h-8 text-green-500 mx-auto mb-2" />
              <p className="font-medium text-green-600">Estimate Approved!</p>
              <p className="text-sm text-muted-foreground">We'll proceed with the service</p>
            </motion.div>
          )}

          {status === "changes-requested" && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="bg-yellow-500/10 border border-yellow-500/20 rounded-lg p-4 text-center"
            >
              <MessageSquare className="w-8 h-8 text-yellow-500 mx-auto mb-2" />
              <p className="font-medium text-yellow-600">Estimate Rejected</p>
              <p className="text-sm text-muted-foreground">Your bike will be ready for collection as-is</p>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Change Request Form */}
        <AnimatePresence>
          {showChangeRequest && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              className="space-y-4"
            >
              <Textarea
                placeholder="Please describe the changes or concerns you have..."
                value={changeMessage}
                onChange={(e) => setChangeMessage(e.target.value)}
                rows={3}
              />
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  onClick={() => {
                    setShowChangeRequest(false);
                    setChangeMessage("");
                  }}
                  className="flex-1"
                  disabled={submitting}
                >
                  <X className="w-4 h-4 mr-2" />
                  Cancel
                </Button>
                <Button onClick={handleRequestChanges} disabled={!changeMessage.trim() || submitting} className="flex-1">
                  {submitting ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <MessageSquare className="w-4 h-4 mr-2" />}
                  Submit Rejection
                </Button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Action Buttons */}
        {!showChangeRequest && status === "pending" && (
          <div className="grid grid-cols-2 gap-4">
            <Button
              variant="outline"
              onClick={() => setShowChangeRequest(true)}
              disabled={submitting}
              className="border-yellow-500/50 text-yellow-500 hover:bg-yellow-500/10"
            >
              <XCircle className="w-4 h-4 mr-2" />
              Reject
            </Button>
            <Button onClick={handleApprove} disabled={submitting}>
              {submitting ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Check className="w-4 h-4 mr-2" />}
              Approve Service
            </Button>
          </div>
        )}

        {/* Info Note */}
        <div className="text-xs text-muted-foreground text-center">
          <p>By approving, you authorize us to proceed with the service up to the estimated cost.</p>
          <p className="mt-1">Rejecting means the bike goes back to you as-is, with no further work done.</p>
        </div>
      </CardContent>
    </Card>
  );
};

export default EstimateApproval;
