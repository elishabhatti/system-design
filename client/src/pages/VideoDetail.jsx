import React, { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { fetchVideos, getCurrentUser } from "../services/api";
import {
  ThumbsUp,
  Share2,
  Check,
  MessageSquare,
  Send,
  X,
  Copy,
  Mail,
  ArrowDownUp,
  SkipForward,
  Film,
} from "lucide-react";
import Navbar from "../components/Navbar";
import VideoPlayer from "../components/VideoPlayer";

import { useVideoLikes } from "../hooks/useVideoLikes";
import { useChannelSubscription } from "../hooks/useChannelSubscription";
import { useVideoComments } from "../hooks/useVideoComment";
import { useLiveViewCount } from "../hooks/useLiveViewCount";
import { useViewIncrementOnWatch } from "../hooks/useViewIncrementOnWatch";
import { useAutoplayNext } from "../hooks/useAutoplayNext";
import { useShareModal, formatShareTime } from "../hooks/useShareModal";
import { useToast } from "../hooks/useToast";
import { useQualityOptions } from "../hooks/useQualityOptions";

// Backend origin: HLS playlists/segments are served by the backend (via Nginx).
// Normalised so it never ends with "/" or "/api" -- either would break the HLS URL.
const API_ORIGIN = (import.meta.env.VITE_API_URL || window.location.origin)
  .replace(/\/+$/, "")
  .replace(/\/api$/, "");

// Joins base + path with exactly ONE slash between them.
const joinUrl = (base, path) =>
  `${base.replace(/\/+$/, "")}/${String(path).replace(/^\/+/, "")}`;

// HLS ready => master.m3u8 (adaptive), otherwise original MP4 (fallback).
const getPlaybackSrc = (video) =>
  video?.hlsPath ? joinUrl(API_ORIGIN, video.hlsPath) : video?.filepath;

// Same Cloudinary thumbnail trick as the profile page: one small JPG
// instead of a <video> that downloads metadata for every sidebar item.
const thumbUrl = (url) =>
  url && url.includes("/upload/")
    ? url
        .replace("/upload/", "/upload/so_25p,w_480,ar_16:9,c_fill,q_auto,f_auto/")
        .replace(/\.[^/.]+$/, ".jpg")
    : null;

const GRAD = "linear-gradient(135deg,#a78bfa,#38bdf8)";
const focusRing = "outline-none focus-visible:ring-2 focus-visible:ring-[#a78bfa]/70";

export default function VideoDetail() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [videos, setVideos] = useState([]);
  const [currentVideo, setCurrentVideo] = useState(null);
  const [loadingVideos, setLoadingVideos] = useState(true);
  const [currentUser, setCurrentUser] = useState(null);
  const [theaterMode, setTheaterMode] = useState(false);

  const currentTimeRef = useRef(0); // last known playback position, for "share at timestamp"

  const { toastMessage, showToast } = useToast();

  const { liked, likeCount, likeLoading, likeBursts, handleLikeToggle } = useVideoLikes(
    currentVideo,
    currentUser
  );

  const { isSubscribed, subscriberCount, subscribingLoading, handleSubscribeToggle } =
    useChannelSubscription(currentVideo, currentUser);

  const {
    sortedComments,
    comments,
    commentSort,
    setCommentSort,
    newCommentText,
    setNewCommentText,
    handleAddComment,
    editingCommentId,
    editCommentText,
    setEditCommentText,
    startEditingComment,
    cancelEditingComment,
    saveEditedComment,
    deleteComment,
  } = useVideoComments(currentVideo?.id, currentUser);

  const displayedViews = useLiveViewCount(currentVideo, setCurrentVideo);
  const qualityOptions = useQualityOptions(currentVideo);
  const handleTimeUpdateRaw = useViewIncrementOnWatch(currentVideo?.id, setCurrentVideo);
  const handleTimeUpdate = (e) => handleTimeUpdateRaw(e, currentTimeRef);

  const sidebarVideos = useMemo(
    () => videos.filter((v) => currentVideo && String(v.id) !== String(currentVideo.id)),
    [videos, currentVideo]
  );

  const { autoplayCountdown, handleVideoEnded, cancelAutoplay } = useAutoplayNext(
    sidebarVideos,
    navigate
  );

  const {
    isShareModalOpen,
    setIsShareModalOpen,
    copied,
    shareAtTimestamp,
    setShareAtTimestamp,
    currentVideoUrl,
    shareLinks,
    copyToClipboard,
  } = useShareModal(currentVideo, currentTimeRef);

  // Initial data load
  useEffect(() => {
    fetchVideos()
      .then((data) => {
        const videoArray = Array.isArray(data) ? data : data.videos || data.data || [];
        setVideos(videoArray);
      })
      .catch((err) => console.error("Failed to load videos", err))
      .finally(() => setLoadingVideos(false));

    getCurrentUser()
      .then((data) => setCurrentUser(data?.user || data?.currentUser || data))
      .catch((err) => console.error("Failed to fetch current user profile", err));
  }, []);

  // Resolve :id -> currentVideo, or redirect to the first video
  useEffect(() => {
    if (videos.length === 0) return;

    if (!id) {
      navigate(`/watch/${videos[0].id}`, { replace: true });
      return;
    }

    const found = videos.find((v) => String(v.id) === String(id));
    if (found) setCurrentVideo(found);
  }, [id, videos, navigate]);

  const handleLike = async (e) => {
    const { error } = await handleLikeToggle(e);
    if (error) showToast(error);
  };

  const handleSubscribe = async () => {
    const { toast } = await handleSubscribeToggle();
    if (toast) showToast(toast);
  };

  const handlePostComment = async (e) => {
    const { error } = await handleAddComment(e);
    if (error) showToast(error);
  };

  if (loadingVideos) {
    return (
      <div className="pf-root min-h-screen bg-[#0a0a0b]">
        <style>{styles}</style>
        <Navbar />
        <div className="flex min-h-[70vh] flex-col items-center justify-center">
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-zinc-800 border-t-[#a78bfa]" />
          <p className="mt-3 text-xs text-zinc-500">Loading video</p>
        </div>
      </div>
    );
  }

  if (!currentVideo) {
    return (
      <div className="pf-root min-h-screen bg-[#0a0a0b]">
        <style>{styles}</style>
        <Navbar />
        <p className="py-32 text-center text-sm text-zinc-500">This video isn’t available.</p>
      </div>
    );
  }

  const nextVideo = sidebarVideos[0];

  return (
    <div className="pf-root relative min-h-screen bg-[#0a0a0b] text-[#e8e8ea]">
      <style>{styles}</style>

      {/* Soft glow behind the player: the one memorable touch on this page */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[560px] overflow-hidden">
        <div className="mx-auto mt-16 h-72 w-2/3 rounded-full bg-gradient-to-r from-[#7c6cff]/25 to-[#38bdf8]/20 blur-[120px]" />
      </div>

      <div className="relative">
        <Navbar />
        <div
          className={`mx-auto grid grid-cols-1 gap-8 px-4 py-6 transition-all duration-300 lg:px-8 ${
            theaterMode ? "max-w-full lg:grid-cols-1" : "max-w-[1800px] lg:grid-cols-12"
          }`}
        >
          {/* Left: player, info, comments */}
          <div className={`flex min-w-0 flex-col gap-5 ${theaterMode ? "" : "lg:col-span-8 xl:col-span-9"}`}>
            <div className="relative aspect-video overflow-hidden rounded-xl bg-black ring-1 ring-white/[0.08]">
              <VideoPlayer
                key={currentVideo.id}
                src={getPlaybackSrc(currentVideo)}
                qualities={currentVideo.hlsPath ? [] : qualityOptions}
                videoId={currentVideo.id}
                isLive={currentVideo.isLive}
                handleTimeUpdate={handleTimeUpdate}
                onEnded={handleVideoEnded}
                theaterMode={theaterMode}
                onToggleTheater={() => setTheaterMode((t) => !t)}
              />

              {autoplayCountdown !== null && nextVideo && (
                <AutoplayOverlay
                  autoplayCountdown={autoplayCountdown}
                  nextVideo={nextVideo}
                  onPlayNow={() => navigate(`/watch/${nextVideo.id}`)}
                  onCancel={cancelAutoplay}
                />
              )}
            </div>

            <h1 className="pf-display text-xl font-semibold leading-snug tracking-[-0.025em] text-white sm:text-2xl">
              {currentVideo.title}
            </h1>

            <ChannelAndActionsRow
              currentVideo={currentVideo}
              subscriberCount={subscriberCount}
              isSubscribed={isSubscribed}
              subscribingLoading={subscribingLoading}
              onSubscribeToggle={handleSubscribe}
              liked={liked}
              likeCount={likeCount}
              likeLoading={likeLoading}
              likeBursts={likeBursts}
              onLikeToggle={handleLike}
              onShareClick={() => setIsShareModalOpen(true)}
            />

            <VideoStatsAndDescription
              currentVideo={currentVideo}
              displayedViews={displayedViews}
              likeCount={likeCount}
            />

            <CommentsSection
              comments={comments}
              sortedComments={sortedComments}
              commentSort={commentSort}
              setCommentSort={setCommentSort}
              newCommentText={newCommentText}
              setNewCommentText={setNewCommentText}
              onPostComment={handlePostComment}
              currentUser={currentUser}
              editingCommentId={editingCommentId}
              editCommentText={editCommentText}
              setEditCommentText={setEditCommentText}
              onStartEdit={startEditingComment}
              onCancelEdit={cancelEditingComment}
              onSaveEdit={saveEditedComment}
              onDelete={deleteComment}
            />
          </div>

          {/* Right: Up next */}
          {!theaterMode && (
            <UpNextSidebar
              sidebarVideos={sidebarVideos}
              onSelect={(vidId) => navigate(`/watch/${vidId}`)}
            />
          )}
        </div>
      </div>

      {isShareModalOpen && (
        <ShareModal
          onClose={() => setIsShareModalOpen(false)}
          shareLinks={shareLinks}
          shareAtTimestamp={shareAtTimestamp}
          setShareAtTimestamp={setShareAtTimestamp}
          currentTimeRef={currentTimeRef}
          currentVideoUrl={currentVideoUrl}
          copied={copied}
          onCopy={copyToClipboard}
        />
      )}

      {toastMessage && <Toast message={toastMessage} />}
    </div>
  );
}

const styles = `
@import url('https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500;12..96,600;12..96,700&family=Hanken+Grotesk:wght@400;500;600&display=swap');
.pf-root    { font-family: 'Hanken Grotesk', ui-sans-serif, system-ui, sans-serif; }
.pf-display { font-family: 'Bricolage Grotesque', 'Hanken Grotesk', ui-sans-serif, sans-serif; }
@keyframes likeBurst {
  0% { opacity: 0; transform: translateY(0) scale(0.8); }
  20% { opacity: 1; transform: translateY(-4px) scale(1.1); }
  100% { opacity: 0; transform: translateY(-22px) scale(1); }
}
@keyframes fade-in  { from { opacity: 0; } to { opacity: 1; } }
@keyframes modal-in { from { opacity: 0; transform: translateY(8px) scale(.97); } to { opacity: 1; transform: none; } }
@keyframes toast-in { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; } }
.fade-in  { animation: fade-in 200ms ease-out backwards; }
.modal-in { animation: modal-in 220ms cubic-bezier(.2,.7,.2,1) backwards; }
.toast-in { animation: toast-in 240ms cubic-bezier(.2,.7,.2,1) backwards; }
@media (prefers-reduced-motion: reduce) {
  .fade-in, .modal-in, .toast-in { animation: none; }
}
`;

// ---------------------------------------------------------------------------
// Presentational sub-components
// ---------------------------------------------------------------------------

function Avatar({ url, name, className = "h-10 w-10 text-sm" }) {
  return (
    <div
      className={`flex shrink-0 items-center justify-center overflow-hidden rounded-[28%] bg-[#17171a] font-semibold text-zinc-200 ${className}`}
    >
      {url ? (
        <img src={url} alt="" className="h-full w-full object-cover" />
      ) : (
        (name || "U")[0].toUpperCase()
      )}
    </div>
  );
}

// Small Cloudinary JPG when possible; falls back to a metadata-only <video>
// for non-Cloudinary files, and to an icon if the image fails.
function VideoThumb({ vid, className = "" }) {
  const [failed, setFailed] = useState(false);
  const t = thumbUrl(vid.filepath);

  if (failed || (!t && !vid.filepath)) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#111113]">
        <Film className="h-5 w-5 text-zinc-700" />
      </div>
    );
  }

  if (!t) {
    return (
      <video
        src={`${vid.filepath}#t=0.5`}
        preload="metadata"
        muted
        className={`h-full w-full object-cover ${className}`}
      />
    );
  }

  return (
    <img
      src={t}
      alt=""
      loading="lazy"
      onError={() => setFailed(true)}
      className={`h-full w-full object-cover ${className}`}
    />
  );
}

