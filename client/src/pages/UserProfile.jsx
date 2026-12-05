import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { fetchVideos, deleteVideo, updateUserProfile } from "../services/api";
import {
  Video,
  MoreVertical,
  Trash2,
  Pencil,
  X,
  Loader2,
  Camera,
  Plus,
  Lock,
  Globe,
  Clock,
  EyeOff,
  AlertCircle,
  Search,
  LayoutGrid,
  List,
  BarChart3,
  Film,
  Info,
} from "lucide-react";

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

const ACC = "#a78bfa"; // violet to cyan is the only colour family used
const HI = "linear-gradient(180deg,#a78bfa 0%,#38bdf8 62%,rgba(56,189,248,.10) 100%)";
const LO = "linear-gradient(180deg,rgba(255,255,255,.34) 0%,rgba(255,255,255,.03) 100%)";
const niceMax = (m) => {
  const p = Math.pow(10, Math.floor(Math.log10(m)));
  const f = m / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
};

const compactNumber = new Intl.NumberFormat("en", { notation: "compact" });
const fmt = (n) => compactNumber.format(n || 0);

const formatDate = (d) =>
  d
    ? new Date(d).toLocaleDateString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
      })
    : "";

const thumbUrl = (url) =>
  url
    ?.replace("/upload/", "/upload/so_25p,w_480,ar_16:9,c_fill,q_auto,f_auto/")
    .replace(/\.[^/.]+$/, ".jpg");

/*
  BUG FIX: "public videos showing Private".
  Before, any visibility value the UI didn't know exactly ("Public", "PUBLIC",
  true, "published"...) fell back to the PRIVATE badge. Now we normalise every
  shape the backend might send, and unknown values fall back to PUBLIC.
*/
const statusOf = (v) => {
  if (v.isProcessed === false) return "processing";
  if (v.isPublic === true) return "public";
  if (v.isPrivate === true || v.isPublic === false) return "private";

  const raw = v.visibility ?? v.status ?? v.privacy;
  if (raw === true) return "public";
  if (raw === false) return "private";

  const s = String(raw ?? "").toLowerCase().trim();
  if (["private", "draft", "hidden"].includes(s)) return "private";
  if (["schedule", "scheduled", "scheduling"].includes(s)) return "schedule";
  if (s === "unlisted") return "unlisted";
  return "public";
};

const styles = `
@import url('https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500;12..96,600;12..96,700&family=Hanken+Grotesk:wght@400;500;600&display=swap');

.pf-root    { font-family: 'Hanken Grotesk', ui-sans-serif, system-ui, sans-serif; }
.pf-display { font-family: 'Bricolage Grotesque', 'Hanken Grotesk', ui-sans-serif, sans-serif; }

@keyframes tab-in    { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
@keyframes pop-in    { from { opacity: 0; transform: translateY(-4px) scale(.97); } to { opacity: 1; transform: none; } }
@keyframes modal-in  { from { opacity: 0; transform: translateY(8px) scale(.97); } to { opacity: 1; transform: none; } }
@keyframes modal-out { from { opacity: 1; transform: none; } to { opacity: 0; transform: translateY(8px) scale(.97); } }
@keyframes fade-in   { from { opacity: 0; } to { opacity: 1; } }
@keyframes fade-out  { from { opacity: 1; } to { opacity: 0; } }
@keyframes toast-in  { from { opacity: 0; transform: translate(-50%, 10px); } to { opacity: 1; transform: translate(-50%, 0); } }
@keyframes shimmer   { from { transform: translateX(-100%); } to { transform: translateX(100%); } }

.tab-in    { animation: tab-in 260ms cubic-bezier(.2,.7,.2,1) backwards; }
.pop-in    { animation: pop-in 160ms cubic-bezier(.2,.7,.2,1) backwards; transform-origin: top right; }
.modal-in  { animation: modal-in 220ms cubic-bezier(.2,.7,.2,1) backwards; }
.modal-out { animation: modal-out 160ms ease-in forwards; }
.fade-in   { animation: fade-in 200ms ease-out backwards; }
.fade-out  { animation: fade-out 160ms ease-in forwards; }
.toast-in  { animation: toast-in 240ms cubic-bezier(.2,.7,.2,1) backwards; }
.shimmer::after {
  content: ""; position: absolute; inset: 0;
  background: linear-gradient(90deg, transparent, rgba(255,255,255,.04), transparent);
  animation: shimmer 1.6s infinite;
}
@media (prefers-reduced-motion: reduce) {
  .tab-in, .pop-in, .modal-in, .fade-in, .toast-in, .shimmer::after { animation: none; }
  .modal-out, .fade-out { animation-duration: 1ms; }
}
`;

const reducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

function CountUp({ value, format = (n) => n, duration = 800 }) {
  const [shown, setShown] = useState(reducedMotion() ? value : 0);
  useEffect(() => {
    if (reducedMotion()) return setShown(value);
    let raf;
    const start = performance.now();
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration);
      setShown(Math.round(value * (1 - Math.pow(1 - t, 3))));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);
  return <>{format(shown)}</>;
}

function useMounted() {
  const [m, setM] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setM(true));
    return () => cancelAnimationFrame(id);
  }, []);
  return m;
}

/* -------------------------------------------------------------------------- */
/* Constants                                                                  */
/* -------------------------------------------------------------------------- */

const TABS = [
  { key: "content", label: "Content", icon: Video },
  { key: "analytics", label: "Analytics", icon: BarChart3 },
  { key: "about", label: "About", icon: Film },
];

const FILTERS = [
  { key: "all", label: "All" },
  { key: "public", label: "Public" },
  { key: "private", label: "Private" },
  { key: "schedule", label: "Scheduled" },
  { key: "processing", label: "Processing" },
];

const SORTS = [
  { key: "newest", label: "Newest" },
  { key: "oldest", label: "Oldest" },
  { key: "views", label: "Most viewed" },
];

const STATUS_META = {
  public: { label: "Public", icon: Globe },
  private: { label: "Private", icon: Lock },
  schedule: { label: "Scheduled", icon: Clock },
  unlisted: { label: "Unlisted", icon: EyeOff },
  processing: { label: "Processing", icon: Loader2 },
};

const focusRing =
  "outline-none focus-visible:ring-2 focus-visible:ring-[#a5c8ff]/70";

const DAY_MS = 86400000;

/* -------------------------------------------------------------------------- */
/* Page                                                                       */
/* -------------------------------------------------------------------------- */

