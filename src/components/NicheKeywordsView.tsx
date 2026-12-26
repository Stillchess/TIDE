import { useEffect, useState, FormEvent } from 'react';
import {
  Plus,
  X,
  Search,
  Smartphone,
  Pencil,
  Check,
  Trash2,
  BookmarkPlus,
  ArrowRight,
} from 'lucide-react';
import { KeywordItem, TideConfig, TideNavTab } from '../engine/types';
import { NICHE_OPTIONS } from '../engine/presets';
import {
  formatNicheDisplay,
  isStaleOtherPresetKeywords,
  parseBatchTerms,
} from '../engine/automationEngine';
import { DetectedNoteCard } from '../engine/realDeviceWorkflow';
import { RealScannedNote } from '../engine/realTelemetry';
import { SemanticStatus, TideSwitch } from './TidePrimitives';

interface CustomNichePreset {
  id: string;
  sub: string;
  defaultWords: string[];
}

const STORAGE_CUSTOM_NICHES_KEY = 'tide_custom_niches_v1';
const STORAGE_NICHE_KW_MAP_KEY = 'tide_niche_kw_map_v1';

function loadCustomNiches(): CustomNichePreset[] {
  try {
    const raw = localStorage.getItem(STORAGE_CUSTOM_NICHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((item: CustomNichePreset) => {
      const words = Array.isArray(item.defaultWords) ? item.defaultWords : [];
      if (isStaleOtherPresetKeywords(words, item.id, NICHE_OPTIONS)) {
        return { ...item, defaultWords: parseBatchTerms(item.sub || '') };
      }
      return item;
    });
  } catch {
    return [];
  }
}

function loadNicheKeywordMap(): Record<string, KeywordItem[]> {
  try {
    const raw = localStorage.getItem(STORAGE_NICHE_KW_MAP_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function wordsToKeywordItems(
  words: string[],
  nicheId: string,
  videoRatio: number
): KeywordItem[] {
  const now = Date.now();
  return words.map((w, idx) => ({
    id: `kw-${nicheId}-${idx}-${now}`,
    word: w,
    status: idx === 0 ? 'active' : idx === words.length - 1 && words.length > 2 ? 'low' : 'queued',
    avgDwellSec: 0,
    viewedCount: 0,
    videoRatio,
  }));
}

interface NicheKeywordsViewProps {
  config: TideConfig;
  realNotes: RealScannedNote[];
  detectedCards: DetectedNoteCard[];
  onChangeConfig: (patch: Partial<TideConfig>) => void;
  onNavigate: (tab: TideNavTab) => void;
}

export function NicheKeywordsView({
  config,
  realNotes,
  detectedCards,
  onChangeConfig,
  onNavigate,
}: NicheKeywordsViewProps) {
  const [newKeyword, setNewKeyword] = useState('');
  const [newExclude, setNewExclude] = useState('');
  const [searchFilterTab, setSearchFilterTab] = useState<'all' | 'video' | 'image'>('all');

  // Per-niche isolated custom presets & keyword banks
  const [customNiches, setCustomNiches] = useState<CustomNichePreset[]>(loadCustomNiches);
  const [nicheKeywordMap, setNicheKeywordMap] = useState<Record<string, KeywordItem[]>>(() => {
    const stored = loadNicheKeywordMap();
    // Seed current niche if not yet recorded (and not stale polluted copy)
    const currentWords = config.keywords.map((k) => k.word);
    if (
      !stored[config.niche] &&
      !isStaleOtherPresetKeywords(currentWords, config.niche, NICHE_OPTIONS)
    ) {
      stored[config.niche] = config.keywords;
    }
    return stored;
  });

  // Draft inputs for editing/creating a niche without mutating active tab mid-typing
  const [nicheDraft, setNicheDraft] = useState(config.niche);
  const [subNicheDraft, setSubNicheDraft] = useState(config.subNiche);
  const [savedNotice, setSavedNotice] = useState('');

  // Inline keyword editing & clear confirmation state
  const [editingKwId, setEditingKwId] = useState<string | null>(null);
  const [editingKwText, setEditingKwText] = useState('');
  const [confirmClearKw, setConfirmClearKw] = useState(false);

  // Sync draft inputs when active niche changes
  useEffect(() => {
    setNicheDraft(config.niche);
    setSubNicheDraft(config.subNiche);
  }, [config.niche, config.subNiche]);

  // Auto-heal current view once if user's existing localStorage had a custom niche polluted with another built-in preset's words
  useEffect(() => {
    const words = config.keywords.map((k) => k.word);
    if (
      !NICHE_OPTIONS.some((n) => n.id === config.niche) &&
      isStaleOtherPresetKeywords(words, config.niche, NICHE_OPTIONS)
    ) {
      const cleanedTerms = parseBatchTerms(config.subNiche);
      const healed = wordsToKeywordItems(cleanedTerms, config.niche, config.videoRatio);
      onChangeConfig({ keywords: healed });
      setNicheKeywordMap((prev) => ({ ...prev, [config.niche]: healed }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_CUSTOM_NICHES_KEY, JSON.stringify(customNiches));
    } catch {
      // ignore storage quota
    }
  }, [customNiches]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_NICHE_KW_MAP_KEY, JSON.stringify(nicheKeywordMap));
    } catch {
      // ignore storage quota
    }
  }, [nicheKeywordMap]);

  const showNotice = (msg: string) => {
    setSavedNotice(msg);
    window.setTimeout(() => {
      setSavedNotice((curr) => (curr === msg ? '' : curr));
    }, 2600);
  };

  // Persist keyword mutations for the currently active niche so tab switching never loses edits
  const updateActiveNicheKeywords = (nextKeywords: KeywordItem[], targetNiche = config.niche) => {
    onChangeConfig({ keywords: nextKeywords });
    setNicheKeywordMap((prev) => ({ ...prev, [targetNiche]: nextKeywords }));
    setCustomNiches((prev) =>
      prev.map((item) =>
        item.id === targetNiche
          ? { ...item, defaultWords: nextKeywords.map((k) => k.word) }
          : item
      )
    );
  };

  const allNichePresets = [
    ...NICHE_OPTIONS.map((n) => ({ ...n, isCustom: false })),
    ...customNiches.map((n) => ({ ...n, isCustom: true })),
  ];

  // If the current active niche isn't in presets yet, include it in the tab list so tabs stay 1:1
  const nicheTabs = allNichePresets.some((p) => p.id === config.niche)
    ? allNichePresets
    : [
        ...allNichePresets,
        {
          id: config.niche,
          sub: config.subNiche,
          defaultWords: config.keywords.map((k) => k.word),
          isCustom: true,
        },
      ];

  const handleSelectNiche = (preset: { id: string; sub: string; defaultWords: string[] }) => {
    if (preset.id === config.niche) return;

    // 1. Save outgoing niche's current keywords into its own slot
    const updatedMap: Record<string, KeywordItem[]> = {
      ...nicheKeywordMap,
      [config.niche]: config.keywords,
    };

    // 2. Resolve target niche's own independent keyword bank
    let nextKeywords: KeywordItem[];
    const savedForTarget = updatedMap[preset.id];
    const savedWords = savedForTarget ? savedForTarget.map((k) => k.word) : [];

    if (
      savedForTarget &&
      !isStaleOtherPresetKeywords(savedWords, preset.id, NICHE_OPTIONS)
    ) {
      nextKeywords = savedForTarget;
    } else {
      const baseWords = isStaleOtherPresetKeywords(
        preset.defaultWords,
        preset.id,
        NICHE_OPTIONS
      )
        ? parseBatchTerms(preset.sub)
        : preset.defaultWords;
      nextKeywords = wordsToKeywordItems(baseWords, preset.id, config.videoRatio);
    }

    updatedMap[preset.id] = nextKeywords;
    setNicheKeywordMap(updatedMap);

    onChangeConfig({
      niche: preset.id,
      subNiche: preset.sub,
      keywords: nextKeywords,
    });
    setConfirmClearKw(false);
    setEditingKwId(null);
  };

  const parsedSubTerms = parseBatchTerms(subNicheDraft);
  const isCreatingNewNiche = nicheDraft.trim() !== '' && nicheDraft.trim() !== config.niche;

  const unsyncedSubTerms = parsedSubTerms.filter(
    (term) => !config.keywords.some((k) => k.word === term)
  );

  const buildMergedKeywordsFromTerms = (terms: string[], baseKeywords: KeywordItem[]) => {
    const newWords = terms.filter((t) => !baseKeywords.some((k) => k.word === t));
    if (newWords.length === 0) return { merged: baseKeywords, addedCount: 0 };
    const hasActive = baseKeywords.some((k) => k.status === 'active');
    const now = Date.now();
    const addedItems: KeywordItem[] = newWords.map((word, idx) => ({
      id: `kw-sub-${now}-${idx}`,
      word,
      status: !hasActive && idx === 0 ? 'active' : 'queued',
      avgDwellSec: 0,
      viewedCount: 0,
      videoRatio: config.videoRatio,
    }));
    return { merged: [...baseKeywords, ...addedItems], addedCount: addedItems.length };
  };

  const handleSyncSubTermsToKeywords = () => {
    if (parsedSubTerms.length === 0) return;
    // If user already typed a new niche name in the left box, commit the new niche + split terms together!
    if (isCreatingNewNiche) {
      handleCommitNichePreset(true);
      return;
    }
    const { merged, addedCount } = buildMergedKeywordsFromTerms(parsedSubTerms, config.keywords);
    if (addedCount === 0) {
      showNotice('所有细分方向已在右侧关键词库中');
      return;
    }
    updateActiveNicheKeywords(merged);
    setConfirmClearKw(false);
    showNotice(`已自动切割并导入 ${addedCount} 个词至「${config.niche}」词库`);
  };

  const handleRemoveSubTerm = (termToRemove: string) => {
    const remaining = parsedSubTerms.filter((t) => t !== termToRemove);
    const nextStr = remaining.join('、');
    setSubNicheDraft(nextStr);
    if (!isCreatingNewNiche) {
      onChangeConfig({ subNiche: nextStr });
    }
  };

  // Unified commit handler: creates/updates niche tab with its OWN isolated keyword bank (never inherits another niche's words)
  const handleCommitNichePreset = (savePreset: boolean) => {
    const nextNiche = nicheDraft.trim() || config.niche;
    if (!nextNiche) return;
    const normalizedSub = parsedSubTerms.join('、');
    setSubNicheDraft(normalizedSub);

    const switchingToDifferentNiche = nextNiche !== config.niche;
    const updatedMap: Record<string, KeywordItem[]> = {
      ...nicheKeywordMap,
      [config.niche]: config.keywords,
    };

    let targetBaseKeywords: KeywordItem[];
    if (switchingToDifferentNiche) {
      // Load target niche's OWN stored keywords if it already exists; otherwise start clean (NEVER carry over old niche words!)
      const existingTarget = updatedMap[nextNiche];
      const existingWords = existingTarget ? existingTarget.map((k) => k.word) : [];
      if (
        existingTarget &&
        !isStaleOtherPresetKeywords(existingWords, nextNiche, NICHE_OPTIONS)
      ) {
        targetBaseKeywords = existingTarget;
      } else {
        targetBaseKeywords = [];
      }
    } else {
      const currWords = config.keywords.map((k) => k.word);
      targetBaseKeywords = isStaleOtherPresetKeywords(currWords, nextNiche, NICHE_OPTIONS)
        ? []
        : config.keywords;
    }

    const { merged, addedCount } = buildMergedKeywordsFromTerms(parsedSubTerms, targetBaseKeywords);
    updatedMap[nextNiche] = merged;
    setNicheKeywordMap(updatedMap);

    onChangeConfig({
      niche: nextNiche,
      subNiche: normalizedSub || '自定义',
      keywords: merged,
    });

    if (savePreset && !NICHE_OPTIONS.some((n) => n.id === nextNiche)) {
      setCustomNiches((prev) => {
        const filtered = prev.filter((item) => item.id !== nextNiche);
        return [
          ...filtered,
          {
            id: nextNiche,
            sub: normalizedSub || '自定义',
            defaultWords: merged.map((k) => k.word),
          },
        ];
      });
    }

    setConfirmClearKw(false);
    setEditingKwId(null);

    if (switchingToDifferentNiche) {
      showNotice(
        merged.length > 0
          ? `已创建并切换至「${nextNiche}」词库（已自动切入 ${merged.length} 个细分词）`
          : `已创建并切换至「${nextNiche}」独立词库，可在右侧添加专属关键词`
      );
    } else if (addedCount > 0) {
      showNotice(`已保存「${nextNiche}」，并自动切入 ${addedCount} 个词至右侧词库`);
    } else {
      showNotice(`已更新赛道「${formatNicheDisplay(nextNiche, normalizedSub)}」`);
    }
  };

  const handleApplyCustomNiche = (e: FormEvent) => {
    e.preventDefault();
    handleCommitNichePreset(true);
  };

  const handleDeleteCustomPreset = (id: string) => {
    setCustomNiches((prev) => prev.filter((item) => item.id !== id));
    setNicheKeywordMap((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    // If deleting the currently active custom niche, switch cleanly back to first built-in preset
    if (config.niche === id) {
      const fallback = NICHE_OPTIONS[0];
      const fallbackKws =
        nicheKeywordMap[fallback.id] ??
        wordsToKeywordItems(fallback.defaultWords, fallback.id, config.videoRatio);
      onChangeConfig({
        niche: fallback.id,
        subNiche: fallback.sub,
        keywords: fallbackKws,
      });
    }
  };

  const handleAddKeyword = (e: FormEvent) => {
    e.preventDefault();
    const addedWords = parseBatchTerms(
      newKeyword,
      config.keywords.map((k) => k.word)
    );
    if (addedWords.length === 0) return;

    const hasActive = config.keywords.some((k) => k.status === 'active');
    const now = Date.now();
    const newItems: KeywordItem[] = addedWords.map((word, idx) => ({
      id: `kw-custom-${now}-${idx}`,
      word,
      status: !hasActive && idx === 0 ? 'active' : 'queued',
      avgDwellSec: 0,
      viewedCount: 0,
      videoRatio: config.videoRatio,
    }));
    updateActiveNicheKeywords([...config.keywords, ...newItems]);
    setNewKeyword('');
    setConfirmClearKw(false);
  };

  const handleStartEditKeyword = (kw: KeywordItem) => {
    setEditingKwId(kw.id);
    setEditingKwText(kw.word);
  };

  const handleSaveEditKeyword = (id: string) => {
    const cleaned = editingKwText.trim();
    if (!cleaned) {
      setEditingKwId(null);
      return;
    }
    const isDuplicate = config.keywords.some((k) => k.id !== id && k.word === cleaned);
    if (isDuplicate) {
      setEditingKwId(null);
      return;
    }
    updateActiveNicheKeywords(
      config.keywords.map((k) => (k.id === id ? { ...k, word: cleaned } : k))
    );
    setEditingKwId(null);
  };

  const handleCycleKeywordStatus = (id: string) => {
    const order: KeywordItem['status'][] = ['active', 'queued', 'low'];
    updateActiveNicheKeywords(
      config.keywords.map((k) =>
        k.id === id
          ? { ...k, status: order[(order.indexOf(k.status) + 1) % order.length] }
          : k
      )
    );
  };

  const handleRemoveKeyword = (id: string) => {
    const next = config.keywords.filter((k) => k.id !== id);
    if (next.length > 0 && !next.some((k) => k.status === 'active')) {
      next[0] = { ...next[0], status: 'active' };
    }
    updateActiveNicheKeywords(next);
    if (editingKwId === id) setEditingKwId(null);
  };

  const handleClearAllKeywords = () => {
    if (!confirmClearKw) {
      setConfirmClearKw(true);
      return;
    }
    updateActiveNicheKeywords([]);
    setConfirmClearKw(false);
    setEditingKwId(null);
  };

  const handleAddExclude = (e: FormEvent) => {
    e.preventDefault();
    const added = parseBatchTerms(newExclude, config.excludeWords);
    if (added.length === 0) return;
    onChangeConfig({ excludeWords: [...config.excludeWords, ...added] });
    setNewExclude('');
  };

  const handleEntryWeight = (key: keyof TideConfig['entryWeights'], nextVal: number) => {
    const clamped = Math.max(0, Math.min(100, nextVal));
    const others = (Object.keys(config.entryWeights) as (keyof TideConfig['entryWeights'])[]).filter(
      (k) => k !== key
    );
    const remaining = 100 - clamped;
    const currentOtherSum = others.reduce((acc, k) => acc + config.entryWeights[k], 0);
    const updated = { ...config.entryWeights, [key]: clamped };

    if (currentOtherSum === 0) {
      const share = Math.floor(remaining / others.length);
      others.forEach((k, i) => {
        updated[k] = i === others.length - 1 ? remaining - share * (others.length - 1) : share;
      });
    } else {
      let distributed = 0;
      others.forEach((k, i) => {
        if (i === others.length - 1) {
          updated[k] = Math.max(0, remaining - distributed);
        } else {
          const val = Math.round((config.entryWeights[k] / currentOtherSum) * remaining);
          updated[k] = val;
          distributed += val;
        }
      });
    }
    onChangeConfig({ entryWeights: updated });
  };

  const activeKeywordWord =
    config.keywords.find((k) => k.status === 'active')?.word ??
    config.keywords[0]?.word ??
    config.niche;

  // Combine real viewed notes + real live-detected cards from the connected phone (zero mock data)
  const combinedRealItems: RealScannedNote[] = [
    ...realNotes,
    ...detectedCards
      .filter((c) => !realNotes.some((rn) => rn.title === c.title))
      .map((c, idx) => ({
        id: `det-${idx}-${c.title}`,
        title: c.title,
        type: c.type,
        matchedKeyword: c.matchedKeyword,
        isAdOrLive: c.isAdOrLive,
        status: c.isAdOrLive ? ('skipped' as const) : ('detected' as const),
        timestamp: '当前屏识别',
      })),
  ];

  const filteredNotes = combinedRealItems.filter((n) =>
    searchFilterTab === 'all' ? true : n.type === searchFilterTab
  );

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-serif text-2xl font-bold tracking-[0.03em] text-[#17232E]">
          赛道与关键词库
        </h1>
        <p className="mt-1 text-xs text-[#8B99A2]">
          每个赛道拥有独立关键词库，支持细分方向批量自动切割与自由切换 Tab，修改后实时同步至真机执行
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left Column: Niche + Entry Weights + Content Type Split */}
        <div className="xl:col-span-6 space-y-4">
          {/* Niche Selector + Custom Niche Editor */}
          <section className="bg-white border border-[#E3E7E3] rounded-[18px] p-5 space-y-4 overflow-hidden">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-[13px] font-bold text-[#17232E] shrink-0 whitespace-nowrap">
                当前赛道
              </h2>
              <div className="min-w-0 max-w-[72%]">
                <SemanticStatus tone="teal" showLiveDot className="max-w-full">
                  <span className="truncate">
                    {formatNicheDisplay(config.niche, config.subNiche)}
                  </span>
                </SemanticStatus>
              </div>
            </div>

            {/* Preset + Saved Custom Niche Chips */}
            <div className="flex flex-wrap gap-2">
              {nicheTabs.map((opt) => {
                const selected = config.niche === opt.id;
                return (
                  <div key={opt.id} className="inline-flex items-center">
                    <button
                      type="button"
                      onClick={() => handleSelectNiche(opt)}
                      className={`px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        opt.isCustom ? 'rounded-l-full pr-2' : 'rounded-full'
                      } ${
                        selected
                          ? 'bg-[#17232E] text-white'
                          : 'bg-[#E8ECE8] text-[#4B5B67] hover:bg-[#DCE2DC] hover:text-[#17232E]'
                      }`}
                    >
                      {opt.id}
                    </button>
                    {opt.isCustom && (
                      <button
                        type="button"
                        onClick={() => handleDeleteCustomPreset(opt.id)}
                        aria-label={`删除自定义赛道 ${opt.id}`}
                        className={`px-1.5 py-1.5 rounded-r-full text-xs transition-colors ${
                          selected
                            ? 'bg-[#2A3A48] text-white/80 hover:text-white'
                            : 'bg-[#DFE5DF] text-[#6B7A85] hover:bg-[#FBEAEC] hover:text-[#D7263D]'
                        }`}
                      >
                        <X className="h-3 w-3" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Custom Niche & Sub-Niche Direct Inputs */}
            <form
              onSubmit={handleApplyCustomNiche}
              className="pt-3 border-t border-[#EEF1EE] space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8B99A2]">
                <span>输入新赛道名与细分方向（细分支持逗号、顿号、斜杠批量粘贴自动切割）</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <div className="sm:col-span-4">
                  <label htmlFor="tide-custom-niche" className="sr-only">
                    主赛道名称
                  </label>
                  <input
                    id="tide-custom-niche"
                    type="text"
                    value={nicheDraft}
                    onChange={(e) => setNicheDraft(e.target.value)}
                    placeholder="主赛道，如：宠物、穿搭..."
                    className="w-full h-9 px-3 text-xs bg-[#F4F5F2] border border-[#E3E7E3] rounded-[10px] text-[#17232E] placeholder:text-[#8B99A2] focus:outline-none focus:border-[#D7263D] focus:bg-white"
                  />
                </div>
                <div className="sm:col-span-5">
                  <label htmlFor="tide-custom-subniche" className="sr-only">
                    细分方向
                  </label>
                  <input
                    id="tide-custom-subniche"
                    type="text"
                    value={subNicheDraft}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSubNicheDraft(val);
                      if (!isCreatingNewNiche) {
                        onChangeConfig({ subNiche: val.trim() });
                      }
                    }}
                    placeholder="细分方向，如：新手养猫,猫粮推荐,驱虫..."
                    className="w-full h-9 px-3 text-xs bg-[#F4F5F2] border border-[#E3E7E3] rounded-[10px] text-[#17232E] placeholder:text-[#8B99A2] focus:outline-none focus:border-[#D7263D] focus:bg-white"
                  />
                </div>
                <div className="sm:col-span-3 flex gap-1.5">
                  <button
                    type="submit"
                    title="保存赛道并切到该赛道的独立词库，同时自动导入切割出的细分词"
                    className="flex-1 h-9 px-2.5 inline-flex items-center justify-center gap-1 rounded-[10px] bg-[#17232E] text-white text-xs font-semibold hover:bg-[#243442] transition-colors whitespace-nowrap"
                  >
                    <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{isCreatingNewNiche ? '新增赛道' : '存预设'}</span>
                  </button>
                </div>
              </div>

              {/* Auto-Split Sub-Directions Tag Panel */}
              {parsedSubTerms.length > 0 && (
                <div
                  data-testid="auto-split-subterms"
                  className="rounded-[12px] bg-[#F8F9F7] border border-[#E3E7E3] p-3 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="font-medium text-[#4B5B67]">
                      已自动切割为{' '}
                      <strong className="font-mono text-[#17232E]">{parsedSubTerms.length}</strong>{' '}
                      个细分方向
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleSyncSubTermsToKeywords}
                        disabled={!isCreatingNewNiche && unsyncedSubTerms.length === 0}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] text-[11px] font-semibold transition-colors ${
                          isCreatingNewNiche || unsyncedSubTerms.length > 0
                            ? 'bg-[#1E7A6B] text-white hover:bg-[#176457]'
                            : 'bg-[#E8F4F1] text-[#145C50] cursor-default'
                        }`}
                      >
                        {isCreatingNewNiche ? (
                          <>
                            <span>建赛道并拆入词库 ({parsedSubTerms.length})</span>
                            <ArrowRight className="h-3 w-3" aria-hidden="true" />
                          </>
                        ) : unsyncedSubTerms.length > 0 ? (
                          <>
                            <span>拆入右侧词库 (+{unsyncedSubTerms.length})</span>
                            <ArrowRight className="h-3 w-3" aria-hidden="true" />
                          </>
                        ) : (
                          <>
                            <Check className="h-3 w-3" aria-hidden="true" />
                            <span>已全部同步至词库</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSubNicheDraft('');
                          if (!isCreatingNewNiche) {
                            onChangeConfig({ subNiche: '' });
                          }
                        }}
                        className="text-[11px] text-[#8B99A2] hover:text-[#D7263D] transition-colors"
                      >
                        清空
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {parsedSubTerms.map((term) => {
                      const inKeywords =
                        !isCreatingNewNiche && config.keywords.some((k) => k.word === term);
                      return (
                        <span
                          key={term}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs border transition-colors ${
                            inKeywords
                              ? 'bg-[#E8F4F1] border-[#C8E4DD] text-[#145C50]'
                              : 'bg-white border-[#DCE2DC] text-[#17232E]'
                          }`}
                        >
                          <span>{term}</span>
                          <button
                            type="button"
                            onClick={() => handleRemoveSubTerm(term)}
                            aria-label={`移除细分方向 ${term}`}
                            className="text-[#8B99A2] hover:text-[#D7263D] transition-colors"
                          >
                            <X className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}

              {savedNotice && (
                <p className="text-[11px] font-medium text-[#1E7A6B]">{savedNotice}</p>
              )}
            </form>
          </section>

          {/* Entry Weights */}
          <section className="bg-white border border-[#E3E7E3] rounded-[18px] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-[13px] font-bold text-[#17232E]">从哪进</h2>
              <span className="text-xs text-[#8B99A2]">入口流量权重（合计 100%）</span>
            </div>

            {[
              { key: 'search' as const, label: '搜索词', color: '#D7263D' },
              { key: 'topic' as const, label: '话题页', color: '#17232E' },
              { key: 'peer' as const, label: '同行主页', color: '#1E7A6B' },
              { key: 'feed' as const, label: '推荐页', color: '#8B99A2' },
            ].map((row) => (
              <div key={row.key} className="space-y-1.5 pt-1">
                <div className="flex items-center gap-3 text-[13px]">
                  <span className="w-14 text-[#4B5B67] shrink-0">{row.label}</span>
                  <div className="flex-1 h-2 rounded-full bg-[#EDF0ED] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-200"
                      style={{
                        width: `${config.entryWeights[row.key]}%`,
                        backgroundColor: row.color,
                      }}
                    />
                  </div>
                  <span className="w-10 text-right font-mono text-xs font-semibold tabular-nums text-[#17232E]">
                    {config.entryWeights[row.key]}%
                  </span>
                </div>
                <input
                  type="range"
                  aria-label={`${row.label} 权重`}
                  min={0}
                  max={100}
                  step={5}
                  value={config.entryWeights[row.key]}
                  onChange={(e) => handleEntryWeight(row.key, Number(e.target.value))}
                  className="w-full"
                />
              </div>
            ))}
          </section>

          {/* Content Type Split & Filters */}
          <section className="bg-white border border-[#E3E7E3] rounded-[18px] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-[13px] font-bold text-[#17232E]">内容类型</h2>
              <span className="text-xs text-[#8B99A2]">视频与图文比例</span>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center gap-3 text-[13px]">
                <span className="w-10 text-[#4B5B67]">视频</span>
                <div className="flex-1 h-2 rounded-full bg-[#EDF0ED] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#D7263D] transition-all"
                    style={{ width: `${config.videoRatio}%` }}
                  />
                </div>
                <span className="w-10 text-right font-mono text-xs font-semibold tabular-nums text-[#17232E]">
                  {config.videoRatio}%
                </span>
              </div>

              <div className="flex items-center gap-3 text-[13px]">
                <span className="w-10 text-[#4B5B67]">图文</span>
                <div className="flex-1 h-2 rounded-full bg-[#EDF0ED] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#17232E] transition-all"
                    style={{ width: `${100 - config.videoRatio}%` }}
                  />
                </div>
                <span className="w-10 text-right font-mono text-xs font-semibold tabular-nums text-[#17232E]">
                  {100 - config.videoRatio}%
                </span>
              </div>

              <input
                type="range"
                aria-label="视频内容占比"
                min={0}
                max={100}
                step={5}
                value={config.videoRatio}
                onChange={(e) => onChangeConfig({ videoRatio: Number(e.target.value) })}
                className="w-full"
              />
            </div>

            <div className="pt-2 divide-y divide-[#EEF1EE]">
              <div className="py-2.5 flex items-center justify-between gap-3 text-[13px]">
                <span className="text-[#17232E]">跳过直播 / 广告 / 商品卡</span>
                <TideSwitch
                  checked={config.skipLiveAndAds}
                  label="跳过直播、广告与商品卡"
                  onChange={(v) => onChangeConfig({ skipLiveAndAds: v })}
                />
              </div>
              <div className="py-2.5 flex items-center justify-between gap-3 text-[13px]">
                <span className="text-[#17232E]">同一篇不重复看（去重）</span>
                <TideSwitch
                  checked={config.deduplicateNotes}
                  label="同一篇笔记去重不重复看"
                  onChange={(v) => onChangeConfig({ deduplicateNotes: v })}
                />
              </div>
              <div className="py-2.5 flex items-center justify-between gap-3 text-[13px]">
                <div>
                  <span className="text-[#17232E]">严格仅看命中赛道词的笔记</span>
                  <p className="text-[11px] text-[#8B99A2] mt-0.5">
                    开启后，瀑布流中未命中词库关键词的泛娱乐/无关笔记会直接跳过
                  </p>
                </div>
                <TideSwitch
                  checked={Boolean(config.strictKeywordMatch)}
                  label="严格仅看命中赛道关键词的笔记"
                  onChange={(v) => onChangeConfig({ strictKeywordMatch: v })}
                />
              </div>
            </div>
          </section>
        </div>

        {/* Right Column: Keyword Library (with per-niche Tab Switcher) + Exclude Words + Real Notes */}
        <div className="xl:col-span-6 space-y-4">
          {/* Keyword Bank */}
          <section className="bg-white border border-[#E3E7E3] rounded-[18px] p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="text-[13px] font-bold text-[#17232E] whitespace-nowrap">
                  关键词库 · {config.niche}
                </h2>
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                <span className="text-xs text-[#8B99A2] font-mono tabular-nums">
                  {config.keywords.length} 个词
                </span>
                {config.keywords.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearAllKeywords}
                    onBlur={() => setConfirmClearKw(false)}
                    className={`inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-md transition-colors ${
                      confirmClearKw
                        ? 'bg-[#D7263D] text-white'
                        : 'text-[#8B99A2] hover:bg-[#FBEAEC] hover:text-[#D7263D]'
                    }`}
                  >
                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                    <span>{confirmClearKw ? '确认清空?' : '清空'}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Per-Niche Keyword Library Tab Bar */}
            <div
              role="tablist"
              aria-label="赛道关键词库切换"
              className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-[#EEF1EE]"
            >
              {nicheTabs.map((tab) => {
                const isActive = config.niche === tab.id;
                const tabCount = isActive
                  ? config.keywords.length
                  : nicheKeywordMap[tab.id]
                    ? nicheKeywordMap[tab.id].length
                    : tab.defaultWords.length;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => handleSelectNiche(tab)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[9px] text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      isActive
                        ? 'bg-[#17232E] text-white'
                        : 'bg-[#F4F5F2] text-[#4B5B67] hover:bg-[#E8ECE8] hover:text-[#17232E]'
                    }`}
                  >
                    <span>{tab.id}</span>
                    <span
                      className={`font-mono text-[10px] tabular-nums ${
                        isActive ? 'text-white/70' : 'text-[#8B99A2]'
                      }`}
                    >
                      {tabCount}
                    </span>
                  </button>
                );
              })}
            </div>

            <form onSubmit={handleAddKeyword} className="flex gap-2">
              <label htmlFor="tide-add-kw" className="sr-only">
                添加搜索关键词
              </label>
              <input
                id="tide-add-kw"
                type="text"
                value={newKeyword}
                onChange={(e) => setNewKeyword(e.target.value)}
                placeholder={`为「${config.niche}」添加关键词（支持顿号、逗号批量添加）`}
                className="flex-1 h-9 px-3 text-xs bg-[#F4F5F2] border border-[#E3E7E3] rounded-[10px] text-[#17232E] placeholder:text-[#8B99A2] focus:outline-none focus:border-[#D7263D] focus:bg-white"
              />
              <button
                type="submit"
                className="h-9 px-3.5 inline-flex items-center gap-1 rounded-[10px] bg-[#17232E] text-white text-xs font-semibold hover:bg-[#243442] transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>添加</span>
              </button>
            </form>

            {config.keywords.length === 0 ? (
              <div className="py-8 text-center rounded-[12px] bg-[#F8F9F7] border border-dashed border-[#DCE2DC] space-y-2">
                <p className="text-xs text-[#6B7A85]">
                  「{config.niche}」词库暂无关键词，可在上方批量添加，或在左侧细分方向一键拆入
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#EEF1EE]">
                {config.keywords.map((kw) => {
                  const isEditing = editingKwId === kw.id;
                  const statusLabel =
                    kw.status === 'active' ? '使用中' : kw.status === 'queued' ? '待轮换' : '低频';
                  const tone =
                    kw.status === 'active' ? 'teal' : kw.status === 'queued' ? 'teal' : 'muted';
                  const barWidth =
                    kw.viewedCount > 0 ? Math.min(100, Math.max(12, Math.round(kw.avgDwellSec * 8))) : 0;

                  return (
                    <div key={kw.id} className="py-3 first:pt-1 last:pb-1 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        {isEditing ? (
                          <div className="flex-1 flex items-center gap-1.5">
                            <input
                              type="text"
                              autoFocus
                              aria-label="编辑关键词"
                              value={editingKwText}
                              onChange={(e) => setEditingKwText(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleSaveEditKeyword(kw.id);
                                } else if (e.key === 'Escape') {
                                  setEditingKwId(null);
                                }
                              }}
                              className="flex-1 h-8 px-2.5 text-xs font-medium bg-white border border-[#1E7A6B] rounded-[8px] text-[#17232E] focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => handleSaveEditKeyword(kw.id)}
                              aria-label="保存关键词修改"
                              className="h-8 w-8 inline-flex items-center justify-center rounded-[8px] bg-[#1E7A6B] text-white hover:bg-[#176457]"
                            >
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingKwId(null)}
                              aria-label="取消关键词修改"
                              className="h-8 w-8 inline-flex items-center justify-center rounded-[8px] bg-[#EEF1EE] text-[#4B5B67] hover:bg-[#E2E6E2]"
                            >
                              <X className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => handleStartEditKeyword(kw)}
                              title="点击直接修改关键词"
                              className="group inline-flex items-center gap-1.5 text-left text-sm font-semibold text-[#17232E] hover:text-[#1E7A6B] transition-colors"
                            >
                              <span>{kw.word}</span>
                              <Pencil
                                className="h-3 w-3 text-[#8B99A2] opacity-60 group-hover:opacity-100 group-hover:text-[#1E7A6B]"
                                aria-hidden="true"
                              />
                            </button>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleCycleKeywordStatus(kw.id)}
                                aria-label={`切换关键词 ${kw.word} 的轮换状态`}
                                className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D7263D] rounded-full"
                              >
                                <SemanticStatus tone={tone} showLiveDot={kw.status === 'active'}>
                                  {statusLabel}
                                </SemanticStatus>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveKeyword(kw.id)}
                                aria-label={`移除关键词 ${kw.word}`}
                                className="h-6 w-6 inline-flex items-center justify-center rounded-md text-[#8B99A2] hover:bg-[#FBEAEC] hover:text-[#D7263D] transition-colors"
                              >
                                <X className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#8B99A2] font-mono tabular-nums">
                        <span>
                          实测平均停留{' '}
                          <strong className="text-[#4B5B67]">
                            {kw.viewedCount > 0 ? `${kw.avgDwellSec.toFixed(1)}s` : '0.0s'}
                          </strong>
                        </span>
                        <span>
                          真机已看 <strong className="text-[#4B5B67]">{kw.viewedCount} 篇</strong>
                        </span>
                      </div>

                      <div className="h-1 w-full rounded-full bg-[#EDF0ED] overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: `${barWidth}%`,
                            backgroundColor: kw.status === 'low' ? '#B9C3BF' : '#1E7A6B',
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <p className="text-[11px] text-[#8B99A2]">
              每个赛道词库独立保存，点击上方赛道 Tab 即可秒切对应词库；修改后实时同步至「真机测试」
            </p>
          </section>

          {/* Exclude Words */}
          <section className="bg-white border border-[#E3E7E3] rounded-[18px] p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[13px] font-bold text-[#17232E]">排除词（标题含以下词自动跳过）</h2>
              {config.excludeWords.length > 0 && (
                <button
                  type="button"
                  onClick={() => onChangeConfig({ excludeWords: [] })}
                  className="text-[11px] text-[#8B99A2] hover:text-[#D7263D] transition-colors"
                >
                  清空排除词
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {config.excludeWords.length === 0 ? (
                <span className="text-xs text-[#8B99A2]">暂未设置排除词</span>
              ) : (
                config.excludeWords.map((word) => (
                  <button
                    key={word}
                    type="button"
                    onClick={() =>
                      onChangeConfig({
                        excludeWords: config.excludeWords.filter((w) => w !== word),
                      })
                    }
                    aria-label={`移除排除词 ${word}`}
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs bg-[#E8ECE8] text-[#4B5B67] hover:bg-[#FBEAEC] hover:text-[#D7263D] transition-colors"
                  >
                    <span>{word}</span>
                    <X className="h-3 w-3 opacity-65" aria-hidden="true" />
                  </button>
                ))
              )}
            </div>
            <form onSubmit={handleAddExclude} className="flex gap-2 pt-1">
              <label htmlFor="tide-add-exclude" className="sr-only">
                添加排除词
              </label>
              <input
                id="tide-add-exclude"
                type="text"
                value={newExclude}
                onChange={(e) => setNewExclude(e.target.value)}
                placeholder="输入需屏蔽的词（支持顿号、逗号批量添加，如：推广、团购）"
                className="flex-1 h-9 px-3 text-xs bg-[#F4F5F2] border border-[#E3E7E3] rounded-[10px] text-[#17232E] placeholder:text-[#8B99A2] focus:outline-none focus:border-[#D7263D] focus:bg-white"
              />
              <button
                type="submit"
                className="h-9 px-3 rounded-[10px] border border-dashed border-[#B9C3BF] text-xs font-medium text-[#4B5B67] hover:border-[#17232E] hover:text-[#17232E] transition-colors whitespace-nowrap shrink-0"
              >
                ＋ 添加排除词
              </button>
            </form>
          </section>

          {/* Real Phone Scanned & Viewed Notes Feed (Zero Mock Data) */}
          <section className="bg-white border border-[#E3E7E3] rounded-[18px] p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[13px] font-bold text-[#17232E]">真机实测识别与已看笔记</h2>
              <div className="flex items-center gap-1.5">
                {[
                  { id: 'all' as const, label: '全部' },
                  { id: 'video' as const, label: '视频' },
                  { id: 'image' as const, label: '图文' },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSearchFilterTab(t.id)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                      searchFilterTab === t.id
                        ? 'bg-[#17232E] text-white'
                        : 'bg-[#E8ECE8] text-[#4B5B67] hover:text-[#17232E]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2 rounded-[12px] bg-[#F4F5F2] border border-[#E3E7E3] px-3 py-2 text-xs">
              <Search className="h-3.5 w-3.5 text-[#8B99A2]" aria-hidden="true" />
              <strong className="font-semibold text-[#17232E]">{activeKeywordWord}</strong>
              <span className="ml-auto text-[11px] text-[#8B99A2]">
                实时同步真机页面节点识别结果
              </span>
            </div>

            {filteredNotes.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <p className="text-xs text-[#8B99A2]">
                  暂无真机识别或浏览过的真实笔记。连接手机并在小红书运行一次识别/浏览后，真实笔记标题会显示在这里。
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('simulator')}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#D7263D] hover:underline"
                >
                  <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
                  前往真机测试 ›
                </button>
              </div>
            ) : (
              <div className="divide-y divide-[#EEF1EE]">
                {filteredNotes.slice(0, 8).map((note) => (
                  <div key={note.id} className="py-2.5 flex items-center gap-3">
                    <div
                      className={`w-12 h-12 rounded-[10px] shrink-0 flex items-center justify-center font-serif text-xs ${
                        note.type === 'video'
                          ? 'bg-[#17232E] text-white/90'
                          : 'bg-[#E8F4F1] text-[#145C50]'
                      }`}
                    >
                      {note.type === 'video' ? '视频' : '图文'}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-semibold text-[#17232E] truncate">
                        {note.title}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="text-[#8B99A2] font-mono tabular-nums">
                          {note.timestamp}
                          {note.matchedKeyword ? ` · 命中「${note.matchedKeyword}」` : ''}
                          {note.dwellSec ? ` · 停留 ${note.dwellSec}s` : ''}
                        </span>
                        <span
                          className={
                            note.isAdOrLive
                              ? 'text-[#D7263D] font-medium'
                              : note.status === 'viewed'
                                ? 'text-[#1E7A6B] font-semibold'
                                : 'text-[#4B5B67]'
                          }
                        >
                          {note.isAdOrLive
                            ? '广告/直播跳过'
                            : note.status === 'viewed'
                              ? '真机已看 ✓'
                              : '当前屏识别'}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