function AutoplayOverlay({ autoplayCountdown, nextVideo, onPlayNow, onCancel }) {
  return (
    <div className="fade-in absolute inset-0 z-30 flex items-center justify-center bg-black/85 p-6 backdrop-blur-sm">
      <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#0e0e10] p-5 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <span className="flex items-center gap-2 text-[12px] text-zinc-400">
            <SkipForward className="h-3.5 w-3.5" />
            Up next
          </span>
          <span
            className="pf-display bg-clip-text text-3xl font-semibold tabular-nums text-transparent"
            style={{ backgroundImage: GRAD }}
          >
            {autoplayCountdown}
          </span>
        </div>
        <div className="mb-5 flex items-center gap-3">
          <div className="aspect-video w-24 shrink-0 overflow-hidden rounded-md bg-[#111113]">
            <VideoThumb vid={nextVideo} />
          </div>
          <h4 className="line-clamp-2 text-sm font-medium leading-snug text-white">
            {nextVideo.title}
          </h4>
        </div>
        <div className="flex gap-2">
          <button
            onClick={onPlayNow}
            className={`flex-1 cursor-pointer rounded-lg bg-white py-2 text-xs font-semibold text-black transition hover:bg-zinc-200 active:scale-95 ${focusRing}`}
          >
            Play now
          </button>
          <button
            onClick={onCancel}
            className={`flex-1 cursor-pointer rounded-lg border border-white/10 py-2 text-xs font-medium text-zinc-300 transition hover:border-white/20 hover:text-white active:scale-95 ${focusRing}`}
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

function ChannelAndActionsRow({
  currentVideo,
  subscriberCount,
  isSubscribed,
  subscribingLoading,
  onSubscribeToggle,
  liked,
  likeCount,
  likeLoading,
  likeBursts,
  onLikeToggle,
  onShareClick,
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex min-w-0 items-center gap-3">
        <Avatar
          url={currentVideo.user?.avatarUrl}
          name={currentVideo.user?.channelName || "C"}
          className="h-11 w-11 text-sm"
        />
        <div className="min-w-0">
          <h3 className="truncate text-[14px] font-semibold text-white">
            {currentVideo.user?.channelName || "Channel"}
          </h3>
          <span className="text-xs text-zinc-500">{subscriberCount} subscribers</span>
        </div>

        <button
          onClick={onSubscribeToggle}
          disabled={subscribingLoading}
          className={`ml-2 flex cursor-pointer items-center gap-1.5 rounded-lg px-4 py-2 text-[13px] font-semibold transition active:scale-95 disabled:opacity-50 ${focusRing} ${
            isSubscribed
              ? "border border-white/10 text-zinc-300 hover:border-white/20 hover:text-white"
              : "bg-white text-black hover:bg-zinc-200"
          }`}
        >
          {isSubscribed && <Check className="h-3.5 w-3.5" />}
          {isSubscribed ? "Subscribed" : "Subscribe"}
        </button>
      </div>

      <div className="flex items-center gap-2">
        <button
          onClick={onLikeToggle}
          disabled={likeLoading}
          aria-pressed={liked}
          style={liked ? { backgroundImage: GRAD } : undefined}
          className={`relative flex cursor-pointer items-center gap-2 rounded-lg px-4 py-2 text-[13px] font-medium transition active:scale-95 ${focusRing} ${
            liked
              ? "text-black"
              : "border border-white/10 text-zinc-300 hover:border-white/20 hover:text-white"
          }`}
        >
          <ThumbsUp className={`h-4 w-4 ${liked ? "fill-black" : ""}`} />
          <span className="tabular-nums">{likeCount}</span>
          {likeBursts.map((b) => (
            <span
              key={b.id}
              className="pointer-events-none absolute -top-3 right-2 animate-[likeBurst_0.7s_ease-out_forwards] text-[10px] font-bold text-white"
            >
              +1
            </span>
          ))}
        </button>

        <button
          onClick={onShareClick}
          className={`flex cursor-pointer items-center gap-2 rounded-lg border border-white/10 px-4 py-2 text-[13px] font-medium text-zinc-300 transition hover:border-white/20 hover:text-white active:scale-95 ${focusRing}`}
        >
          <Share2 className="h-4 w-4" />
          Share
        </button>
      </div>
    </div>
  );
}

function VideoStatsAndDescription({ currentVideo, displayedViews, likeCount }) {
  const [expanded, setExpanded] = useState(false);
  const description = currentVideo.description?.trim();
  const dateText = currentVideo.uploadedAt
    ? new Date(currentVideo.uploadedAt).toLocaleDateString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
      })
    : null;

  return (
    <div className="rounded-xl border border-white/[0.07] bg-[#0e0e10] p-4 text-[13px]">
      <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 text-zinc-500">
        <span>
          <b className="pf-display text-[17px] font-semibold tabular-nums text-white">
            {displayedViews.toLocaleString()}
          </b>{" "}
          views
        </span>
        <span>
          <b className="pf-display text-[17px] font-semibold tabular-nums text-white">{likeCount}</b>{" "}
          likes
        </span>
        {dateText && <span>{dateText}</span>}
      </div>

      {description && (
        <>
          <p
            className={`mt-3 whitespace-pre-line leading-relaxed text-zinc-400 ${
              expanded ? "" : "line-clamp-3"
            }`}
          >
            {description}
          </p>
          {description.length > 160 && (
            <button
              onClick={() => setExpanded((e) => !e)}
              className={`mt-2 cursor-pointer text-xs font-medium text-white hover:underline ${focusRing}`}
            >
              {expanded ? "Show less" : "Show more"}
            </button>
          )}
        </>
      )}
    </div>
  );
}