export default function UserProfile() {
  const { user, setUser } = useAuth();

  const channelName = user?.channelName || "Your channel";
  const channelBio = user?.bio || "";
  const email = user?.email || "";
  const initial = channelName[0].toUpperCase();

  const [activeTab, setActiveTab] = useState("content");
  const [videos, setVideos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [openMenuId, setOpenMenuId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [removing, setRemoving] = useState(() => new Set());
  const [confirmVid, setConfirmVid] = useState(null);
  const [toast, setToast] = useState("");
  const [showCustomize, setShowCustomize] = useState(false);

  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState("newest");
  const [layout, setLayout] = useState("grid");

  const [bannerUrl, setBannerUrl] = useState(user?.bannerUrl || "");
  const [avatarUrl, setAvatarUrl] = useState(user?.avatarUrl || "");

  useEffect(() => {
    if (user) {
      if (user.bannerUrl !== undefined) setBannerUrl(user.bannerUrl || "");
      if (user.avatarUrl !== undefined) setAvatarUrl(user.avatarUrl || "");
    }
  }, [user]);

  useEffect(() => {
    loadMyVideos();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  useEffect(() => {
    if (openMenuId === null) return;
    const close = (e) => {
      if (!e.target.closest("[data-card-menu]")) setOpenMenuId(null);
    };
    const esc = (e) => e.key === "Escape" && setOpenMenuId(null);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [openMenuId]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(""), 3200);
    return () => clearTimeout(id);
  }, [toast]);

  // Sliding tab indicator
  const tabRefs = useRef({});
  const firstMeasure = useRef(true);
  const [indicator, setIndicator] = useState({ left: 0, width: 0, animate: false });
  useLayoutEffect(() => {
    const el = tabRefs.current[activeTab];
    if (!el) return;
    setIndicator({
      left: el.offsetLeft,
      width: el.offsetWidth,
      animate: !firstMeasure.current,
    });
    firstMeasure.current = false;
  }, [activeTab]);

  const loadMyVideos = async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const data = await fetchVideos();
      const arr = Array.isArray(data) ? data : data.videos || data.data || [];
      if (user?.id) {
        setVideos(arr.filter((v) => v.userId === user.id || v.user?.id === user.id));
      } else {
        setVideos([]);
      }
    } catch (err) {
      console.error("Failed to load videos", err);
      setVideos([]);
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (vid) => {
    setDeletingId(vid.id);
    try {
      await deleteVideo(vid.id);
      setRemoving((prev) => new Set(prev).add(vid.id));
      setTimeout(() => {
        setVideos((prev) => prev.filter((v) => v.id !== vid.id));
        setRemoving((prev) => {
          const next = new Set(prev);
          next.delete(vid.id);
          return next;
        });
      }, 300);
    } catch (err) {
      console.error("Failed to delete video", err);
      setToast("Couldn't delete the video. Try again.");
    } finally {
      setDeletingId(null);
    }
  };

  const counts = useMemo(() => {
    const c = { all: videos.length, public: 0, private: 0, schedule: 0, processing: 0, unlisted: 0 };
    videos.forEach((v) => {
      const s = statusOf(v);
      if (c[s] !== undefined) c[s] += 1;
    });
    return c;
  }, [videos]);

  const visibleVideos = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = videos.filter(
      (v) =>
        (filter === "all" || statusOf(v) === filter) &&
        (!q || v.title?.toLowerCase().includes(q)),
    );
    return [...list].sort((a, b) => {
      if (sort === "views") return (Number(b.views) || 0) - (Number(a.views) || 0);
      const da = new Date(a.uploadedAt || 0).getTime();
      const db = new Date(b.uploadedAt || 0).getTime();
      return sort === "oldest" ? da - db : db - da;
    });
  }, [videos, query, filter, sort]);

  const totalViews = useMemo(
    () => videos.reduce((sum, v) => sum + (Number(v.views) || 0), 0),
    [videos],
  );

  return (
    <div className="pf-root min-h-screen bg-[#0a0a0b] pb-24 text-[#e8e8ea]">
      <style>{styles}</style>

      {/* Banner: short, quiet, fades into the page */}
      <div className="relative h-32 overflow-hidden bg-[#111113] md:h-44">
        {bannerUrl ? (
          <img src={bannerUrl} alt="" className="h-full w-full object-cover opacity-80" />
        ) : (
          <div
            className="absolute inset-0 opacity-60"
            style={{
              backgroundImage:
                "linear-gradient(rgba(255,255,255,.035) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.035) 1px, transparent 1px)",
              backgroundSize: "28px 28px",
            }}
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#0a0a0b] via-[#0a0a0b]/30 to-transparent" />
      </div>

      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        {/* Header: left aligned, big name */}
        <div className="relative -mt-12 flex flex-col gap-5 md:-mt-14 md:flex-row md:items-end">
          <button
            onClick={() => setShowCustomize(true)}
            aria-label="Change avatar"
            className={`group relative h-24 w-24 shrink-0 cursor-pointer overflow-hidden rounded-[28%] bg-[#17171a] ring-4 ring-[#0a0a0b] md:h-28 md:w-28 ${focusRing}`}
          >
            {avatarUrl ? (
              <img src={avatarUrl} alt="" className="h-full w-full object-cover" />
            ) : (
              <span className="pf-display flex h-full w-full items-center justify-center text-4xl font-semibold text-zinc-300">
                {initial}
              </span>
            )}
            <span className="absolute inset-0 flex items-center justify-center bg-black/60 opacity-0 transition duration-200 group-hover:opacity-100 group-focus-visible:opacity-100">
              <Camera className="h-5 w-5 text-white" />
            </span>
          </button>

          <div className="min-w-0 flex-1 md:pb-1">
            <h1 className="pf-display truncate text-4xl font-semibold tracking-[-0.035em] text-white md:text-5xl">
              {channelName}
            </h1>
            <div className="mt-2 flex flex-wrap items-baseline gap-x-5 gap-y-1 text-[13px] text-zinc-500">
              {email && <span className="text-zinc-400">@{email.split("@")[0]}</span>}
              {user?.subscriberCount !== undefined && (
                <span>
                  <b className="font-semibold text-zinc-200">{fmt(user.subscriberCount)}</b> subscribers
                </span>
              )}
              <span>
                <b className="font-semibold text-zinc-200">{videos.length}</b>{" "}
                {videos.length === 1 ? "video" : "videos"}
              </span>
              <span>
                <b className="font-semibold text-zinc-200">{fmt(totalViews)}</b> views
              </span>
            </div>
            {channelBio && (
              <p className="mt-3 line-clamp-2 max-w-xl text-[13px] leading-relaxed text-zinc-500">
                {channelBio}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2 md:pb-1">
            <Link
              to="/create"
              className={`flex items-center gap-1.5 rounded-lg bg-white px-4 py-2.5 text-[13px] font-semibold text-black transition hover:bg-zinc-200 active:scale-95 ${focusRing}`}
            >
              <Plus className="h-4 w-4" strokeWidth={2.4} /> Upload
            </Link>
            <button
              onClick={() => setShowCustomize(true)}
              className={`flex cursor-pointer items-center gap-2 rounded-lg border border-white/10 px-4 py-2.5 text-[13px] font-medium text-zinc-300 transition hover:border-white/20 hover:text-white active:scale-95 ${focusRing}`}
            >
              <Pencil className="h-3.5 w-3.5" /> Customize
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="relative mt-10 flex gap-1 border-b border-white/[0.07]" role="tablist">
          {TABS.map(({ key, label, icon: Icon }) => {
            const active = activeTab === key;
            return (
              <button
                key={key}
                ref={(el) => (tabRefs.current[key] = el)}
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(key)}
                className={`flex cursor-pointer items-center gap-2 px-4 py-3 text-[13px] font-medium transition-colors duration-200 ${focusRing} ${
                  active ? "text-white" : "text-zinc-500 hover:text-zinc-200"
                }`}
              >
                <Icon className="h-4 w-4" />
                {label}
              </button>
            );
          })}
          <span
            aria-hidden
            className="absolute -bottom-px left-0 h-0.5 rounded-full"
            style={{
              background: ACC,
              width: indicator.width,
              transform: `translateX(${indicator.left}px)`,
              transition: indicator.animate
                ? "transform 320ms cubic-bezier(.2,.7,.2,1), width 320ms cubic-bezier(.2,.7,.2,1)"
                : "none",
            }}
          />
        </div>

        <div className="pt-7">
          {loading ? (
            <LoadingSkeleton />
          ) : loadError ? (
            <EmptyState
              icon={AlertCircle}
              title="Couldn't load your videos"
              text="Check your connection and try again."
              action={
                <button
                  onClick={loadMyVideos}
                  className={`mt-6 cursor-pointer rounded-lg bg-white px-5 py-2 text-[13px] font-semibold text-black transition hover:bg-zinc-200 active:scale-95 ${focusRing}`}
                >
                  Try again
                </button>
              }
            />
          ) : (
            <div key={activeTab} className="tab-in">
              {activeTab === "content" && (
                <ContentTab
                  videos={videos}
                  visibleVideos={visibleVideos}
                  counts={counts}
                  query={query}
                  setQuery={setQuery}
                  filter={filter}
                  setFilter={setFilter}
                  sort={sort}
                  setSort={setSort}
                  layout={layout}
                  setLayout={setLayout}
                  openMenuId={openMenuId}
                  setOpenMenuId={setOpenMenuId}
                  deletingId={deletingId}
                  removing={removing}
                  onAskDelete={(vid) => {
                    setOpenMenuId(null);
                    setConfirmVid(vid);
                  }}
                />
              )}
              {activeTab === "analytics" && <AnalyticsTab videos={videos} counts={counts} />}
              {activeTab === "about" && (
                <AboutTab
                  channelBio={channelBio}
                  email={email}
                  user={user}
                  videosCount={videos.length}
                  onEdit={() => setShowCustomize(true)}
                />
              )}
            </div>
          )}
        </div>
      </div>

      {confirmVid && (
        <ConfirmDelete
          vid={confirmVid}
          onCancel={() => setConfirmVid(null)}
          onConfirm={() => {
            const v = confirmVid;
            setConfirmVid(null);
            handleDelete(v);
          }}
        />
      )}

      {showCustomize && (
        <CustomizeChannelModal
          setUser={setUser}
          channelName={channelName}
          channelBio={channelBio}
          bannerUrl={bannerUrl}
          setBannerUrl={setBannerUrl}
          avatarUrl={avatarUrl}
          setAvatarUrl={setAvatarUrl}
          onClose={() => setShowCustomize(false)}
        />
      )}

      {toast && (
        <div
          role="status"
          className="toast-in fixed bottom-6 left-1/2 z-[60] -translate-x-1/2 rounded-lg bg-zinc-100 px-5 py-2.5 text-[13px] font-medium text-black shadow-2xl"
        >
          {toast}
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Shared bits                                                                */
/* -------------------------------------------------------------------------- */

function LoadingSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-x-5 gap-y-9 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {Array.from({ length: 4 }).map((_, i) => (
        <div key={i}>
          <div className="shimmer relative aspect-video overflow-hidden rounded-lg bg-[#111113]" />
          <div className="mt-3 h-3 w-5/6 rounded bg-[#111113]" />
          <div className="mt-2 h-3 w-1/3 rounded bg-[#111113]" />
        </div>
      ))}
    </div>
  );
}

function EmptyState({ icon: Icon, title, text, action }) {
  return (
    <div className="flex flex-col items-center py-24 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-white/[0.07] bg-[#111113]">
        <Icon className="h-5 w-5 text-zinc-500" />
      </div>
      <p className="mt-5 text-[15px] font-medium text-zinc-100">{title}</p>
      {text && <p className="mt-1 max-w-xs text-[13px] text-zinc-500">{text}</p>}
      {action}
    </div>
  );
}

function StatusBadge({ vid, className = "" }) {
  const s = statusOf(vid);
  if (s === "public") return null;
  const { label, icon: Icon } = STATUS_META[s] || STATUS_META.public;
  return (
    <span
      className={`flex items-center gap-1 rounded-md bg-black/70 px-1.5 py-1 text-[11px] font-medium leading-none text-zinc-100 backdrop-blur-sm ${className}`}
    >
      <Icon className={`h-3 w-3 ${s === "processing" ? "animate-spin" : ""}`} />
      {label}
    </span>
  );
}

function Panel({ title, aside, children, className = "" }) {
  return (
    <section className={`rounded-xl border border-white/[0.07] bg-[#0e0e10] p-5 ${className}`}>
      <div className="mb-5 flex items-baseline justify-between gap-4">
        <h3 className="text-[13px] font-medium text-zinc-300">{title}</h3>
        {aside && <span className="text-[12px] text-zinc-600">{aside}</span>}
      </div>
      {children}
    </section>
  );
}

function Modal({ onClose, locked = false, closeRef, maxW = "max-w-lg", children }) {
  const [closing, setClosing] = useState(false);

  const close = useCallback(() => {
    if (locked || closing) return;
    setClosing(true);
    setTimeout(onClose, 160);
  }, [locked, closing, onClose]);

  useEffect(() => {
    if (closeRef) closeRef.current = close;
  }, [close, closeRef]);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);

  return (
    <div
      className={`pf-root fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 backdrop-blur-sm ${
        closing ? "fade-out" : "fade-in"
      }`}
      onMouseDown={(e) => e.target === e.currentTarget && close()}
    >
      <div
        role="dialog"
        aria-modal="true"
        className={`w-full ${maxW} overflow-hidden rounded-2xl border border-white/10 bg-[#0e0e10] text-[#e8e8ea] shadow-2xl shadow-black/60 ${
          closing ? "modal-out" : "modal-in"
        }`}
      >
        {typeof children === "function" ? children(close) : children}
      </div>
    </div>
  );
}

function ConfirmDelete({ vid, onCancel, onConfirm }) {
  const closeRef = useRef(null);
  return (
    <Modal onClose={onCancel} closeRef={closeRef} maxW="max-w-sm">
      {(close) => (
        <div className="p-6">
          <h2 className="text-[16px] font-semibold text-white">Delete this video?</h2>
          <p className="mt-2 line-clamp-2 text-[13px] leading-relaxed text-zinc-400">
            “{vid.title}” will be removed for good. This can’t be undone.
          </p>
          <div className="mt-6 flex justify-end gap-2">
            <button
              onClick={close}
              className={`cursor-pointer rounded-lg px-4 py-2 text-[13px] font-medium text-zinc-400 transition hover:bg-white/5 hover:text-white ${focusRing}`}
            >
              Cancel
            </button>
            <button
              autoFocus
              onClick={() => setTimeout(onConfirm, 0)}
              className={`cursor-pointer rounded-lg bg-red-500 px-5 py-2 text-[13px] font-semibold text-white transition hover:bg-red-400 active:scale-95 ${focusRing}`}
            >
              Delete
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function RowMenu({ vid, open, onToggle, onClose, onAskDelete }) {
  return (
    <div className="relative shrink-0" data-card-menu>
      <button
        aria-label="Video options"
        aria-expanded={open}
        onClick={onToggle}
        className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-zinc-500 transition hover:bg-white/5 hover:text-white active:scale-95 ${focusRing} ${
          open ? "bg-white/5 text-white" : ""
        }`}
      >
        <MoreVertical className="h-4 w-4" />
      </button>

      {open && (
        <div className="pop-in absolute right-0 top-9 z-20 w-44 overflow-hidden rounded-xl border border-white/10 bg-[#111113] p-1.5 shadow-2xl shadow-black/60">
          <Link
            to={`/edit/${vid.id}`}
            onClick={onClose}
            className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-[13px] text-zinc-300 transition hover:bg-white/5 hover:text-white"
          >
            <Pencil className="h-3.5 w-3.5 text-zinc-500" /> Edit details
          </Link>
          <button
            onClick={onAskDelete}
            className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2.5 text-[13px] text-red-400 transition hover:bg-red-500/10"
          >
            <Trash2 className="h-3.5 w-3.5" /> Delete
          </button>
        </div>
      )}
    </div>
  );
}

function Thumb({ vid, deleting, children, size = "w-full" }) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  return (
    <>
      {!loaded && !failed && <div className="shimmer absolute inset-0" />}
      {failed ? (
        <div className="flex h-full w-full items-center justify-center">
          <Film className="h-5 w-5 text-zinc-700" />
        </div>
      ) : (
        <img
          src={thumbUrl(vid.filepath)}
          alt=""
          loading="lazy"
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
          className={`h-full ${size} object-cover transition duration-500 ease-out group-hover:scale-[1.03] ${
            loaded ? "opacity-100" : "opacity-0"
          }`}
        />
      )}
      {children}
      {deleting && (
        <div className="fade-in absolute inset-0 z-10 flex items-center justify-center bg-black/75">
          <Loader2 className="h-5 w-5 animate-spin text-zinc-200" />
        </div>
      )}
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* Content tab                                                                */
/* -------------------------------------------------------------------------- */

function ContentTab({
  videos,
  visibleVideos,
  counts,
  query,
  setQuery,
  filter,
  setFilter,
  sort,
  setSort,
  layout,
  setLayout,
  openMenuId,
  setOpenMenuId,
  deletingId,
  removing,
  onAskDelete,
}) {
  if (videos.length === 0) {
    return (
      <EmptyState
        icon={Video}
        title="No videos yet"
        text="Upload your first video and it will show up here."
        action={
          <Link
            to="/create"
            className={`mt-6 rounded-lg bg-white px-5 py-2 text-[13px] font-semibold text-black transition hover:bg-zinc-200 active:scale-95 ${focusRing}`}
          >
            Upload video
          </Link>
        }
      />
    );
  }

  const rowProps = (vid) => ({
    vid,
    deleting: deletingId === vid.id,
    removing: removing.has(vid.id),
    menuOpen: openMenuId === vid.id,
    onToggleMenu: () => setOpenMenuId(openMenuId === vid.id ? null : vid.id),
    onCloseMenu: () => setOpenMenuId(null),
    onAskDelete: () => onAskDelete(vid),
  });

  return (
    <div>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        {/* Filters as plain text tabs, not pills */}
        <div className="flex gap-5 overflow-x-auto">
          {FILTERS.map(({ key, label }) => {
            const active = filter === key;
            return (
              <button
                key={key}
                onClick={() => setFilter(key)}
                aria-pressed={active}
                className={`flex shrink-0 cursor-pointer items-baseline gap-1.5 border-b py-1 text-[13px] font-medium transition-colors duration-200 ${focusRing} ${
                  active
                    ? "border-white text-white"
                    : "border-transparent text-zinc-500 hover:text-zinc-200"
                }`}
              >
                {label}
                <span className="text-[11px] tabular-nums text-zinc-600">{counts[key]}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 lg:w-56 lg:flex-none">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-600" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search your videos"
              className="w-full rounded-lg border border-white/[0.07] bg-[#0e0e10] py-2 pl-9 pr-3 text-[13px] text-white outline-none transition placeholder:text-zinc-600 focus:border-white/25"
            />
          </div>

          <select
            value={sort}
            onChange={(e) => setSort(e.target.value)}
            aria-label="Sort videos"
            className="cursor-pointer rounded-lg border border-white/[0.07] bg-[#0e0e10] px-3 py-2 text-[13px] text-zinc-300 outline-none transition hover:border-white/15 focus:border-white/25"
          >
            {SORTS.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>

          <div className="relative flex rounded-lg border border-white/[0.07] bg-[#0e0e10] p-0.5">
            <span
              aria-hidden
              className="absolute left-0.5 top-0.5 h-8 w-8 rounded-md bg-white/10 transition-transform duration-300 ease-[cubic-bezier(.2,.7,.2,1)]"
              style={{ transform: `translateX(${layout === "grid" ? 0 : 32}px)` }}
            />
            {[
              ["grid", LayoutGrid],
              ["list", List],
            ].map(([key, Icon]) => (
              <button
                key={key}
                onClick={() => setLayout(key)}
                aria-label={`${key} view`}
                aria-pressed={layout === key}
                className={`relative z-10 flex h-8 w-8 cursor-pointer items-center justify-center rounded-md transition-colors duration-200 ${focusRing} ${
                  layout === key ? "text-white" : "text-zinc-600 hover:text-white"
                }`}
              >
                <Icon className="h-4 w-4" />
              </button>
            ))}
          </div>
        </div>
      </div>

      {visibleVideos.length === 0 ? (
        <EmptyState icon={Search} title="No matching videos" text="Try a different search or filter." />
      ) : layout === "grid" ? (
        <div
          key={`grid-${filter}-${sort}`}
          className="tab-in mt-7 grid grid-cols-1 gap-x-5 gap-y-9 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
        >
          {visibleVideos.map((vid) => (
            <GridCard key={vid.id} {...rowProps(vid)} />
          ))}
        </div>
      ) : (
        <div
          key={`list-${filter}-${sort}`}
          className="tab-in mt-7 overflow-hidden rounded-xl border border-white/[0.07]"
        >
          <div className="hidden grid-cols-[minmax(0,1fr)_110px_110px_90px_40px] gap-4 bg-[#0e0e10] px-4 py-3 text-[12px] font-medium text-zinc-600 md:grid">
            <span>Video</span>
            <span>Visibility</span>
            <span>Date</span>
            <span className="text-right">Views</span>
            <span />
          </div>
          {visibleVideos.map((vid) => (
            <ListRow key={vid.id} {...rowProps(vid)} />
          ))}
        </div>
      )}
    </div>
  );
}

function GridCard({ vid, deleting, removing, menuOpen, onToggleMenu, onCloseMenu, onAskDelete }) {
  return (
    <div
      className={`group transition-all duration-300 ease-out ${
        removing ? "scale-95 opacity-0" : ""
      }`}
    >
      <Link
        to={`/watch/${vid.id}`}
        className={`relative block aspect-video overflow-hidden rounded-lg bg-[#111113] ring-1 ring-inset ring-white/[0.07] ${focusRing}`}
      >
        <Thumb vid={vid} deleting={deleting}>
          {vid.isLive ? (
            <span className="absolute left-2 top-2 flex items-center gap-1.5 rounded-md bg-white px-2 py-1 text-[11px] font-semibold leading-none text-black">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-red-500" />
              Live
            </span>
          ) : (
            <StatusBadge vid={vid} className="absolute left-2 top-2" />
          )}
          {vid.duration && !vid.isLive && (
            <span className="absolute bottom-2 right-2 rounded-md bg-black/75 px-1.5 py-1 text-[11px] font-medium leading-none tabular-nums text-white">
              {vid.duration}
            </span>
          )}
        </Thumb>
      </Link>

      <div className="mt-3 flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="line-clamp-2 text-[14px] font-medium leading-[1.35] text-zinc-100">
            {vid.title}
          </h3>
          <p className="mt-1 text-[12px] text-zinc-500">
            {fmt(vid.views ?? 0)} views
            {vid.uploadedAt && <span className="ml-3">{formatDate(vid.uploadedAt)}</span>}
          </p>
        </div>
        <RowMenu
          vid={vid}
          open={menuOpen}
          onToggle={onToggleMenu}
          onClose={onCloseMenu}
          onAskDelete={onAskDelete}
        />
      </div>
    </div>
  );
}

function ListRow({ vid, deleting, removing, menuOpen, onToggleMenu, onCloseMenu, onAskDelete }) {
  const s = statusOf(vid);
  const { label, icon: Icon } = STATUS_META[s] || STATUS_META.public;

  return (
    <div
      className={`group grid grid-cols-[minmax(0,1fr)_40px] items-center gap-4 border-t border-white/[0.06] px-4 py-3 transition-all duration-300 hover:bg-white/[0.02] md:grid-cols-[minmax(0,1fr)_110px_110px_90px_40px] ${
        removing ? "scale-[.98] opacity-0" : ""
      }`}
    >
      <Link to={`/watch/${vid.id}`} className="flex min-w-0 items-center gap-3">
        <div className="relative aspect-video w-28 shrink-0 overflow-hidden rounded-md bg-[#111113] sm:w-36">
          <Thumb vid={vid} deleting={deleting}>
            {vid.duration && !vid.isLive && (
              <span className="absolute bottom-1 right-1 rounded bg-black/75 px-1 py-0.5 text-[10px] font-medium leading-none tabular-nums text-white">
                {vid.duration}
              </span>
            )}
          </Thumb>
        </div>
        <div className="min-w-0">
          <h3 className="line-clamp-2 text-[14px] font-medium leading-snug text-zinc-100">
            {vid.title}
          </h3>
          <p className="mt-1 text-[12px] text-zinc-500 md:hidden">
            {fmt(vid.views ?? 0)} views · {label}
          </p>
        </div>
      </Link>

      <span className="hidden items-center gap-1.5 text-[13px] text-zinc-400 md:flex">
        <Icon className={`h-3.5 w-3.5 ${s === "processing" ? "animate-spin" : ""}`} />
        {label}
      </span>
      <span className="hidden text-[13px] text-zinc-500 md:block">{formatDate(vid.uploadedAt)}</span>
      <span className="hidden text-right text-[13px] tabular-nums text-zinc-300 md:block">
        {fmt(vid.views ?? 0)}
      </span>

      <RowMenu
        vid={vid}
        open={menuOpen}
        onToggle={onToggleMenu}
        onClose={onCloseMenu}
        onAskDelete={onAskDelete}
      />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Analytics tab                                                              */
/* -------------------------------------------------------------------------- */

const RANGES = [
  { key: "30d", label: "30 days", days: 30 },
  { key: "90d", label: "90 days", days: 90 },
  { key: "1y", label: "1 year", days: 365 },
  { key: "all", label: "All time", days: null },
];

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const median = (arr) => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};

function Stat({ label, value, format, sub, first }) {
  return (
    <div className={`px-0 py-4 sm:px-6 ${first ? "sm:pl-0" : "sm:border-l sm:border-white/[0.07]"}`}>
      <p className="text-[12px] text-zinc-500">{label}</p>
      <p className="pf-display mt-1.5 text-3xl font-semibold tabular-nums tracking-[-0.03em] text-white">
        <CountUp value={value} format={format} />
      </p>
      {sub && <p className="mt-1 truncate text-[12px] text-zinc-600">{sub}</p>}
    </div>
  );
}

function TrendChart({ items }) {
  const mounted = useMounted();
  const [mode, setMode] = useState("cumulative");
  const [hover, setHover] = useState(null);
  const wrap = useRef(null);
  const svgRef = useRef(null);
  const [w, setW] = useState(720);

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    setW(Math.max(280, el.clientWidth));
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const n = items.length;
  if (n === 0) return null;

  const H = 250, padL = 38, padR = 14, padT = 14, padB = 30;
  const vals = items.map((v) => Number(v.views) || 0);
  const series =
    mode === "cumulative"
      ? vals.reduce((a, v) => (a.push((a[a.length - 1] || 0) + v), a), [])
      : vals;
  const max = niceMax(Math.max(1, ...series));
  const count = max <= 5 ? max : Number.isInteger(max / 4) ? 4 : 5;

  const x = (i) => (n === 1 ? padL + (w - padL - padR) / 2 : padL + (i * (w - padL - padR)) / (n - 1));
  const y = (v) => padT + (1 - v / max) * (H - padT - padB);

  const line = series.reduce((d, v, i) => {
    if (i === 0) return `M${x(0)},${y(v)}`;
    const mx = (x(i - 1) + x(i)) / 2;
    return `${d} C${mx},${y(series[i - 1])} ${mx},${y(v)} ${x(i)},${y(v)}`;
  }, "");
  const area = `${line} L${x(n - 1)},${H - padB} L${x(0)},${H - padB} Z`;

  const idx = hover ?? n - 1;
  const cur = items[idx];
  const reduced = reducedMotion();

  const onMove = (e) => {
    const r = svgRef.current.getBoundingClientRect();
    const cx = (e.touches ? e.touches[0].clientX : e.clientX) - r.left;
    let best = 0, d = Infinity;
    for (let i = 0; i < n; i++) {
      const dd = Math.abs(x(i) - cx);
      if (dd < d) { d = dd; best = i; }
    }
    setHover(best);
  };

  const labelIdx = n >= 3 ? [0, Math.floor((n - 1) / 2), n - 1] : n === 2 ? [0, 1] : [0];

  const toggle = (
    <span className="flex gap-0.5 rounded-lg border border-white/[0.07] bg-black/30 p-0.5">
      {[
        ["cumulative", "Growth"],
        ["perVideo", "Per video"],
      ].map(([k, l]) => (
        <button
          key={k}
          onClick={() => { setMode(k); setHover(null); }}
          aria-pressed={mode === k}
          className={`cursor-pointer rounded-md px-2.5 py-1 text-[12px] font-medium transition ${focusRing} ${
            mode === k ? "bg-white/10 text-white" : "text-zinc-500 hover:text-zinc-200"
          }`}
        >
          {l}
        </button>
      ))}
    </span>
  );

  return (
    <Panel title="Views across your uploads" aside={toggle} className="relative overflow-hidden">
      <div
        aria-hidden
        className="pointer-events-none absolute -top-28 left-1/2 h-56 w-3/4 -translate-x-1/2 rounded-full bg-[#7c6cff]/20 blur-3xl"
      />
      <div className="relative">
        <div className="mb-4 flex items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="pf-display text-4xl font-semibold tabular-nums tracking-[-0.03em] text-white">
              {fmt(series[idx])}
              <span className="ml-2 text-[13px] font-normal tracking-normal text-zinc-500">
                {mode === "cumulative" ? "total views so far" : "views"}
              </span>
            </p>
            <p className="mt-1 truncate text-[13px] text-zinc-400">
              {cur.title}
              <span className="ml-3 text-zinc-600">{formatDate(cur.uploadedAt)}</span>
            </p>
          </div>
        </div>

        <div ref={wrap} className="w-full">
          <svg
            ref={svgRef}
            width={w}
            height={H}
            role="img"
            aria-label="Views chart"
            className="block overflow-visible"
          >
            <defs>
              <linearGradient id="tc-line" gradientUnits="userSpaceOnUse" x1={padL} x2={w - padR} y1="0" y2="0">
                <stop offset="0%" stopColor="#a78bfa" />
                <stop offset="100%" stopColor="#38bdf8" />
              </linearGradient>
              <linearGradient id="tc-area" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="#8b7bff" stopOpacity="0.38" />
                <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
              </linearGradient>
            </defs>

            {Array.from({ length: count + 1 }).map((_, k) => {
              const v = (max * k) / count;
              return (
                <g key={k}>
                  <line
                    x1={padL}
                    x2={w - padR}
                    y1={y(v)}
                    y2={y(v)}
                    stroke="rgba(255,255,255,.06)"
                    strokeDasharray={k === 0 ? "0" : "3 5"}
                  />
                  <text x={padL - 10} y={y(v) + 4} textAnchor="end" fontSize="11" fill="#52525b">
                    {fmt(v)}
                  </text>
                </g>
              );
            })}

            <path
              d={area}
              fill="url(#tc-area)"
              style={{ opacity: mounted || reduced ? 1 : 0, transition: reduced ? "none" : "opacity 900ms ease-out .2s" }}
            />
            <path
              d={line}
              fill="none"
              stroke="url(#tc-line)"
              strokeWidth="2.5"
              strokeLinecap="round"
              pathLength="1"
              strokeDasharray="1"
              strokeDashoffset={mounted || reduced ? 0 : 1}
              style={{ transition: reduced ? "none" : "stroke-dashoffset 1.1s cubic-bezier(.2,.7,.2,1)" }}
            />

            <line x1={x(idx)} x2={x(idx)} y1={padT} y2={H - padB} stroke="rgba(255,255,255,.14)" />
            {series.map((v, i) => (
              <circle
                key={items[i].id ?? i}
                cx={x(i)}
                cy={y(v)}
                r={i === idx ? 5 : 3}
                fill="#0a0a0b"
                stroke={i === idx ? "#c4b5fd" : "rgba(167,139,250,.7)"}
                strokeWidth={i === idx ? 2.5 : 1.5}
                style={{ transition: "r 150ms ease" }}
              />
            ))}
            <circle cx={x(idx)} cy={y(series[idx])} r="11" fill="rgba(167,139,250,.16)" />

            {labelIdx.map((i, k) => (
              <text
                key={i}
                x={x(i)}
                y={H - 8}
                fontSize="11"
                fill="#52525b"
                textAnchor={n === 1 ? "middle" : k === 0 ? "start" : i === n - 1 ? "end" : "middle"}
              >
                {formatDate(items[i].uploadedAt).replace(/,?\s?\d{4}$/, "")}
              </text>
            ))}

            <rect
              x={padL}
              y="0"
              width={Math.max(0, w - padL - padR)}
              height={H}
              fill="transparent"
              onMouseMove={onMove}
              onTouchMove={onMove}
              onMouseLeave={() => setHover(null)}
              style={{ cursor: "crosshair" }}
            />
          </svg>
        </div>
      </div>
    </Panel>
  );
}

function AnalyticsTab({ videos, counts }) {
  const mounted = useMounted();
  const [range, setRange] = useState("all");

  // Views are lifetime totals, so the range filters by upload date.
  const scoped = useMemo(() => {
    const r = RANGES.find((x) => x.key === range);
    if (!r.days) return videos;
    const since = Date.now() - r.days * DAY_MS;
    return videos.filter((v) => v.uploadedAt && new Date(v.uploadedAt).getTime() >= since);
  }, [videos, range]);

  const data = useMemo(() => {
    const views = (v) => Number(v.views) || 0;
    const total = scoped.reduce((s, v) => s + views(v), 0);
    const sorted = [...scoped].sort((a, b) => views(b) - views(a));
    const chrono = [...scoped]
      .filter((v) => v.uploadedAt)
      .sort((a, b) => new Date(a.uploadedAt) - new Date(b.uploadedAt))
      .slice(-40);

    // uploads per month, last 12 months (always based on all videos)
    const now = new Date();
    const months = Array.from({ length: 12 }).map((_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth() - (11 - i), 1);
      return {
        key: `${d.getFullYear()}-${d.getMonth()}`,
        label: d.toLocaleDateString(undefined, { month: "short" }),
        uploads: 0,
      };
    });
    videos.forEach((v) => {
      if (!v.uploadedAt) return;
      const d = new Date(v.uploadedAt);
      const b = months.find((x) => x.key === `${d.getFullYear()}-${d.getMonth()}`);
      if (b) b.uploads += 1;
    });

    // average views by weekday of upload
    const days = WEEKDAYS.map((label) => ({ label, n: 0, sum: 0 }));
    scoped.forEach((v) => {
      if (!v.uploadedAt) return;
      const d = days[new Date(v.uploadedAt).getDay()];
      d.n += 1;
      d.sum += views(v);
    });
    days.forEach((d) => (d.avg = d.n ? Math.round(d.sum / d.n) : 0));

    const lastUpload = videos.reduce(
      (m, v) => (v.uploadedAt ? Math.max(m, new Date(v.uploadedAt).getTime()) : m),
      0,
    );

    return {
      total,
      top: sorted.slice(0, 5),
      best: sorted[0],
      avg: scoped.length ? Math.round(total / scoped.length) : 0,
      med: median(scoped.map(views)),
      chrono,
      months,
      days,
      bestDay: [...days].sort((a, b) => b.avg - a.avg)[0],
      lastUploadDaysAgo: lastUpload ? Math.floor((Date.now() - lastUpload) / DAY_MS) : null,
      topShare: total && sorted[0] ? Math.round((views(sorted[0]) / total) * 100) : 0,
    };
  }, [scoped, videos]);

  if (videos.length === 0) {
    return (
      <EmptyState
        icon={BarChart3}
        title="Nothing to analyse yet"
        text="Stats appear here once you upload videos."
      />
    );
  }

  const monthMax = Math.max(1, ...data.months.map((m) => m.uploads));
  const dayMax = Math.max(1, ...data.days.map((d) => d.avg));

  const visibility = [
    { key: "public", label: "Public", tone: "#a78bfa" },
    { key: "private", label: "Private", tone: "#52525b" },
    { key: "schedule", label: "Scheduled", tone: "#38bdf8" },
    { key: "processing", label: "Processing", tone: "#3f3f46" },
  ];
  const visTotal = Math.max(1, counts.all);

  return (
    <div className="space-y-5">
      {/* Range */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-zinc-500">
          Showing videos uploaded in the selected range
        </p>
        <div className="flex gap-1 rounded-lg border border-white/[0.07] bg-[#0e0e10] p-0.5">
          {RANGES.map((r) => (
            <button
              key={r.key}
              onClick={() => setRange(r.key)}
              aria-pressed={range === r.key}
              className={`cursor-pointer rounded-md px-3 py-1.5 text-[12px] font-medium transition ${focusRing} ${
                range === r.key ? "bg-white/10 text-white" : "text-zinc-500 hover:text-zinc-200"
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {scoped.length === 0 ? (
        <EmptyState
          icon={BarChart3}
          title="No uploads in this range"
          text="Pick a longer range to see your stats."
        />
      ) : (
        <>
          {/* Key numbers: one strip, hairline dividers, no card grid */}
          <div className="grid grid-cols-2 gap-x-4 border-y border-white/[0.07] sm:grid-cols-4 sm:gap-x-0">
            <Stat first label="Total views" value={data.total} format={fmt} />
            <Stat label="Videos" value={scoped.length} />
            <Stat label="Average per video" value={data.avg} format={fmt} sub={`Median ${fmt(data.med)}`} />
            <Stat
              label="Best video"
              value={Number(data.best?.views) || 0}
              format={fmt}
              sub={data.best?.title}
            />
          </div>

          {/* Plain-language read of the numbers */}
          <ul className="grid gap-x-8 gap-y-1.5 text-[13px] text-zinc-400 md:grid-cols-2">
            {data.topShare > 0 && scoped.length > 1 && (
              <li>
                Your best video holds <b className="font-semibold text-zinc-100">{data.topShare}%</b> of
                all views here.
              </li>
            )}
            {data.bestDay && data.bestDay.avg > 0 && data.bestDay.n > 0 && (
              <li>
                Videos posted on <b className="font-semibold text-zinc-100">{data.bestDay.label}</b>{" "}
                average the most views ({fmt(data.bestDay.avg)}).
              </li>
            )}
            {data.lastUploadDaysAgo !== null && (
              <li>
                Last upload was{" "}
                <b className="font-semibold text-zinc-100">
                  {data.lastUploadDaysAgo === 0 ? "today" : `${data.lastUploadDaysAgo}d ago`}
                </b>
                .
              </li>
            )}
          </ul>

          <TrendChart items={data.chrono} />

          <div className="grid gap-5 lg:grid-cols-5">
            {/* Ranked list */}
            <Panel title="Top videos" className="lg:col-span-3">
              <ul className="divide-y divide-white/[0.06]">
                {data.top.map((v, i) => {
                  const views = Number(v.views) || 0;
                  const share = data.total ? Math.round((views / data.total) * 100) : 0;
                  return (
                    <li key={v.id}>
                      <Link
                        to={`/watch/${v.id}`}
                        className={`group flex items-center gap-3 py-3 ${focusRing}`}
                      >
                        <div className="relative aspect-video w-20 shrink-0 overflow-hidden rounded-md bg-[#111113]">
                          <Thumb vid={v} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[13px] text-zinc-200 transition group-hover:text-white">
                            {v.title}
                          </p>
                          <div className="mt-2 h-[3px] w-full overflow-hidden rounded-full bg-white/[0.06]">
                            <div
                              className="h-full rounded-full transition-[width] duration-700 ease-[cubic-bezier(.2,.7,.2,1)]"
                              style={{
                                background: i === 0 ? "linear-gradient(90deg,#a78bfa,#38bdf8)" : "rgba(255,255,255,.35)",
                                width: mounted ? `${Math.max(2, share)}%` : "0%",
                                transitionDelay: `${i * 70}ms`,
                              }}
                            />
                          </div>
                        </div>
                        <div className="w-16 shrink-0 text-right">
                          <p className="text-[13px] tabular-nums text-zinc-200">{fmt(views)}</p>
                          <p className="text-[11px] tabular-nums text-zinc-600">{share}%</p>
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </Panel>

            <div className="space-y-5 lg:col-span-2">
              {/* Weekday */}
              <Panel title="Best day to post" aside="Avg views">
                <div className="flex h-24 items-end gap-2">
                  {data.days.map((d, i) => {
                    const top = d.label === data.bestDay?.label && d.avg > 0;
                    return (
                      <div
                        key={d.label}
                        className="flex h-full flex-1 flex-col items-center justify-end gap-2"
                        title={`${d.label}: ${fmt(d.avg)} avg views, ${d.n} video${d.n === 1 ? "" : "s"}`}
                      >
                        <div className="flex w-full flex-1 items-end">
                          <div
                            className="mx-auto w-full max-w-[22px] rounded-t-md transition-[height] duration-700 ease-[cubic-bezier(.2,.7,.2,1)]"
                            style={{
                              height: mounted ? (d.avg ? `${(d.avg / dayMax) * 100}%` : "2px") : "0px",
                              background: top ? HI : LO,
                              opacity: d.avg ? 1 : 0.3,
                              transitionDelay: `${i * 50}ms`,
                            }}
                          />
                        </div>
                        <span className={`text-[11px] ${top ? "text-zinc-200" : "text-zinc-600"}`}>
                          {d.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </Panel>

              {/* Uploads */}
              <Panel title="Uploads" aside="Last 12 months">
                <div className="flex h-24 items-end gap-1.5">
                  {data.months.map((m, i) => (
                    <div
                      key={m.key}
                      className="flex h-full flex-1 flex-col items-center justify-end gap-2"
                      title={`${m.uploads} upload${m.uploads === 1 ? "" : "s"}`}
                    >
                      <div className="flex w-full flex-1 items-end">
                        <div
                          className="mx-auto w-full max-w-[18px] rounded-t-md transition-[height] duration-700 ease-[cubic-bezier(.2,.7,.2,1)]"
                          style={{
                            height: mounted
                              ? m.uploads
                                ? `${(m.uploads / monthMax) * 100}%`
                                : "2px"
                              : "0px",
                            opacity: m.uploads ? 1 : 0.3,
                            background: m.uploads > 0 && m.uploads === monthMax ? HI : LO,
                            transitionDelay: `${i * 35}ms`,
                          }}
                        />
                      </div>
                      <span className="text-[10px] text-zinc-600">{m.label[0]}</span>
                    </div>
                  ))}
                </div>
              </Panel>

              {/* Visibility */}
              <Panel title="Visibility" aside={`${counts.all} videos`}>
                <div className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full">
                  {visibility
                    .filter((x) => counts[x.key] > 0)
                    .map((x) => (
                      <span
                        key={x.key}
                        className="h-full transition-[width] duration-700 ease-[cubic-bezier(.2,.7,.2,1)]"
                        style={{
                          background: x.tone,
                          width: mounted ? `${(counts[x.key] / visTotal) * 100}%` : "0%",
                        }}
                      />
                    ))}
                </div>
                <ul className="mt-4 grid grid-cols-2 gap-y-2 text-[13px]">
                  {visibility.map((x) => (
                    <li key={x.key} className="flex items-center gap-2 text-zinc-400">
                      <span className="h-2 w-2 rounded-sm" style={{ background: x.tone }} />
                      {x.label}
                      <span className="ml-auto pr-4 tabular-nums text-zinc-200">{counts[x.key]}</span>
                    </li>
                  ))}
                </ul>
              </Panel>
            </div>
          </div>

          <p className="flex items-start gap-2 px-1 text-[12px] leading-relaxed text-zinc-600">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            Views are lifetime totals per video. Views over time will show up once the backend logs view events.
          </p>
        </>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* About tab                                                                  */
/* -------------------------------------------------------------------------- */

function AboutTab({ channelBio, email, user, videosCount, onEdit }) {
  const rows = [
    ["Email", email],
    ["Joined", user?.createdAt ? formatDate(user.createdAt) : null],
    ["Videos", videosCount],
  ].filter(([, v]) => v !== null && v !== "" && v !== undefined);

  return (
    <div className="grid max-w-3xl gap-5">
      <Panel title="About">
        {channelBio ? (
          <p className="whitespace-pre-line text-[14px] leading-relaxed text-zinc-300">{channelBio}</p>
        ) : (
          <div className="text-[13px] text-zinc-500">
            You haven’t written anything yet.{" "}
            <button onClick={onEdit} className="cursor-pointer font-medium text-white hover:underline">
              Add a bio
            </button>
          </div>
        )}
      </Panel>

      <Panel title="Details">
        <dl className="divide-y divide-white/[0.06]">
          {rows.map(([k, v]) => (
            <div key={k} className="flex items-center justify-between py-2.5 text-[13px]">
              <dt className="text-zinc-500">{k}</dt>
              <dd className="text-zinc-200">{v}</dd>
            </div>
          ))}
        </dl>
      </Panel>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Customize modal (save logic unchanged)                                     */
/* -------------------------------------------------------------------------- */

const modalInput =
  "w-full rounded-lg border border-white/[0.07] bg-[#111113] px-3.5 py-2.5 text-[13px] text-white outline-none transition placeholder:text-zinc-600 focus:border-white/30";

function CustomizeChannelModal({
  setUser,
  channelName,
  channelBio,
  bannerUrl,
  setBannerUrl,
  avatarUrl,
  setAvatarUrl,
  onClose,
}) {
  const [name, setName] = useState(channelName);
  const [bio, setBio] = useState(channelBio);
  const [tempBanner, setTempBanner] = useState(bannerUrl || "");
  const [tempAvatar, setTempAvatar] = useState(avatarUrl || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const closeRef = useRef(null);

  useEffect(() => {
    setTempBanner(bannerUrl || "");
    setTempAvatar(avatarUrl || "");
  }, [bannerUrl, avatarUrl]);

  const handleSave = async () => {
    setSaving(true);
    setError("");
    try {
      const data = await updateUserProfile({
        channelName: name,
        bio,
        avatarUrl: tempAvatar,
        bannerUrl: tempBanner,
      });

      const updatedUser = data.user || data;
      setBannerUrl(updatedUser.bannerUrl || "");
      setAvatarUrl(updatedUser.avatarUrl || "");
      if (setUser && updatedUser) setUser(updatedUser);

      setSaving(false);
      setTimeout(() => closeRef.current?.(), 0);
    } catch (err) {
      console.error("Failed to update profile", err);
      setError(err.response?.data?.error || err.message || "Error updating profile");
      setSaving(false);
    }
  };

  return (
    <Modal onClose={onClose} locked={saving} closeRef={closeRef}>
      {(close) => (
        <>
          <div className="flex items-center justify-between px-6 py-4">
            <h2 className="text-[15px] font-semibold text-white">Customize channel</h2>
            <button
              onClick={close}
              aria-label="Close"
              className={`cursor-pointer rounded-lg p-1.5 text-zinc-400 transition hover:bg-white/5 hover:text-white ${focusRing}`}
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="max-h-[70vh] space-y-5 overflow-y-auto px-6 pb-2">
            <div className="overflow-hidden rounded-xl border border-white/[0.07]">
              <div className="h-20 bg-[#111113]">
                {tempBanner && (
                  <img
                    src={tempBanner}
                    alt=""
                    className="h-full w-full object-cover"
                    onError={(e) => (e.currentTarget.style.display = "none")}
                    onLoad={(e) => (e.currentTarget.style.display = "block")}
                  />
                )}
              </div>
              <div className="-mt-6 px-4 pb-3">
                <div className="flex h-12 w-12 items-center justify-center overflow-hidden rounded-[28%] bg-[#17171a] text-sm font-semibold text-zinc-200 ring-2 ring-[#0e0e10]">
                  {tempAvatar ? (
                    <img
                      src={tempAvatar}
                      alt=""
                      className="h-full w-full object-cover"
                      onError={(e) => (e.currentTarget.style.display = "none")}
                      onLoad={(e) => (e.currentTarget.style.display = "block")}
                    />
                  ) : (
                    (name || "?")[0].toUpperCase()
                  )}
                </div>
              </div>
            </div>

            <Field id="ch-name" label="Channel name">
              <input id="ch-name" type="text" value={name} onChange={(e) => setName(e.target.value)} className={modalInput} />
            </Field>

            <Field id="ch-banner" label="Banner image URL">
              <input
                id="ch-banner"
                type="text"
                value={tempBanner}
                onChange={(e) => setTempBanner(e.target.value)}
                placeholder="https://example.com/banner.jpg"
                className={modalInput}
              />
            </Field>

            <Field id="ch-avatar" label="Profile image URL">
              <input
                id="ch-avatar"
                type="text"
                value={tempAvatar}
                onChange={(e) => setTempAvatar(e.target.value)}
                placeholder="https://example.com/avatar.jpg"
                className={modalInput}
              />
            </Field>

            <Field id="ch-bio" label="About">
              <textarea
                id="ch-bio"
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                rows={3}
                placeholder="Tell viewers what your channel is about"
                className={`${modalInput} resize-none`}
              />
            </Field>

            {error && (
              <div
                role="alert"
                className="pop-in flex items-start gap-2 rounded-lg bg-red-500/10 p-3 text-[13px] text-red-300 ring-1 ring-inset ring-red-500/20"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 px-6 py-4">
            <button
              onClick={close}
              disabled={saving}
              className={`cursor-pointer rounded-lg px-4 py-2 text-[13px] font-medium text-zinc-400 transition hover:bg-white/5 hover:text-white disabled:opacity-40 ${focusRing}`}
            >
              Cancel
            </button>
            <button
              onClick={handleSave}
              disabled={saving}
              className={`flex min-w-[84px] cursor-pointer items-center justify-center gap-2 rounded-lg bg-white px-5 py-2 text-[13px] font-semibold text-black transition hover:bg-zinc-200 active:scale-95 disabled:opacity-70 ${focusRing}`}
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Save"}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

function Field({ id, label, children }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[12px] font-medium text-zinc-400">
        {label}
      </label>
      {children}
    </div>
  );
}