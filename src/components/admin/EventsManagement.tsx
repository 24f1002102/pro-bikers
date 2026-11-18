import { useState, useEffect, useRef } from "react";
import { supabase, CommunityEvent, EventRegistrationParticipant } from "@/lib/supabase";
import { uploadFileToSupabase } from "@/lib/upload";
import { logAdminActivity } from "@/lib/activityLogger";
import { parseRpcError } from "@/lib/cart";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Loader2, Trash2, Calendar, Upload, Users, ChevronDown, ChevronUp, AlertCircle } from "lucide-react";

const EventsManagement = () => {
  const [events, setEvents] = useState<CommunityEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Form fields
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [bannerImage, setBannerImage] = useState("");
  const [faqs, setFaqs] = useState("");
  const [registerDetails, setRegisterDetails] = useState("");
  const [rules, setRules] = useState("");
  const [eventCount, setEventCount] = useState("");
  const [dateRange, setDateRange] = useState("");
  const [location, setLocation] = useState("");
  const [reward, setReward] = useState("");

  // Participants (Phase 8 Slice B: reads `event_registrations` through `admin_event_registrations`, built in
  // parallel by Agent2's Slice C SQL -- never a direct select on the table from this screen).
  const [openParticipantsFor, setOpenParticipantsFor] = useState<string | null>(null);
  const [participantsLoading, setParticipantsLoading] = useState(false);
  const [participantsError, setParticipantsError] = useState<string | null>(null);
  const [participantsByEvent, setParticipantsByEvent] = useState<Record<string, EventRegistrationParticipant[]>>({});

  useEffect(() => {
    fetchEvents();
  }, []);

  const fetchEvents = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const { data, error } = await supabase
        .from("community_events")
        .select("*")
        .order("created_at", { ascending: false });

      if (error) {
        setEvents([]);
        setLoadError("Failed to load community events. Please refresh and try again.");
        return;
      }
      setEvents(data || []);
    } catch (err) {
      console.error("Failed to load community events:", err);
      setEvents([]);
      setLoadError("Failed to load community events. Please refresh and try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleImageFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImage(true);
    try {
      const bannerUrl = await uploadFileToSupabase(file, "events");
      setBannerImage(bannerUrl.url);
      toast.success("Event banner uploaded successfully");
    } catch (err) {
      console.error(err);
      toast.error("Banner upload failed.");
    } finally {
      setUploadingImage(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  /** Creates a community event. Reports real success or failure only -- no local/localStorage fallback and no
   * "created successfully" message when the insert itself failed (Phase 8 Slice B). */
  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !bannerImage.trim() || !description.trim() || !faqs.trim() || !registerDetails.trim() || !rules.trim()) {
      toast.error("Please fill in all the fields including event banner.");
      return;
    }

    setSubmitting(true);
    try {
      const { error } = await supabase
        .from("community_events")
        .insert([{
          name,
          banner_image: bannerImage,
          description,
          faqs,
          register_details: registerDetails,
          rules,
          event_count: eventCount.trim() || null,
          date_range: dateRange.trim() || null,
          location: location.trim() || null,
          reward: reward.trim() || null,
        }]);

      if (error) {
        console.error("Failed to create event:", error);
        toast.error(error.message || "Failed to create the event. Please try again.");
        return;
      }

      toast.success("Event created successfully!");
      await logAdminActivity("CREATE_EVENT", `Created community event "${name}"`);
      setName("");
      setBannerImage("");
      setDescription("");
      setFaqs("");
      setRegisterDetails("");
      setRules("");
      setEventCount("");
      setDateRange("");
      setLocation("");
      setReward("");
      await fetchEvents();
    } catch (err) {
      console.error("Failed to create event:", err);
      toast.error("Failed to create the event. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemoveEvent = async (id: string) => {
    if (!confirm("Are you sure you want to remove this event?")) return;

    try {
      const { error } = await supabase
        .from("community_events")
        .delete()
        .eq("id", id);

      if (error) {
        console.error("Failed to delete event:", error);
        toast.error(error.message || "Failed to remove the event. Please try again.");
        return;
      }

      const deletedEvent = events.find((ev) => ev.id === id);
      const eventLabel = deletedEvent ? `"${deletedEvent.name}"` : `ID ${id}`;
      await logAdminActivity("DELETE_EVENT", `Deleted community event ${eventLabel}`);
      toast.success("Event removed successfully.");
      setEvents((prev) => prev.filter((ev) => ev.id !== id));
    } catch (err) {
      console.error("Failed to delete event:", err);
      toast.error("Failed to remove the event. Please try again.");
    }
  };

  /** Loads (or toggles closed) the participant list/count for one event via `admin_event_registrations`. */
  const toggleParticipants = async (eventId: string) => {
    if (openParticipantsFor === eventId) {
      setOpenParticipantsFor(null);
      return;
    }
    setOpenParticipantsFor(eventId);
    if (participantsByEvent[eventId]) return; // already loaded

    setParticipantsLoading(true);
    setParticipantsError(null);
    const { data, error } = await supabase.rpc("admin_event_registrations", { p_event_id: eventId });
    setParticipantsLoading(false);
    if (error) {
      setParticipantsError(parseRpcError(error.message));
      return;
    }
    setParticipantsByEvent((prev) => ({ ...prev, [eventId]: (data as EventRegistrationParticipant[] | null) || [] }));
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-gray-900 font-heading">Community Events</h2>
        <p className="text-sm text-gray-500 mt-0.5 font-body">
          Manage upcoming community rides, races, and challenges.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Create Event Form */}
        <div className="lg:col-span-1 bg-white border border-gray-200 rounded-xl p-5 shadow-sm space-y-4 h-fit">
          <h3 className="font-heading font-bold text-lg text-gray-900 border-b pb-2">Create New Event</h3>
          <form onSubmit={handleCreateEvent} className="space-y-4">
            <div className="space-y-1">
              <label className="text-xs font-bold text-gray-700 uppercase tracking-wider">Event Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., CC Enduro Series - 2026 - Season 1"
                className="w-full px-3 py-2 border rounded-lg text-sm bg-white focus:outline-none focus:ring-1 focus:ring-gray-900 text-black font-body"
                required
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-gray-700 uppercase tracking-wider block">Event Banner Image</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={bannerImage}
                  onChange={(e) => setBannerImage(e.target.value)}
                  placeholder="Paste banner URL..."
                  className="flex-1 px-3 py-2 border rounded-lg text-sm bg-white focus:outline-none focus:ring-1 focus:ring-gray-900 text-black font-body"
                />
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleImageFileUpload}
                  className="hidden"
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploadingImage}
                  className="shrink-0"
                >
                  {uploadingImage ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                </Button>
              </div>
              {bannerImage && (
                <div className="relative mt-2 border rounded-lg overflow-hidden aspect-video bg-gray-50 max-h-36">
                  <img src={bannerImage} alt="Event banner preview" className="w-full h-full object-cover" />
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-bold text-gray-700 uppercase tracking-wider block font-heading">Calendar Stat Info</label>
                <input
                  type="text"
                  value={eventCount}
                  onChange={(e) => setEventCount(e.target.value)}
                  placeholder="e.g., 4 Events"
                  className="w-full px-3 py-2 border rounded-lg text-sm bg-white focus:outline-none focus:ring-1 focus:ring-gray-900 text-black font-body"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold text-gray-700 uppercase tracking-wider block font-heading">Date Range Stat</label>
                <input
                  type="text"
                  value={dateRange}
                  onChange={(e) => setDateRange(e.target.value)}
                  placeholder="e.g., Apr - Oct 2026"
                  className="w-full px-3 py-2 border rounded-lg text-sm bg-white focus:outline-none focus:ring-1 focus:ring-gray-900 text-black font-body"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-bold text-gray-700 uppercase tracking-wider block font-heading">Location Stat</label>
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="e.g., Chennai & Nearby"
                  className="w-full px-3 py-2 border rounded-lg text-sm bg-white focus:outline-none focus:ring-1 focus:ring-gray-900 text-black font-body"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold text-gray-700 uppercase tracking-wider block font-heading">Reward Stat</label>
                <input
                  type="text"
                  value={reward}
                  onChange={(e) => setReward(e.target.value)}
                  placeholder="e.g., Finisher Medal"
                  className="w-full px-3 py-2 border rounded-lg text-sm bg-white focus:outline-none focus:ring-1 focus:ring-gray-900 text-black font-body"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-gray-700 uppercase tracking-wider">Description</label>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Details of the event..."
                rows={4}
                className="w-full px-3 py-2 border rounded-lg text-sm bg-white focus:outline-none focus:ring-1 focus:ring-gray-900 text-black font-body"
                required
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-gray-700 uppercase tracking-wider">FAQs</label>
              <textarea
                value={faqs}
                onChange={(e) => setFaqs(e.target.value)}
                placeholder="FAQs (one per line or formatted)..."
                rows={3}
                className="w-full px-3 py-2 border rounded-lg text-sm bg-white focus:outline-none focus:ring-1 focus:ring-gray-900 text-black font-body"
                required
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-gray-700 uppercase tracking-wider">Registering Details (Register)</label>
              <textarea
                value={registerDetails}
                onChange={(e) => setRegisterDetails(e.target.value)}
                placeholder="How to register, registration link, cost, dates..."
                rows={3}
                className="w-full px-3 py-2 border rounded-lg text-sm bg-white focus:outline-none focus:ring-1 focus:ring-gray-900 text-black font-body"
                required
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-gray-700 uppercase tracking-wider">Rules</label>
              <textarea
                value={rules}
                onChange={(e) => setRules(e.target.value)}
                placeholder="Event rules, terms, gear requirements..."
                rows={3}
                className="w-full px-3 py-2 border rounded-lg text-sm bg-white focus:outline-none focus:ring-1 focus:ring-gray-900 text-black font-body"
                required
              />
            </div>

            <Button type="submit" disabled={submitting} className="w-full bg-gray-900 hover:bg-gray-800 text-white font-semibold rounded-lg py-2">
              {submitting ? (
                <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Creating Event...</>
              ) : (
                "Create Event"
              )}
            </Button>
          </form>
        </div>

        {/* Existing Events List */}
        <div className="lg:col-span-2 space-y-4">
          <h3 className="font-heading font-bold text-lg text-gray-900">Created Events</h3>
          {loading ? (
            <div className="flex justify-center py-10 text-gray-400">
              <Loader2 className="w-6 h-6 animate-spin mr-2" /> Loading events...
            </div>
          ) : loadError ? (
            <div className="text-center py-12 px-4 border-2 border-dashed border-red-200 rounded-xl bg-red-50 text-red-600">
              <AlertCircle className="w-10 h-10 mx-auto mb-3 opacity-60" />
              <p className="font-semibold font-heading">{loadError}</p>
            </div>
          ) : events.length === 0 ? (
            <div className="text-center py-12 px-4 border-2 border-dashed border-gray-200 rounded-xl bg-white text-gray-400">
              <Calendar className="w-10 h-10 mx-auto mb-3 opacity-50 text-gray-500" />
              <p className="font-semibold text-gray-700 font-heading">No events found</p>
              <p className="text-sm mt-1 text-gray-500 font-body">Create an event using the form to get started</p>
            </div>
          ) : (
            <div className="grid gap-4">
              {events.map((ev) => {
                const isParticipantsOpen = openParticipantsFor === ev.id;
                const participants = ev.id ? participantsByEvent[ev.id] : undefined;
                const registeredCount = participants?.filter((p) => p.status === "registered").length ?? null;
                return (
                  <div key={ev.id} className="border border-gray-200 rounded-xl bg-white p-4 shadow-sm space-y-4">
                    <div className="flex flex-col md:flex-row gap-4 items-start">
                      <div className="w-full md:w-32 aspect-video md:aspect-square rounded-lg overflow-hidden bg-gray-100 shrink-0">
                        <img src={ev.banner_image} alt={ev.name} className="w-full h-full object-cover" />
                      </div>
                      <div className="flex-1 min-w-0 space-y-1">
                        <h4 className="font-heading font-bold text-lg text-gray-900 truncate">{ev.name}</h4>
                        <p className="text-xs text-gray-500 line-clamp-3 font-body">{ev.description}</p>
                        <div className="pt-2 flex flex-wrap gap-2 text-xs font-semibold text-gray-600 font-body">
                          <span className="bg-gray-100 px-2 py-1 rounded">FAQs: {ev.faqs ? "Yes" : "No"}</span>
                          <span className="bg-gray-100 px-2 py-1 rounded">Register: {ev.register_details ? "Yes" : "No"}</span>
                          <span className="bg-gray-100 px-2 py-1 rounded">Rules: {ev.rules ? "Yes" : "No"}</span>
                          {registeredCount !== null && (
                            <span className="bg-blue-50 text-blue-700 px-2 py-1 rounded flex items-center gap-1">
                              <Users className="w-3 h-3" /> {registeredCount} registered
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-col gap-2 shrink-0">
                        <Button
                          onClick={() => ev.id && toggleParticipants(ev.id)}
                          variant="outline"
                          size="sm"
                          className="font-heading font-semibold text-xs px-3 py-1 flex items-center gap-1 cursor-pointer"
                        >
                          <Users className="w-3.5 h-3.5" /> Participants
                          {isParticipantsOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        </Button>
                        <Button
                          onClick={() => handleRemoveEvent(ev.id!)}
                          variant="destructive"
                          size="sm"
                          className="font-heading font-semibold text-xs uppercase px-3 py-1 flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Remove
                        </Button>
                      </div>
                    </div>

                    {isParticipantsOpen && (
                      <div className="border-t border-gray-100 pt-3">
                        {participantsLoading && !participants ? (
                          <div className="flex items-center gap-2 text-gray-400 text-sm">
                            <Loader2 className="w-4 h-4 animate-spin" /> Loading participants...
                          </div>
                        ) : participantsError ? (
                          <p className="text-sm text-red-600 font-body">{participantsError}</p>
                        ) : !participants || participants.length === 0 ? (
                          <p className="text-sm text-gray-500 font-body">No one has registered for this event yet.</p>
                        ) : (
                          <ul className="space-y-1.5 max-h-48 overflow-y-auto">
                            {participants
                              .filter((p) => p.status === "registered")
                              .map((p) => (
                                <li key={p.user_id} className="flex items-center justify-between gap-3 text-sm bg-gray-50 rounded-lg px-3 py-2">
                                  <span className="font-semibold text-gray-800 font-body truncate">{p.full_name || "Unnamed rider"}</span>
                                  <span className="text-gray-500 text-xs font-body truncate">{p.email}</span>
                                </li>
                              ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default EventsManagement;