function CommentsSection({
  comments,
  sortedComments,
  commentSort,
  setCommentSort,
  newCommentText,
  setNewCommentText,
  onPostComment,
  currentUser,
  editingCommentId,
  editCommentText,
  setEditCommentText,
  onStartEdit,
  onCancelEdit,
  onSaveEdit,
  onDelete,
}) {
  const currentUserId = currentUser?.id || currentUser?._id;

  return (
    <section className="mt-2 flex flex-col gap-5">
      <div className="flex items-center justify-between">
        <h3 className="pf-display flex items-center gap-2 text-lg font-semibold tracking-[-0.02em] text-white">
          {comments.length} {comments.length === 1 ? "comment" : "comments"}
        </h3>
        <button
          onClick={() => setCommentSort((s) => (s === "newest" ? "top" : "newest"))}
          className={`flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-zinc-400 transition hover:bg-white/5 hover:text-white ${focusRing}`}
        >
          <ArrowDownUp className="h-3.5 w-3.5" />
          {commentSort === "newest" ? "Newest" : "Top"}
        </button>
      </div>

      <form onSubmit={onPostComment} className="flex items-center gap-3">
        <Avatar
          url={currentUser?.avatarUrl}
          name={currentUser?.channelName || "U"}
          className="h-9 w-9 text-xs"
        />
        <input
          type="text"
          value={newCommentText}
          onChange={(e) => setNewCommentText(e.target.value)}
          placeholder="Add a comment"
          className="w-full rounded-lg border border-white/[0.07] bg-[#0e0e10] px-4 py-2.5 text-[13px] text-white outline-none transition placeholder:text-zinc-600 focus:border-white/30"
        />
        <button
          type="submit"
          disabled={!newCommentText.trim()}
          className={`flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-white px-4 py-2.5 text-[13px] font-semibold text-black transition hover:bg-zinc-200 active:scale-95 disabled:cursor-not-allowed disabled:opacity-30 ${focusRing}`}
        >
          <Send className="h-3.5 w-3.5" />
          Post
        </button>
      </form>

      <div className="flex flex-col gap-6">
        {sortedComments.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <MessageSquare className="h-5 w-5 text-zinc-700" />
            <p className="text-sm text-zinc-600">No comments yet. Be the first to say something.</p>
          </div>
        ) : (
          sortedComments.map((comm) => {
            const commentUserId = comm.user?.id || comm.userId;
            const isOwner = currentUserId && String(commentUserId) === String(currentUserId);
            const isEditing = editingCommentId === comm.id;

            return (
              <div key={comm.id} className="group flex items-start gap-3">
                <Avatar
                  url={comm.user?.avatarUrl}
                  name={comm.user?.channelName || "U"}
                  className="h-9 w-9 text-xs"
                />

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-3 text-xs">
                    <span className="font-semibold text-zinc-200">
                      {comm.user?.channelName || "User"}
                    </span>
                    <span className="text-zinc-600">
                      {comm.createdAt ? new Date(comm.createdAt).toLocaleDateString() : "Just now"}
                    </span>

                    {isOwner && !isEditing && (
                      <div className="ml-auto flex items-center gap-1 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                        <button
                          onClick={() => onStartEdit(comm)}
                          className={`cursor-pointer rounded-md px-2 py-1 text-[11px] text-zinc-400 transition hover:bg-white/5 hover:text-white ${focusRing}`}
                        >
                          Edit
                        </button>
                        <button
                          onClick={() => onDelete(comm.id)}
                          className={`cursor-pointer rounded-md px-2 py-1 text-[11px] text-red-400 transition hover:bg-red-500/10 hover:text-red-300 ${focusRing}`}
                        >
                          Delete
                        </button>
                      </div>
                    )}
                  </div>

                  {isEditing ? (
                    <div className="mt-2 flex gap-2">
                      <input
                        type="text"
                        value={editCommentText}
                        onChange={(e) => setEditCommentText(e.target.value)}
                        className="w-full rounded-lg border border-white/[0.12] bg-[#0e0e10] px-3 py-1.5 text-[13px] text-white outline-none focus:border-white/30"
                      />
                      <button
                        onClick={onSaveEdit}
                        className={`cursor-pointer rounded-lg bg-white px-3 py-1 text-xs font-semibold text-black transition hover:bg-zinc-200 ${focusRing}`}
                      >
                        Save
                      </button>
                      <button
                        onClick={onCancelEdit}
                        className={`cursor-pointer rounded-lg px-3 py-1 text-xs text-zinc-400 transition hover:bg-white/5 hover:text-white ${focusRing}`}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <p className="mt-1 whitespace-pre-line text-[13px] leading-relaxed text-zinc-300">
                      {comm.content}
                    </p>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}

function UpNextSidebar({ sidebarVideos, onSelect }) {
  return (
    <aside className="flex flex-col gap-3 lg:col-span-4 xl:col-span-3">
      <div className="flex items-baseline justify-between px-1">
        <h3 className="pf-display text-base font-semibold tracking-[-0.02em] text-white">Up next</h3>
        <span className="text-xs text-zinc-600">{sidebarVideos.length} videos</span>
      </div>

      <div className="flex max-h-[calc(100vh-8rem)] flex-col gap-1 overflow-y-auto pr-1">
        {sidebarVideos.map((vid, i) => (
          <button
            key={vid.id}
            onClick={() => onSelect(vid.id)}
            className={`group flex w-full cursor-pointer gap-3 rounded-xl p-1.5 text-left transition hover:bg-white/[0.04] ${focusRing}`}
          >
            <div className="relative aspect-video w-40 shrink-0 overflow-hidden rounded-lg bg-[#111113] ring-1 ring-inset ring-white/[0.07]">
              <VideoThumb vid={vid} className="transition duration-500 ease-out group-hover:scale-[1.04]" />
              {vid.duration && (
                <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1 py-0.5 text-[10px] font-medium leading-none tabular-nums text-white">
                  {vid.duration}
                </span>
              )}
              {i === 0 && (
                <span
                  className="absolute left-1 top-1 rounded px-1.5 py-0.5 text-[10px] font-semibold leading-none text-black"
                  style={{ backgroundImage: GRAD }}
                >
                  Next
                </span>
              )}
            </div>
            <div className="min-w-0 py-0.5">
              <h4 className="line-clamp-2 text-[13px] font-medium leading-snug text-zinc-100 group-hover:text-white">
                {vid.title}
              </h4>
              <p className="mt-1 truncate text-xs text-zinc-500">
                {vid.user?.channelName || "Channel"}
              </p>
              <p className="text-xs text-zinc-600">{(vid.views ?? 0).toLocaleString()} views</p>
            </div>
          </button>
        ))}
      </div>
    </aside>
  );
}

function ShareModal({
  onClose,
  shareLinks,
  shareAtTimestamp,
  setShareAtTimestamp,
  currentTimeRef,
  currentVideoUrl,
  copied,
  onCopy,
}) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="fade-in fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="modal-in flex w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0e0e10] shadow-2xl shadow-black/60"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4">
          <h3 className="text-[15px] font-semibold text-white">Share</h3>
          <button
            onClick={onClose}
            aria-label="Close"
            className={`cursor-pointer rounded-lg p-1.5 text-zinc-400 transition hover:bg-white/5 hover:text-white ${focusRing}`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-col gap-6 px-5 pb-6">
          <div className="grid grid-cols-4 gap-4 text-center sm:grid-cols-6">
            <ShareIconLink href={shareLinks.whatsapp} label="WhatsApp">
              <MessageSquare className="h-5 w-5" />
            </ShareIconLink>
            <ShareIconLink href={shareLinks.facebook} label="Facebook">
              <Share2 className="h-5 w-5" />
            </ShareIconLink>
            <ShareIconLink href={shareLinks.twitter} label="X">
              <span className="text-base font-bold">𝕏</span>
            </ShareIconLink>
            <ShareIconLink href={shareLinks.linkedin} label="LinkedIn">
              <span className="text-sm font-bold">in</span>
            </ShareIconLink>
            <ShareIconLink href={shareLinks.reddit} label="Reddit">
              <span className="text-sm font-bold">R</span>
            </ShareIconLink>
            <ShareIconLink href={shareLinks.email} label="Email" external={false}>
              <Mail className="h-5 w-5" />
            </ShareIconLink>
          </div>

          <label className="flex cursor-pointer select-none items-center gap-2 text-xs text-zinc-400">
            <input
              type="checkbox"
              checked={shareAtTimestamp}
              onChange={(e) => setShareAtTimestamp(e.target.checked)}
              className="h-3.5 w-3.5 cursor-pointer accent-[#a78bfa]"
            />
            Start at {formatShareTime(currentTimeRef.current)}
          </label>

          <div className="flex items-center gap-2 rounded-xl border border-white/[0.07] bg-black p-1.5">
            <input
              type="text"
              readOnly
              value={currentVideoUrl}
              className="w-full bg-transparent px-3 font-mono text-xs text-zinc-300 outline-none"
            />
            <button
              onClick={onCopy}
              className={`flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-white px-4 py-2 text-xs font-semibold text-black transition hover:bg-zinc-200 active:scale-95 ${focusRing}`}
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function ShareIconLink({ href, label, children, external = true }) {
  return (
    <a
      href={href}
      target={external ? "_blank" : undefined}
      rel={external ? "noopener noreferrer" : undefined}
      className={`group flex cursor-pointer flex-col items-center gap-1.5 rounded-xl ${focusRing}`}
    >
      <span className="flex h-12 w-12 items-center justify-center rounded-[28%] border border-white/[0.07] bg-[#111113] text-zinc-300 transition group-hover:border-transparent group-hover:bg-gradient-to-br group-hover:from-[#a78bfa] group-hover:to-[#38bdf8] group-hover:text-black">
        {children}
      </span>
      <span className="text-[11px] text-zinc-500 group-hover:text-white">{label}</span>
    </a>
  );
}

function Toast({ message }) {
  return (
    <div
      role="status"
      className="toast-in fixed bottom-6 right-6 z-50 flex items-center gap-3 rounded-lg border border-white/10 bg-[#0e0e10] px-4 py-3 text-white shadow-2xl"
    >
      <span className="h-2 w-2 animate-pulse rounded-full" style={{ backgroundImage: GRAD }} />
      <p className="text-xs font-medium">{message}</p>
    </div>
  );
}