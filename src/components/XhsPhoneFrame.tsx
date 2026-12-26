import { useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  Heart,
  Home as HomeIcon,
  MessageCircle,
  Pause,
  Play,
  Plus,
  Search,
  Share2,
  ShieldCheck,
  Sparkles,
  Star,
  User,
  Wifi,
  X,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import { NoteFeedSample, TaskStatus, TideConfig } from '../engine/types';
import {
  SwipeGestureTrace,
  filterXhsNotes,
  resolveCaptchaDragProgress,
} from '../engine/simulatorEngine';
import { formatClockTimer, formatHoursMins } from '../engine/automationEngine';
import { TideLogoMark } from './TidePrimitives';

export type PhoneScreenMode = 'home' | 'discover' | 'search' | 'viewer';
export type PhonePopupType = 'none' | 'splash' | 'teen' | 'captcha' | 'network';

interface XhsPhoneFrameProps {
  notes: NoteFeedSample[];
  activeNoteIndex: number;
  screenMode: PhoneScreenMode;
  activePopup: PhonePopupType;
  searchQuery: string;
  activeCategory: string;
  currentSlideIndex: number;
  dwellRemainingSec: number;
  dwellTotalSec: number;
  activeGesture: SwipeGestureTrace | null;
  tapRipple: { x: number; y: number; label: string; id: number } | null;
  likedIds: Record<string, boolean>;
  collectedIds: Record<string, boolean>;
  followedAuthors: Record<string, boolean>;
  taskStatus: TaskStatus;
  config: TideConfig;
  sessionElapsedSec: number;
  watchedMin: number;
  usedPercent: number;
  onChangeScreenMode: (mode: PhoneScreenMode) => void;
  onSelectNoteById: (id: string) => void;
  onChangeSearchQuery: (q: string) => void;
  onChangeCategory: (cat: string) => void;
  onManualSwipeNext: () => void;
  onManualSwipePrev: () => void;
  onChangeSlide: (idx: number) => void;
  onToggleLike: (noteId: string) => void;
  onToggleCollect: (noteId: string) => void;
  onToggleFollow: (author: string) => void;
  onAddUserComment: (noteId: string, text: string) => void;
  onDismissPopup: (source: 'manual' | 'auto') => void;
  onSolveCaptcha: () => void;
  onStartOrResume: () => void;
  onPause: () => void;
  onEmergencyStop: () => void;
}

const XHS_CATEGORIES = ['推荐', '家居收纳', '整理', '极简桌面', '护肤'];

export function XhsPhoneFrame({
  notes,
  activeNoteIndex,
  screenMode,
  activePopup,
  searchQuery,
  activeCategory,
  currentSlideIndex,
  dwellRemainingSec,
  dwellTotalSec,
  activeGesture,
  tapRipple,
  likedIds,
  collectedIds,
  followedAuthors,
  taskStatus,
  config,
  sessionElapsedSec,
  watchedMin,
  usedPercent,
  onChangeScreenMode,
  onSelectNoteById,
  onChangeSearchQuery,
  onChangeCategory,
  onManualSwipeNext,
  onManualSwipePrev,
  onChangeSlide,
  onToggleLike,
  onToggleCollect,
  onToggleFollow,
  onAddUserComment,
  onDismissPopup,
  onSolveCaptcha,
  onStartOrResume,
  onPause,
  onEmergencyStop,
}: XhsPhoneFrameProps) {
  const [floatExpanded, setFloatExpanded] = useState(false);
  const [videoPaused, setVideoPaused] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [commentDraft, setCommentDraft] = useState('');
  const [shareToast, setShareToast] = useState(false);
  const [captchaVal, setCaptchaVal] = useState(0);

  const dragStartYRef = useRef<number | null>(null);

  const currentNote = notes[activeNoteIndex % notes.length];
  const filteredNotes = useMemo(
    () => filterXhsNotes(notes, screenMode === 'search' ? searchQuery : '', screenMode === 'discover' ? activeCategory : '推荐'),
    [notes, screenMode, searchQuery, activeCategory]
  );

  const gallery = currentNote.galleryImages && currentNote.galleryImages.length > 0
    ? currentNote.galleryImages
    : [currentNote.coverImage || ''];
  const activeImageSrc =
    currentNote.type === 'image'
      ? gallery[currentSlideIndex % gallery.length]
      : currentNote.coverImage || '';

  const isLiked = Boolean(likedIds[currentNote.id]);
  const isCollected = Boolean(collectedIds[currentNote.id]);
  const isFollowed = Boolean(followedAuthors[currentNote.author]);

  const displayedLikes = (currentNote.likesCount ?? 1000) + (isLiked ? 1 : 0);
  const displayedCollects = (currentNote.collectsCount ?? 500) + (isCollected ? 1 : 0);
  const dwellProgressPct =
    dwellTotalSec > 0
      ? Math.min(100, Math.max(0, Math.round(((dwellTotalSec - dwellRemainingSec) / dwellTotalSec) * 100)))
      : 0;

  const handlePointerDown = (e: React.PointerEvent) => {
    if (screenMode !== 'viewer' || commentsOpen || activePopup !== 'none') return;
    dragStartYRef.current = e.clientY;
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (dragStartYRef.current === null || screenMode !== 'viewer' || commentsOpen || activePopup !== 'none') {
      dragStartYRef.current = null;
      return;
    }
    const deltaY = dragStartYRef.current - e.clientY;
    dragStartYRef.current = null;
    if (deltaY > 45) {
      onManualSwipeNext();
    } else if (deltaY < -45) {
      onManualSwipePrev();
    }
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (screenMode !== 'viewer' || commentsOpen || activePopup !== 'none') return;
    if (Math.abs(e.deltaY) < 28) return;
    if (e.deltaY > 0) {
      onManualSwipeNext();
    } else {
      onManualSwipePrev();
    }
  };

  const handleSubmitComment = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = commentDraft.trim();
    if (!trimmed) return;
    onAddUserComment(currentNote.id, trimmed);
    setCommentDraft('');
  };

  const handleTriggerShare = () => {
    setShareToast(true);
    window.setTimeout(() => setShareToast(false), 1600);
  };

  const handleCaptchaSlide = (val: number) => {
    setCaptchaVal(val);
    if (resolveCaptchaDragProgress(val)) {
      setCaptchaVal(0);
      onSolveCaptcha();
    }
  };

  const isLightStatusBar = screenMode === 'discover' || screenMode === 'search';

  return (
    <div
      data-testid="xhs-phone-frame"
      className="w-full max-w-[384px] mx-auto rounded-[44px] bg-[#141A20] p-[11px] shadow-[0_24px_60px_rgba(23,35,46,0.28)] border border-[#2C3945] select-none"
    >
      {/* Phone Inner Screen */}
      <div className="relative w-full h-[652px] rounded-[34px] overflow-hidden bg-[#0F1317] flex flex-col">
        {/* Android Status Bar */}
        <div
          className={`relative z-30 h-9 px-5 pt-1.5 flex items-center justify-between text-[11px] font-mono tabular-nums transition-colors ${
            isLightStatusBar
              ? 'bg-white text-[#17232E]'
              : 'bg-transparent text-white'
          }`}
        >
          <span className="font-semibold">09:41</span>

          {/* Front Camera Cutout */}
          <span
            aria-hidden="true"
            className="h-4 w-4 rounded-full bg-[#090C0F] border border-white/10"
          />

          <div className="flex items-center gap-1.5">
            {taskStatus === 'running' && (
              <span
                title="潮汐无障碍服务运行中"
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-sans font-semibold ${
                  isLightStatusBar
                    ? 'bg-[#E2F1ED] text-[#1E7A6B]'
                    : 'bg-[#1E7A6B]/85 text-white'
                }`}
              >
                潮汐
              </span>
            )}
            <span className="text-[10px]">5G</span>
            <Wifi className="h-3 w-3" aria-hidden="true" />
            <span className="text-[10px] font-semibold">88%</span>
          </div>
        </div>

        {/* SCREEN 1: ANDROID PHONE DESKTOP */}
        {screenMode === 'home' && (
          <div className="flex-1 flex flex-col justify-between p-6 pt-10 bg-gradient-to-b from-[#1E3040] via-[#1B2A38] to-[#111A22] text-white">
            <div className="text-center">
              <div className="font-serif text-[52px] font-bold leading-none tracking-[0.04em] tabular-nums">
                09:41
              </div>
              <div className="mt-2 text-xs text-white/65">
                12月23日 星期三 · Xiaomi 14 (A 号机)
              </div>
              <div className="mt-4 inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/10 border border-white/12 text-[11px] text-[#5ED9BF]">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>无障碍自动化引擎就绪 · 小红书 {config.appVersion}</span>
              </div>
            </div>

            <div className="grid grid-cols-4 gap-4 px-1">
              <button
                type="button"
                onClick={() => onChangeScreenMode('discover')}
                className="flex flex-col items-center gap-2 group focus-visible:outline-none"
              >
                <span className="relative h-14 w-14 rounded-[16px] bg-[#FF2442] shadow-lg flex items-center justify-center font-serif text-base font-bold tracking-tight text-white group-hover:scale-105 transition-transform">
                  小红书
                  <span className="absolute -top-1 -right-1 px-1 py-0.2 rounded-full bg-[#17232E] text-[8px] font-mono text-white border border-white/20">
                    8.61
                  </span>
                </span>
                <span className="text-[11px] text-white/90 font-medium">小红书</span>
              </button>

              <button
                type="button"
                onClick={() => onChangeScreenMode('viewer')}
                className="flex flex-col items-center gap-2 group focus-visible:outline-none"
              >
                <span className="h-14 w-14 rounded-[16px] bg-[#17232E] border border-white/20 shadow-lg flex items-center justify-center group-hover:scale-105 transition-transform">
                  <TideLogoMark size={34} />
                </span>
                <span className="text-[11px] text-white/90 font-medium">潮汐刷屏</span>
              </button>

              <button
                type="button"
                onClick={() => onChangeScreenMode('search')}
                className="flex flex-col items-center gap-2 group focus-visible:outline-none"
              >
                <span className="h-14 w-14 rounded-[16px] bg-white/14 border border-white/15 flex items-center justify-center text-white group-hover:scale-105 transition-transform">
                  <Search className="h-6 w-6" aria-hidden="true" />
                </span>
                <span className="text-[11px] text-white/80">赛道搜索</span>
              </button>

              <div className="flex flex-col items-center gap-2 opacity-60">
                <span className="h-14 w-14 rounded-[16px] bg-white/10 border border-white/10 flex items-center justify-center text-white">
                  <Sparkles className="h-6 w-6" aria-hidden="true" />
                </span>
                <span className="text-[11px] text-white/70">系统设置</span>
              </div>
            </div>

            <div className="rounded-[18px] bg-white/10 border border-white/15 p-3.5 text-xs text-white/80 leading-relaxed">
              点击上方 <strong className="text-white">小红书</strong> 图标进入内置真机模拟应用，支持手势刷视频、点击瀑布流笔记、搜索赛道词与实测潮汐自动脚本。
            </div>
          </div>
        )}

        {/* SCREEN 2: XIAOHONGSHU DISCOVER (2-COLUMN MASONRY FEED) */}
        {screenMode === 'discover' && (
          <div className="flex-1 flex flex-col bg-[#F7F7F7] text-[#17232E] min-h-0">
            {/* XHS Top Navigation Bar */}
            <div className="bg-white px-4 pt-1 pb-2 border-b border-[#EFEFEF]">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-[#FF2442] tracking-tight">
                  小红书
                </span>
                <div className="flex items-center gap-5 text-[14px]">
                  <span className="text-[#8B99A2]">关注</span>
                  <span className="font-bold text-[#17232E] relative after:content-[''] after:absolute after:left-1/2 after:-translate-x-1/2 after:-bottom-1 after:w-5 after:h-0.5 after:rounded-full after:bg-[#FF2442]">
                    发现
                  </span>
                  <span className="text-[#8B99A2]">附近</span>
                </div>
                <button
                  type="button"
                  onClick={() => onChangeScreenMode('search')}
                  aria-label="打开小红书搜索"
                  className="h-8 w-8 rounded-full flex items-center justify-center text-[#17232E] hover:bg-[#F4F5F2]"
                >
                  <Search className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              {/* Category Tabs */}
              <div className="mt-2.5 flex items-center gap-1.5 overflow-x-auto tide-scroll pb-0.5">
                {XHS_CATEGORIES.map((cat) => {
                  const active = activeCategory === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => onChangeCategory(cat)}
                      className={`px-2.5 py-1 rounded-full text-[11px] whitespace-nowrap shrink-0 transition-colors ${
                        active
                          ? 'bg-[#17232E] text-white font-semibold'
                          : 'bg-[#F4F5F2] text-[#4B5B67] hover:text-[#17232E]'
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 2-Column Xiaohongshu Masonry Grid */}
            <div className="flex-1 overflow-y-auto tide-scroll p-2">
              <div className="grid grid-cols-2 gap-2">
                {filteredNotes.map((note) => {
                  const isCurrent = note.id === currentNote.id;
                  const noteLiked = Boolean(likedIds[note.id]);
                  return (
                    <button
                      key={note.id}
                      type="button"
                      onClick={() => onSelectNoteById(note.id)}
                      className={`text-left bg-white rounded-[10px] overflow-hidden shadow-[0_1px_4px_rgba(0,0,0,0.04)] border transition-all group ${
                        isCurrent ? 'border-[#FF2442] ring-1 ring-[#FF2442]/30' : 'border-transparent hover:border-[#E3E7E3]'
                      }`}
                    >
                      <div className="relative aspect-[3/4] w-full bg-[#EAECE9] overflow-hidden">
                        {note.coverImage ? (
                          <img
                            src={note.coverImage}
                            alt={note.title}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                          />
                        ) : (
                          <div className="h-full w-full bg-gradient-to-br from-[#2B3D4F] to-[#17232E]" />
                        )}
                        {note.type === 'video' && (
                          <span className="absolute top-2 right-2 h-6 w-6 rounded-full bg-black/45 text-white flex items-center justify-center backdrop-blur-xs">
                            <Play className="h-3 w-3 fill-white ml-0.5" aria-hidden="true" />
                          </span>
                        )}
                        {note.isAd && (
                          <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-black/60 text-white text-[9px] font-medium">
                            赞助广告
                          </span>
                        )}
                        {isCurrent && taskStatus === 'running' && (
                          <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-[#1E7A6B]/90 text-white text-[9px] font-semibold">
                            潮汐浏览中
                          </span>
                        )}
                      </div>
                      <div className="p-2">
                        <div className="text-[12px] font-semibold text-[#17232E] leading-snug line-clamp-2">
                          {note.title}
                        </div>
                        <div className="mt-1.5 flex items-center justify-between gap-1 text-[10px] text-[#8B99A2]">
                          <span className="truncate flex items-center gap-1">
                            <span className="h-4 w-4 rounded-full bg-[#ECEFEC] text-[#4B5B67] inline-flex items-center justify-center text-[9px] font-bold shrink-0">
                              {note.author.slice(0, 1)}
                            </span>
                            <span className="truncate">{note.author}</span>
                          </span>
                          <span className="inline-flex items-center gap-0.5 shrink-0 tabular-nums">
                            <Heart
                              className={`h-3 w-3 ${noteLiked ? 'fill-[#FF2442] text-[#FF2442]' : ''}`}
                              aria-hidden="true"
                            />
                            {note.likesLabel.replace('赞', '')}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Authentic Xiaohongshu Bottom 5-Tab Bar */}
            <div className="h-12 bg-white border-t border-[#EFEFEF] px-3 flex items-center justify-between text-[11px]">
              <button
                type="button"
                onClick={() => onChangeScreenMode('discover')}
                className="font-bold text-[#17232E] px-2 py-1"
              >
                首页
              </button>
              <button
                type="button"
                onClick={() => onChangeScreenMode('viewer')}
                className="text-[#8B99A2] hover:text-[#17232E] px-2 py-1"
              >
                视频流
              </button>
              <span className="h-7 w-9 rounded-[9px] bg-[#FF2442] text-white inline-flex items-center justify-center">
                <Plus className="h-4 w-4 stroke-[2.5]" aria-hidden="true" />
              </span>
              <button
                type="button"
                onClick={() => onChangeScreenMode('search')}
                className="text-[#8B99A2] hover:text-[#17232E] px-2 py-1"
              >
                搜索
              </button>
              <button
                type="button"
                onClick={() => onChangeScreenMode('home')}
                className="text-[#8B99A2] hover:text-[#17232E] px-2 py-1 inline-flex items-center gap-1"
              >
                <User className="h-3.5 w-3.5" aria-hidden="true" />
                我
              </button>
            </div>
          </div>
        )}

        {/* SCREEN 3: XIAOHONGSHU SEARCH PAGE */}
        {screenMode === 'search' && (
          <div className="flex-1 flex flex-col bg-white text-[#17232E] min-h-0">
            <div className="px-3 py-2 border-b border-[#EFEFEF] flex items-center gap-2">
              <button
                type="button"
                onClick={() => onChangeScreenMode('discover')}
                aria-label="返回小红书发现页"
                className="h-8 w-8 rounded-full flex items-center justify-center text-[#17232E] hover:bg-[#F4F5F2] shrink-0"
              >
                <ChevronLeft className="h-5 w-5" aria-hidden="true" />
              </button>
              <div className="flex-1 h-8 rounded-full bg-[#F4F5F2] px-3 flex items-center gap-2">
                <Search className="h-3.5 w-3.5 text-[#8B99A2] shrink-0" aria-hidden="true" />
                <input
                  type="text"
                  aria-label="小红书站内搜索"
                  value={searchQuery}
                  onChange={(e) => onChangeSearchQuery(e.target.value)}
                  placeholder="搜索垂直赛道关键词…"
                  className="w-full bg-transparent text-xs text-[#17232E] placeholder:text-[#8B99A2] focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    aria-label="清空搜索词"
                    onClick={() => onChangeSearchQuery('')}
                    className="text-[#8B99A2] hover:text-[#17232E]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <span className="text-xs font-semibold text-[#FF2442] shrink-0">搜索</span>
            </div>

            {/* Active Tide Keyword Bank Quick Chips */}
            <div className="px-3.5 py-2.5 border-b border-[#F4F5F2]">
              <div className="text-[11px] font-semibold text-[#8B99A2] mb-2">
                潮汐已配置赛道词（点击即刻检索）
              </div>
              <div className="flex flex-wrap gap-1.5">
                {config.keywords.map((kw) => (
                  <button
                    key={kw.id}
                    type="button"
                    onClick={() => onChangeSearchQuery(kw.word)}
                    className={`px-2.5 py-1 rounded-full text-[11px] transition-colors ${
                      searchQuery === kw.word
                        ? 'bg-[#FF2442] text-white font-semibold'
                        : 'bg-[#F4F5F2] text-[#4B5B67] hover:bg-[#EAECE9]'
                    }`}
                  >
                    {kw.word}
                  </button>
                ))}
              </div>
            </div>

            {/* Search Results */}
            <div className="flex-1 overflow-y-auto tide-scroll p-2.5 bg-[#F7F7F7]">
              {filteredNotes.length === 0 ? (
                <div className="py-12 text-center text-xs text-[#8B99A2]">
                  未找到包含「{searchQuery}」的笔记，试试点击上方赛道词
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  {filteredNotes.map((note) => (
                    <button
                      key={note.id}
                      type="button"
                      onClick={() => onSelectNoteById(note.id)}
                      className="text-left bg-white rounded-[10px] overflow-hidden shadow-xs border border-[#EFEFEF]"
                    >
                      <div className="relative aspect-[3/4] bg-[#EAECE9]">
                        {note.coverImage && (
                          <img
                            src={note.coverImage}
                            alt={note.title}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        )}
                        {note.type === 'video' && (
                          <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/55 text-white text-[9px] font-mono">
                            {note.durationLabel}
                          </span>
                        )}
                      </div>
                      <div className="p-2">
                        <div className="text-[11px] font-semibold text-[#17232E] line-clamp-2">
                          {note.title}
                        </div>
                        <div className="mt-1 text-[10px] text-[#8B99A2] flex items-center justify-between">
                          <span className="truncate">{note.author}</span>
                          <span>{note.likesLabel}</span>
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* SCREEN 4: FULL-SCREEN XIAOHONGSHU VIDEO / IMAGE NOTE VIEWER */}
        {screenMode === 'viewer' && (
          <div
            onPointerDown={handlePointerDown}
            onPointerUp={handlePointerUp}
            onWheel={handleWheel}
            className="flex-1 relative overflow-hidden bg-[#0E1318] text-white cursor-grab active:cursor-grabbing"
          >
            {/* Full-bleed Note Photography */}
            {activeImageSrc ? (
              <img
                key={`${currentNote.id}-${currentSlideIndex}`}
                src={activeImageSrc}
                alt={currentNote.title}
                referrerPolicy="no-referrer"
                draggable={false}
                className="absolute inset-0 h-full w-full object-cover transition-opacity duration-300"
              />
            ) : (
              <div className="absolute inset-0 bg-gradient-to-b from-[#233444] to-[#0F1820]" />
            )}

            {/* Measured Contrast Scrim for WCAG legibility */}
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-t from-black/88 via-black/20 to-black/55 pointer-events-none"
            />

            {/* Top Viewer Bar */}
            <div className="relative z-20 px-3.5 pt-2 flex items-center justify-between">
              <button
                type="button"
                onClick={() => onChangeScreenMode('discover')}
                aria-label="返回发现瀑布流"
                className="h-8 px-2.5 rounded-full bg-black/35 backdrop-blur-xs text-xs font-medium inline-flex items-center gap-1 hover:bg-black/55"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                发现
              </button>

              <div className="flex items-center gap-1.5 text-[11px] bg-black/35 backdrop-blur-xs px-2.5 py-1 rounded-full">
                <span>{currentNote.type === 'video' ? '视频流' : `图文 ${currentSlideIndex + 1}/${gallery.length}`}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {activeNoteIndex + 1}/{notes.length}
                </span>
              </div>

              <button
                type="button"
                onClick={() => onChangeScreenMode('search')}
                aria-label="在小红书中搜索"
                className="h-8 w-8 rounded-full bg-black/35 backdrop-blur-xs inline-flex items-center justify-center hover:bg-black/55"
              >
                <Search className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Ad/Sponsor Banner on Ad Notes */}
            {currentNote.isAd && (
              <div className="relative z-20 mx-3.5 mt-2.5 px-3 py-1.5 rounded-[10px] bg-[#D7263D]/90 text-white text-[11px] font-semibold flex items-center justify-between">
                <span>赞助广告笔记 · 潮汐将自动快滑跳过</span>
                <span className="font-mono text-[10px]">AD</span>
              </div>
            )}

            {/* Image Carousel Left/Right Controls */}
            {currentNote.type === 'image' && gallery.length > 1 && (
              <div className="absolute inset-x-3 top-1/2 -translate-y-1/2 z-20 flex items-center justify-between pointer-events-none">
                <button
                  type="button"
                  aria-label="上一张图"
                  onClick={() => onChangeSlide((currentSlideIndex - 1 + gallery.length) % gallery.length)}
                  className="pointer-events-auto h-8 w-8 rounded-full bg-black/40 text-white inline-flex items-center justify-center hover:bg-black/65"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  aria-label="下一张图"
                  onClick={() => onChangeSlide((currentSlideIndex + 1) % gallery.length)}
                  className="pointer-events-auto h-8 w-8 rounded-full bg-black/40 text-white inline-flex items-center justify-center hover:bg-black/65"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            )}

            {/* Center Tap to Play/Pause Video */}
            {currentNote.type === 'video' && (
              <button
                type="button"
                aria-label={videoPaused ? '继续播放视频' : '暂停视频'}
                onClick={() => setVideoPaused((v) => !v)}
                className="absolute left-1/2 top-[43%] -translate-x-1/2 -translate-y-1/2 z-10 h-14 w-14 rounded-full flex items-center justify-center transition-opacity"
              >
                {videoPaused ? (
                  <span className="h-14 w-14 rounded-full bg-black/55 backdrop-blur-xs flex items-center justify-center">
                    <Play className="h-6 w-6 fill-white ml-0.5" />
                  </span>
                ) : (
                  <span className="sr-only">正在播放</span>
                )}
              </button>
            )}

            {/* Right Xiaohongshu Interactive Action Rail */}
            <div className="absolute right-3 bottom-32 z-30 flex flex-col items-center gap-4">
              {/* Manual Prev/Next Swipe Buttons for easy desktop testing */}
              <div className="flex flex-col gap-1">
                <button
                  type="button"
                  onClick={onManualSwipePrev}
                  aria-label="下滑查看上一条笔记"
                  className="h-7 w-7 rounded-full bg-black/40 hover:bg-black/65 text-white/90 inline-flex items-center justify-center"
                >
                  <ChevronUp className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={onManualSwipeNext}
                  aria-label="上滑查看下一条笔记"
                  className="h-7 w-7 rounded-full bg-black/40 hover:bg-black/65 text-white/90 inline-flex items-center justify-center"
                >
                  <ChevronDown className="h-4 w-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => onToggleLike(currentNote.id)}
                aria-label={isLiked ? '取消点赞' : '点赞笔记'}
                className="flex flex-col items-center gap-0.5 text-[11px] font-mono tabular-nums"
              >
                <Heart
                  className={`h-6 w-6 transition-transform active:scale-125 ${
                    isLiked ? 'fill-[#FF2442] text-[#FF2442]' : 'text-white'
                  }`}
                />
                <span>{displayedLikes >= 10000 ? `${(displayedLikes / 10000).toFixed(1)}万` : displayedLikes}</span>
              </button>

              <button
                type="button"
                onClick={() => onToggleCollect(currentNote.id)}
                aria-label={isCollected ? '取消收藏' : '收藏笔记'}
                className="flex flex-col items-center gap-0.5 text-[11px] font-mono tabular-nums"
              >
                <Star
                  className={`h-6 w-6 transition-transform active:scale-125 ${
                    isCollected ? 'fill-[#F5B041] text-[#F5B041]' : 'text-white'
                  }`}
                />
                <span>{displayedCollects}</span>
              </button>

              <button
                type="button"
                onClick={() => setCommentsOpen(true)}
                aria-label="打开评论区"
                className="flex flex-col items-center gap-0.5 text-[11px] font-mono tabular-nums"
              >
                <MessageCircle className="h-6 w-6 text-white" />
                <span>{currentNote.comments?.length ?? currentNote.commentsCount ?? 0}</span>
              </button>

              <button
                type="button"
                onClick={handleTriggerShare}
                aria-label="分享笔记"
                className="flex flex-col items-center gap-0.5 text-[11px]"
              >
                <Share2 className="h-5 w-5 text-white" />
                <span>分享</span>
              </button>
            </div>

            {/* Bottom Author, Caption, Tags & Live Dwell Progress */}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 px-4 pb-3 pt-10 space-y-2">
              <div className="flex items-center gap-2 pr-14">
                <span className="h-7 w-7 rounded-full bg-white/25 border border-white/40 flex items-center justify-center text-xs font-bold shrink-0">
                  {currentNote.author.slice(0, 1)}
                </span>
                <span className="text-xs font-semibold truncate">{currentNote.author}</span>
                <button
                  type="button"
                  onClick={() => onToggleFollow(currentNote.author)}
                  className={`pointer-events-auto px-2.5 py-0.5 rounded-full text-[10px] font-semibold transition-colors ${
                    isFollowed
                      ? 'bg-white/20 text-white/90'
                      : 'bg-[#FF2442] text-white'
                  }`}
                >
                  {isFollowed ? '已关注' : '+ 关注'}
                </button>
                {currentNote.location && (
                  <span className="text-[10px] text-white/60">{currentNote.location}</span>
                )}
              </div>

              <div className="pr-14">
                <div className="text-[13px] font-semibold leading-snug">
                  {currentNote.title}
                </div>
                {currentNote.description && (
                  <p className="mt-0.5 text-[11px] text-white/75 line-clamp-2 leading-relaxed">
                    {currentNote.description}
                  </p>
                )}
                <div className="mt-1 flex flex-wrap gap-1.5 text-[11px] text-[#7BD4FF]">
                  {currentNote.tags.map((t) => (
                    <span key={t}>#{t}</span>
                  ))}
                </div>
              </div>

              {/* Image Dots or Video Playback Bar */}
              {currentNote.type === 'image' && gallery.length > 1 ? (
                <div className="pointer-events-auto flex items-center justify-center gap-1.5 pt-0.5">
                  {gallery.map((_, idx) => (
                    <button
                      key={idx}
                      type="button"
                      aria-label={`切换到第 ${idx + 1} 张图片`}
                      onClick={() => onChangeSlide(idx)}
                      className={`h-1.5 rounded-full transition-all ${
                        idx === currentSlideIndex ? 'w-4 bg-white' : 'w-1.5 bg-white/40'
                      }`}
                    />
                  ))}
                </div>
              ) : (
                <div className="flex items-center gap-2 pt-0.5">
                  <div className="flex-1 h-1 rounded-full bg-white/25 overflow-hidden">
                    <div
                      className="h-full bg-white rounded-full transition-all duration-300"
                      style={{ width: `${Math.max(12, dwellProgressPct)}%` }}
                    />
                  </div>
                  <span className="font-mono text-[10px] text-white/70 tabular-nums">
                    {currentNote.durationLabel}
                  </span>
                </div>
              )}

              {/* Tide Automated Dwell Status Strip */}
              <div className="rounded-[12px] bg-[#14202B]/85 border border-white/12 px-3 py-1.5 flex items-center justify-between text-[11px] backdrop-blur-xs">
                <span className="flex items-center gap-1.5 text-white/85 truncate">
                  <span
                    className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                      taskStatus === 'running' ? 'bg-[#5ED9BF]' : 'bg-amber-400'
                    }`}
                  />
                  {taskStatus === 'running'
                    ? `潮汐自动观看中 · 剩余 ${dwellRemainingSec.toFixed(1)}s 上滑`
                    : taskStatus === 'paused'
                      ? '潮汐已暂停 · 可自由手动刷屏'
                      : '潮汐待机中 · 点击启动或手动上滑'}
                </span>
                <span className="font-mono text-[10px] text-[#5ED9BF] tabular-nums shrink-0 ml-2">
                  {config.swipeDurationMs}ms
                </span>
              </div>
            </div>

            {/* Share Copy Toast */}
            {shareToast && (
              <div className="absolute top-14 left-1/2 -translate-x-1/2 z-40 px-3 py-1.5 rounded-full bg-black/80 text-white text-[11px]">
                已复制小红书笔记链接（模拟）
              </div>
            )}

            {/* Interactive Comments Bottom Sheet */}
            {commentsOpen && (
              <div className="absolute inset-0 z-40 flex flex-col justify-end bg-black/55">
                <div className="bg-white text-[#17232E] rounded-t-[22px] max-h-[70%] flex flex-col">
                  <div className="px-4 py-3 border-b border-[#EFEFEF] flex items-center justify-between">
                    <span className="text-xs font-bold">
                      共 {currentNote.comments?.length ?? 0} 条评论
                    </span>
                    <button
                      type="button"
                      aria-label="关闭评论区"
                      onClick={() => setCommentsOpen(false)}
                      className="h-7 w-7 rounded-full hover:bg-[#F4F5F2] inline-flex items-center justify-center text-[#4B5B67]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="flex-1 overflow-y-auto tide-scroll p-4 space-y-3">
                    {(currentNote.comments ?? []).map((cm) => (
                      <div key={cm.id} className="flex items-start gap-2.5 text-xs">
                        <span className="h-7 w-7 rounded-full bg-[#ECEFEC] text-[#4B5B67] font-bold flex items-center justify-center shrink-0">
                          {cm.user.slice(0, 1)}
                        </span>
                        <div className="flex-1 min-w-0">
                          <div className="text-[11px] text-[#8B99A2]">{cm.user}</div>
                          <div className="mt-0.5 text-[#17232E] leading-relaxed">{cm.text}</div>
                          <div className="mt-1 text-[10px] text-[#8B99A2]">
                            {cm.time} · {cm.location}
                          </div>
                        </div>
                        <span className="text-[10px] text-[#8B99A2] font-mono tabular-nums flex flex-col items-center">
                          <Heart className="h-3 w-3" />
                          {cm.likes}
                        </span>
                      </div>
                    ))}
                  </div>
                  <form
                    onSubmit={handleSubmitComment}
                    className="p-3 border-t border-[#EFEFEF] flex items-center gap-2"
                  >
                    <input
                      type="text"
                      aria-label="输入模拟评论"
                      value={commentDraft}
                      onChange={(e) => setCommentDraft(e.target.value)}
                      placeholder="说点什么（本地模拟测试）…"
                      className="flex-1 h-9 rounded-full bg-[#F4F5F2] px-3.5 text-xs focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="h-9 px-3.5 rounded-full bg-[#FF2442] text-white text-xs font-semibold"
                    >
                      发送
                    </button>
                  </form>
                </div>
              </div>
            )}
          </div>
        )}

        {/* REAL-TIME BEZIER SWIPE GESTURE OVERLAY (SVG) */}
        {activeGesture && (
          <svg
            key={activeGesture.id}
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-30 h-full w-full"
          >
            <path
              d={activeGesture.svgPath}
              fill="none"
              stroke="#5ED9BF"
              strokeWidth="1.2"
              strokeDasharray="2 2"
              opacity="0.85"
              className="tide-swipe-path"
            />
            <circle
              cx={activeGesture.startX}
              cy={activeGesture.startY}
              r="3.2"
              fill="#D7263D"
              opacity="0.35"
            />
            <circle
              cx={activeGesture.endX}
              cy={activeGesture.endY}
              r="2.4"
              fill="#5ED9BF"
              opacity="0.9"
            />
          </svg>
        )}

        {/* AUTOMATED TAP RIPPLE INDICATOR */}
        {tapRipple && (
          <div
            key={tapRipple.id}
            aria-hidden="true"
            style={{ left: `${tapRipple.x}%`, top: `${tapRipple.y}%` }}
            className="pointer-events-none absolute z-40 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center"
          >
            <span className="h-10 w-10 rounded-full border-2 border-[#5ED9BF] bg-[#5ED9BF]/25 animate-ping" />
            <span className="mt-1 px-2 py-0.5 rounded bg-[#14202B]/90 text-[#5ED9BF] text-[10px] font-semibold whitespace-nowrap">
              {tapRipple.label}
            </span>
          </div>
        )}

        {/* FLOATING TIDE WAVE BALL & MINI-HUD OVER XIAOHONGSHU */}
        {screenMode !== 'home' && activePopup === 'none' && !commentsOpen && (
          <>
            <button
              type="button"
              onClick={() => setFloatExpanded((v) => !v)}
              aria-label={floatExpanded ? '收起真机潮汐悬浮窗' : '展开真机潮汐悬浮窗'}
              className="absolute right-2.5 top-[18%] z-30 h-11 w-11 rounded-full bg-[#D7263D] border-2 border-white/90 shadow-xl flex items-center justify-center hover:scale-105 transition-transform"
            >
              <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  d="M5 12.5c2.5-2.5 4.5-2.5 7 0s4.5 2.5 7 0"
                  stroke="#fff"
                  strokeWidth="2"
                  fill="none"
                  strokeLinecap="round"
                />
                <path
                  d="M5 16.5c2.5-2.5 4.5-2.5 7 0s4.5 2.5 7 0"
                  stroke="#fff"
                  strokeWidth="2"
                  fill="none"
                  strokeLinecap="round"
                  opacity="0.55"
                />
              </svg>
            </button>

            {floatExpanded && (
              <div
                data-testid="phone-tide-hud"
                className="absolute left-3 right-3 top-[27%] z-30 rounded-[16px] bg-[#14202B]/95 border border-white/15 p-3 text-white shadow-2xl backdrop-blur-sm space-y-2"
              >
                <div className="flex items-center justify-between text-[11px]">
                  <span className="inline-flex items-center gap-1.5 text-[#5ED9BF] font-semibold">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#5ED9BF]" />
                    {taskStatus === 'running' ? '运行中' : taskStatus === 'paused' ? '已暂停' : '待机'} ·{' '}
                    <span className="font-mono tabular-nums">
                      {formatClockTimer(sessionElapsedSec).slice(0, 5)}
                    </span>
                  </span>
                  <span className="font-mono text-[10px] text-white/60 tabular-nums">
                    {config.dailyMaxHours > 0
                      ? `${formatHoursMins(watchedMin).label} / ${config.dailyMaxHours}h (${usedPercent}%)`
                      : `${formatHoursMins(watchedMin).label} · 不限时长`}
                  </span>
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={taskStatus === 'running' ? onPause : onStartOrResume}
                    className="flex-1 h-8 rounded-[9px] bg-white text-[#17232E] text-[11px] font-semibold inline-flex items-center justify-center gap-1"
                  >
                    {taskStatus === 'running' ? (
                      <>
                        <Pause className="h-3 w-3" /> 暂停
                      </>
                    ) : (
                      <>
                        <Play className="h-3 w-3" /> 启动
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={onManualSwipeNext}
                    className="flex-1 h-8 rounded-[9px] bg-white/15 text-white text-[11px] font-semibold"
                  >
                    单步上滑
                  </button>
                  <button
                    type="button"
                    onClick={() => setFloatExpanded(false)}
                    className="px-2.5 h-8 rounded-[9px] bg-white/10 text-white/80 text-[11px]"
                  >
                    收起
                  </button>
                  <button
                    type="button"
                    onClick={onEmergencyStop}
                    className="px-2.5 h-8 rounded-[9px] border border-[#FF8C9B]/70 text-[#FF8C9B] text-[11px] font-semibold"
                  >
                    熔断
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        {/* REAL-PHONE POPUP OVERLAYS (SPLASH / TEEN / CAPTCHA / NETWORK) */}
        {activePopup === 'splash' && (
          <div
            data-testid="phone-popup-splash"
            className="absolute inset-0 z-40 bg-gradient-to-b from-[#2B1F23] via-[#1C2630] to-[#11181F] text-white p-6 flex flex-col justify-between"
          >
            <div className="flex justify-end pt-6">
              <button
                type="button"
                onClick={() => onDismissPopup('manual')}
                className="px-3.5 py-1.5 rounded-full bg-black/55 border border-white/25 text-xs font-semibold"
              >
                跳过广告 3s
              </button>
            </div>
            <div className="text-center space-y-2">
              <div className="text-xs text-white/60 tracking-widest">品牌开屏推广</div>
              <div className="font-serif text-3xl font-bold">极简家居美学季</div>
              <p className="text-xs text-white/70">潮汐将在识别后自动点击右上角「跳过」</p>
            </div>
            <div className="text-center font-serif text-lg font-bold text-[#FF2442]">
              小红书 · 你的生活指南
            </div>
          </div>
        )}

        {activePopup === 'teen' && (
          <div
            data-testid="phone-popup-teen"
            className="absolute inset-0 z-40 bg-black/60 flex items-center justify-center p-6"
          >
            <div className="w-full rounded-[20px] bg-white text-[#17232E] p-5 text-center space-y-3 shadow-2xl">
              <div className="mx-auto h-11 w-11 rounded-full bg-[#E2F1ED] text-[#1E7A6B] flex items-center justify-center">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <h3 className="text-base font-bold">青少年模式提示</h3>
              <p className="text-xs text-[#4B5B67] leading-relaxed">
                为呵护未成年人健康成长，小红书特别推出青少年模式，精选适龄内容。
              </p>
              <button
                type="button"
                onClick={() => onDismissPopup('manual')}
                className="w-full h-10 rounded-full bg-[#FF2442] text-white text-xs font-semibold hover:bg-[#E01E39]"
              >
                我知道了
              </button>
            </div>
          </div>
        )}

        {activePopup === 'captcha' && (
          <div
            data-testid="phone-popup-captcha"
            className="absolute inset-0 z-40 bg-black/70 flex items-center justify-center p-5"
          >
            <div className="w-full rounded-[20px] bg-white text-[#17232E] p-5 space-y-3.5 shadow-2xl">
              <div className="flex items-center gap-2 text-[#B4690E]">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <h3 className="text-sm font-bold">安全验证 · 潮汐已自动暂停</h3>
              </div>
              <p className="text-xs text-[#4B5B67] leading-relaxed">
                检测到小红书安全滑块校验，脚本已遵循安全策略立即暂停，请手动拖动下方滑块至最右侧解除验证：
              </p>
              <div className="rounded-[12px] bg-[#F4F5F2] border border-[#E3E7E3] p-3 space-y-2">
                <div className="flex justify-between text-[11px] font-mono tabular-nums text-[#4B5B67]">
                  <span>拖动滑块完成验证</span>
                  <span>{captchaVal}%</span>
                </div>
                <input
                  type="range"
                  aria-label="安全验证滑块"
                  min={0}
                  max={100}
                  value={captchaVal}
                  onChange={(e) => handleCaptchaSlide(Number(e.target.value))}
                  className="tide-range w-full"
                />
              </div>
              <button
                type="button"
                onClick={() => handleCaptchaSlide(100)}
                className="w-full h-10 rounded-[12px] bg-[#17232E] text-white text-xs font-semibold hover:bg-[#243442]"
              >
                一键完成验证并恢复运行
              </button>
            </div>
          </div>
        )}

        {activePopup === 'network' && (
          <div
            data-testid="phone-popup-network"
            className="absolute inset-0 z-40 bg-black/65 flex items-center justify-center p-6"
          >
            <div className="w-full rounded-[18px] bg-[#14202B] text-white border border-white/15 p-5 text-center space-y-3">
              <RefreshCw className="h-6 w-6 text-[#5ED9BF] mx-auto animate-spin" />
              <div className="text-sm font-semibold">弱网加载超时</div>
              <p className="text-xs text-white/65">
                潮汐已触发断网恢复策略，等待重试 1/3 后自动继续…
              </p>
              <button
                type="button"
                onClick={() => onDismissPopup('manual')}
                className="px-4 py-1.5 rounded-full bg-white/15 text-xs font-semibold hover:bg-white/25"
              >
                立即恢复网络
              </button>
            </div>
          </div>
        )}

        {/* Android Bottom System Navigation Bar */}
        <div
          className={`relative z-30 h-7 px-6 flex items-center justify-between text-[10px] ${
            isLightStatusBar ? 'bg-white text-[#8B99A2]' : 'bg-[#0B0F13] text-white/55'
          }`}
        >
          <button
            type="button"
            onClick={() =>
              onChangeScreenMode(screenMode === 'viewer' ? 'discover' : 'home')
            }
            aria-label="模拟手机返回键"
            className="px-2 py-0.5 hover:text-[#D7263D] transition-colors"
          >
            ◁ 返回
          </button>
          <button
            type="button"
            onClick={() => onChangeScreenMode('home')}
            aria-label="回到模拟手机桌面"
            className="h-1 w-24 rounded-full bg-current opacity-40 hover:opacity-80"
          />
          <button
            type="button"
            onClick={() => onChangeScreenMode('discover')}
            aria-label="切换小红书首页"
            className="px-2 py-0.5 hover:text-[#D7263D] transition-colors inline-flex items-center gap-1"
          >
            <HomeIcon className="h-3 w-3" /> 发现
          </button>
        </div>
      </div>
    </div>
  );
}
