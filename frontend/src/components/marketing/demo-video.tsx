"use client";

import { useEffect, useRef, useState } from "react";
import { Captions, CaptionsOff, Maximize, Minimize, Pause, Play, Volume2, VolumeX } from "lucide-react";

import { cn } from "@/lib/utils";

import { DEMO_CHAPTERS } from "./content";

const fmt = (s: number) => {
  if (!Number.isFinite(s)) return "0:00";
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return `${m}:${r.toString().padStart(2, "0")}`;
};

/**
 * Real screen recording of the product (public/video/deenx-wa-tour.mp4),
 * with custom controls, chapter navigation and English captions.
 * The recording has no soundtrack, so the volume control only matters
 * if the file is replaced with a narrated version.
 */
export function DemoVideo() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [muted, setMuted] = useState(true);
  const [volume, setVolume] = useState(1);
  const [captions, setCaptions] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [started, setStarted] = useState(false);

  const chapterIndex = DEMO_CHAPTERS.reduce((acc, c, i) => (time >= c.start - 0.05 ? i : acc), 0);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    for (const track of Array.from(v.textTracks)) {
      if (track.kind === "captions") track.mode = captions ? "showing" : "hidden";
    }
  }, [captions, started]);

  useEffect(() => {
    const onFs = () => setFullscreen(document.fullscreenElement === wrapRef.current);
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  const toggle = () => {
    const v = videoRef.current;
    if (!v) return;
    setStarted(true);
    if (v.paused || v.ended) void v.play();
    else v.pause();
  };

  const seek = (t: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = Math.max(0, Math.min(t, v.duration || t));
    setTime(v.currentTime);
  };

  const jumpTo = (t: number) => {
    seek(t);
    setStarted(true);
    void videoRef.current?.play();
  };

  const toggleFullscreen = () => {
    const el = wrapRef.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void el.requestFullscreen?.();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const tag = (e.target as HTMLElement).tagName;
    if (tag === "INPUT" || tag === "BUTTON") return;
    if (e.key === " " || e.key === "k") { e.preventDefault(); toggle(); }
    else if (e.key === "ArrowRight") { e.preventDefault(); seek(time + 5); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); seek(time - 5); }
    else if (e.key === "f") toggleFullscreen();
    else if (e.key === "c") setCaptions((c) => !c);
  };

  const progress = duration ? (time / duration) * 100 : 0;

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
      <div
        ref={wrapRef}
        tabIndex={0}
        onKeyDown={onKeyDown}
        aria-label="DeenX WA product demo video player. Space to play or pause, arrow keys to seek, F for fullscreen, C for captions."
        className={cn(
          "group relative overflow-hidden rounded-2xl border-[6px] border-white bg-navy shadow-[0_30px_60px_-25px_rgba(4,120,87,0.45)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand",
          fullscreen && "flex items-center rounded-none",
        )}
      >
        <video
          ref={videoRef}
          className="aspect-[16/10] w-full bg-navy"
          poster="/video/deenx-wa-tour-poster.webp"
          preload="metadata"
          playsInline
          muted={muted}
          onClick={toggle}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
          onVolumeChange={(e) => { setMuted(e.currentTarget.muted); setVolume(e.currentTarget.volume); }}
        >
          <source src="/video/deenx-wa-tour.mp4" type="video/mp4" />
          <track kind="captions" src="/video/captions-en.vtt" srcLang="en" label="English" default />
          <track kind="chapters" src="/video/chapters-en.vtt" srcLang="en" label="Chapters" />
          Your browser cannot play this video. You can <a href="/video/deenx-wa-tour.mp4">download it</a> instead.
        </video>

        {!started && (
          <button
            type="button"
            onClick={toggle}
            className="absolute inset-0 flex items-center justify-center bg-navy/30 transition hover:bg-navy/20"
            aria-label="Play product demo"
          >
            <span className="flex h-20 w-20 items-center justify-center rounded-full bg-brand text-white shadow-xl shadow-brand/40 ring-8 ring-white/15 transition group-hover:scale-105">
              <Play className="ml-1 h-8 w-8" fill="currentColor" aria-hidden="true" />
            </span>
          </button>
        )}

        {/* Controls */}
        <div
          className={cn(
            "absolute inset-x-0 bottom-0 bg-gradient-to-t from-navy/90 via-navy/50 to-transparent px-3 pb-3 pt-10 transition-opacity sm:px-4",
            started && playing ? "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100" : "opacity-100",
            !started && "pointer-events-none opacity-0",
          )}
        >
          <div className="relative h-1.5">
            <div className="absolute inset-0 rounded-full bg-white/25" />
            <div className="absolute inset-y-0 left-0 rounded-full bg-brand" style={{ width: `${progress}%` }} />
            {duration > 0 && DEMO_CHAPTERS.slice(1).map((c) => (
              <span key={c.start} className="absolute top-0 h-1.5 w-0.5 bg-navy/70" style={{ left: `${(c.start / duration) * 100}%` }} aria-hidden="true" />
            ))}
            <input
              type="range"
              min={0}
              max={duration || 0}
              step={0.1}
              value={time}
              onChange={(e) => seek(Number(e.target.value))}
              aria-label="Seek"
              aria-valuetext={`${fmt(time)} of ${fmt(duration)}`}
              className="absolute -top-1.5 left-0 h-4 w-full cursor-pointer opacity-0"
            />
          </div>
          <div className="mt-2.5 flex items-center gap-1 text-white sm:gap-2">
            <CtrlButton label={playing ? "Pause" : "Play"} onClick={toggle}>
              {playing ? <Pause className="h-5 w-5" fill="currentColor" /> : <Play className="h-5 w-5" fill="currentColor" />}
            </CtrlButton>
            <CtrlButton
              label={muted ? "Unmute" : "Mute"}
              onClick={() => { const v = videoRef.current; if (v) v.muted = !v.muted; }}
            >
              {muted || volume === 0 ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
            </CtrlButton>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              onChange={(e) => {
                const v = videoRef.current;
                if (!v) return;
                v.volume = Number(e.target.value);
                v.muted = v.volume === 0;
              }}
              aria-label="Volume"
              className="hidden w-20 accent-brand sm:block"
            />
            <span className="ml-1 text-xs tabular-nums text-white/80 sm:text-sm">
              {fmt(time)} / {fmt(duration)}
            </span>
            <span className="ml-2 hidden truncate text-sm text-white/80 md:block">· {DEMO_CHAPTERS[chapterIndex].title}</span>
            <span className="flex-1" />
            <CtrlButton label={captions ? "Turn captions off" : "Turn captions on"} onClick={() => setCaptions((c) => !c)} pressed={captions}>
              {captions ? <Captions className="h-5 w-5" /> : <CaptionsOff className="h-5 w-5" />}
            </CtrlButton>
            <CtrlButton label={fullscreen ? "Exit fullscreen" : "Fullscreen"} onClick={toggleFullscreen}>
              {fullscreen ? <Minimize className="h-5 w-5" /> : <Maximize className="h-5 w-5" />}
            </CtrlButton>
          </div>
        </div>
      </div>

      <nav aria-label="Video chapters" className="rounded-2xl border border-line bg-white p-2 shadow-[0_12px_32px_-16px_rgba(4,120,87,0.25)]">
        <p className="px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-[0.14em] text-slate-muted">Chapters</p>
        <ol>
          {DEMO_CHAPTERS.map((c, i) => {
            const active = started && i === chapterIndex;
            return (
              <li key={c.start}>
                <button
                  type="button"
                  onClick={() => jumpTo(c.start)}
                  aria-current={active ? "true" : undefined}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand",
                    active ? "bg-brand-50 text-brand-dark" : "text-ink/80 hover:bg-surface hover:text-ink",
                  )}
                >
                  <span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold", active ? "bg-brand text-white" : "bg-surface text-ink/60")}>
                    {i + 1}
                  </span>
                  <span className="flex-1 font-medium">{c.title}</span>
                  <span className="text-xs tabular-nums text-slate-muted">{fmt(c.start)}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>
    </div>
  );
}

function CtrlButton({
  label,
  onClick,
  pressed,
  children,
}: {
  label: string;
  onClick: () => void;
  pressed?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      className="inline-flex h-9 w-9 items-center justify-center rounded-lg transition hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
    >
      {children}
    </button>
  );
}
