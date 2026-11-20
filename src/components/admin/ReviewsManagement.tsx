import { useEffect, useState } from "react";
import { supabase, ProductReview } from "@/lib/supabase";
import { logAdminActivity } from "@/lib/activityLogger";
import { toast } from "sonner";
import { Star, Loader2, Send, RefreshCw, Eye, EyeOff, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";

const StarDisplay = ({ rating }: { rating: number }) => (
  <div className="flex gap-0.5">
    {[1, 2, 3, 4, 5].map((s) => (
      <Star key={s} className={`w-3.5 h-3.5 ${rating >= s ? "text-yellow-400 fill-yellow-400" : "text-gray-200"}`} />
    ))}
  </div>
);

/**
 * P9-09: `product_reviews.is_approved` is added by Agent2's phase-09 SQL (default `false`, existing rows
 * backfilled to `true`). This admin view treats a row with no `is_approved` value yet (schema not applied
 * live, or a column the fake/mocked client doesn't return) as approved, matching that backfill.
 */
type AdminProductReview = ProductReview & { is_approved?: boolean };
const isApproved = (r: AdminProductReview) => r.is_approved !== false;

const ReviewsManagement = () => {
  const [reviews, setReviews] = useState<AdminProductReview[]>([]);
  const [loading, setLoading] = useState(true);
  const [replyText, setReplyText] = useState<Record<string, string>>({});
  const [sending, setSending] = useState<Record<string, boolean>>({});
  const [moderating, setModerating] = useState<Record<string, boolean>>({});
  const [showPendingOnly, setShowPendingOnly] = useState(false);

  useEffect(() => {
    fetchReviews();
  }, []);

  const fetchReviews = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("product_reviews")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) toast.error("Failed to load reviews.");
    setReviews(data || []);
    setLoading(false);
  };

  const handleReply = async (review: ProductReview) => {
    const reply = replyText[review.id!]?.trim();
    if (!reply) {
      toast.error("Please enter a reply.");
      return;
    }
    setSending((s) => ({ ...s, [review.id!]: true }));

    // Saving the reply is all the client does: the notify_review_reply trigger queues the customer email in the
    // notification outbox (sent server-side; its status is visible in Admin -> Notifications). `.select("id")`
    // makes an update that RLS silently filtered out (0 rows) show up as a failure instead of a false success.
    const { data, error } = await supabase
      .from("product_reviews")
      .update({ admin_reply: reply, replied_at: new Date().toISOString() })
      .eq("id", review.id!)
      .select("id");

    if (error || !data || data.length === 0) {
      toast.error("Failed to save the reply. Please check you are signed in as an admin and try again.");
      setSending((s) => ({ ...s, [review.id!]: false }));
      return;
    }

    toast.success("Reply saved. The reviewer will be emailed shortly.");
    await logAdminActivity("REPLY_REVIEW", `Replied to review by "${review.customer_name}" on product "${review.product_name}" (Rating: ${review.rating} Stars)`);
    setReplyText((r) => ({ ...r, [review.id!]: "" }));
    setSending((s) => ({ ...s, [review.id!]: false }));
    fetchReviews();
  };

  /** P9-09: admin approve/hide toggle. A direct update to is_approved, which the existing admin UPDATE policy allows. */
  const toggleApproval = async (review: AdminProductReview) => {
    const nextApproved = !isApproved(review);
    setModerating((s) => ({ ...s, [review.id!]: true }));

    const { data, error } = await supabase
      .from("product_reviews")
      .update({ is_approved: nextApproved })
      .eq("id", review.id!)
      .select("id");

    if (error || !data || data.length === 0) {
      toast.error("Failed to update moderation status. Please check you are signed in as an admin and try again.");
      setModerating((s) => ({ ...s, [review.id!]: false }));
      return;
    }

    toast.success(nextApproved ? "Review approved and now visible to customers." : "Review hidden from customers.");
    await logAdminActivity(
      nextApproved ? "APPROVE_REVIEW" : "HIDE_REVIEW",
      `${nextApproved ? "Approved" : "Hid"} the review by "${review.customer_name}" on product "${review.product_name}"`
    );
    setModerating((s) => ({ ...s, [review.id!]: false }));
    fetchReviews();
  };

  const pendingCount = reviews.filter((r) => !isApproved(r)).length;
  const visibleReviews = showPendingOnly ? reviews.filter((r) => !isApproved(r)) : reviews;

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-gray-500 py-12 justify-center">
        <Loader2 className="w-5 h-5 animate-spin" /> Loading reviews...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-xl font-bold text-gray-900">Customer Reviews</h2>
          <p className="text-sm text-gray-500 mt-0.5">
            {reviews.length} total review{reviews.length !== 1 ? "s" : ""}
            {pendingCount > 0 && (
              <span className="ml-2 text-amber-600 font-semibold">
                · {pendingCount} pending moderation
              </span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant={showPendingOnly ? "default" : "outline"}
            size="sm"
            onClick={() => setShowPendingOnly((v) => !v)}
            className="gap-2"
          >
            <ShieldCheck className="w-4 h-4" />
            {showPendingOnly ? `Showing Pending (${pendingCount})` : `Pending (${pendingCount})`}
          </Button>
          <Button variant="outline" size="sm" onClick={fetchReviews} className="gap-2">
            <RefreshCw className="w-4 h-4" /> Refresh
          </Button>
        </div>
      </div>

      {visibleReviews.length === 0 ? (
        <div className="bg-white border border-gray-200 rounded-xl p-12 text-center text-gray-400">
          <Star className="w-10 h-10 mx-auto mb-3 opacity-30" />
          <p className="font-medium">{showPendingOnly ? "No reviews awaiting moderation" : "No reviews yet"}</p>
        </div>
      ) : (
        <div className="space-y-4">
          {visibleReviews.map((review) => (
            <div key={review.id} className="bg-white border border-gray-200 rounded-xl p-6 space-y-4">
              {/* Review header */}
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-3 flex-wrap">
                    <p className="font-semibold text-gray-900">{review.customer_name}</p>
                    <StarDisplay rating={review.rating} />
                    {review.admin_reply && (
                      <span className="text-xs bg-green-100 text-green-700 font-semibold px-2 py-0.5 rounded-full">
                        Replied
                      </span>
                    )}
                    {!isApproved(review) && (
                      <span className="text-xs bg-amber-100 text-amber-700 font-semibold px-2 py-0.5 rounded-full">
                        Pending moderation
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-gray-400 mt-0.5">
                    {review.customer_email} · {new Date(review.created_at!).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
                  </p>
                </div>
                <div className="text-right shrink-0 flex flex-col items-end gap-2">
                  <div>
                    <p className="text-xs font-semibold text-gray-500">Product</p>
                    <p className="text-sm font-medium text-gray-800 max-w-[160px] truncate">{review.product_name}</p>
                  </div>
                  <Button
                    size="sm"
                    variant={isApproved(review) ? "outline" : "default"}
                    onClick={() => toggleApproval(review)}
                    disabled={moderating[review.id!]}
                    className="gap-1.5 text-xs h-8"
                  >
                    {moderating[review.id!] ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : isApproved(review) ? (
                      <EyeOff className="w-3.5 h-3.5" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" />
                    )}
                    {isApproved(review) ? "Hide" : "Approve"}
                  </Button>
                </div>
              </div>

              {/* Review text */}
              <div className="bg-gray-50 rounded-lg p-4">
                <p className="text-sm text-gray-700 leading-relaxed">{review.review_text}</p>
              </div>

              {/* Existing reply */}
              {review.admin_reply && (
                <div className="pl-4 border-l-2 border-blue-400 bg-blue-50 rounded-r-lg py-2 pr-3">
                  <p className="text-xs font-bold text-blue-700 mb-1">Your Reply</p>
                  <p className="text-sm text-gray-700">{review.admin_reply}</p>
                  <p className="text-xs text-gray-400 mt-1">
                    {review.replied_at && new Date(review.replied_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
                  </p>
                </div>
              )}

              {/* Reply form */}
              <div className="space-y-2">
                <label className="text-xs font-semibold text-gray-500 uppercase tracking-wide">
                  {review.admin_reply ? "Update Reply" : "Reply to Customer"}
                </label>
                <textarea
                  rows={3}
                  value={replyText[review.id!] || ""}
                  onChange={(e) => setReplyText((r) => ({ ...r, [review.id!]: e.target.value }))}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:border-gray-400 resize-none"
                  placeholder={review.admin_reply ? "Write an updated reply..." : "Write a reply to this review..."}
                />
                <div className="flex justify-end">
                  <Button
                    size="sm"
                    onClick={() => handleReply(review)}
                    disabled={sending[review.id!] || !replyText[review.id!]?.trim()}
                    className="gap-2"
                  >
                    {sending[review.id!] ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Send className="w-4 h-4" />
                    )}
                    Send Reply
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default ReviewsManagement;
