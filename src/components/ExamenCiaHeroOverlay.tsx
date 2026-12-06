import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Eye,
  EyeOff,
  Maximize2,
  Minimize2,
  Moon,
  RotateCcw,
  Search,
  Sun,
  X,
  XCircle,
} from 'lucide-react';
import { useScreenRecorder } from '../contexts/ScreenRecorderContext';
import {
  CiaChoiceKey,
  EXAMEN_CIA_DATA,
  ExamenCiaEntry,
  ExamenCiaGroup,
  getExamenCiaRubriqueLabel,
} from '../data/examenCiaData';

interface ExamenCiaHeroOverlayProps {
  isOpen: boolean;
  selectedGroupId: string | null;
  onSelectGroupId: (groupId: string | null) => void;
  groupsOverride?: ExamenCiaGroup[];
  modeLabel?: string;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
  onClose: () => void;
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

const CHOICE_KEYS: CiaChoiceKey[] = ['A', 'B', 'C', 'D'];

export function ExamenCiaHeroOverlay({
  isOpen,
  selectedGroupId,
  onSelectGroupId,
  groupsOverride,
  modeLabel = 'Mode statique',
  theme = 'dark',
  onToggleTheme,
  onClose,
}: ExamenCiaHeroOverlayProps) {
  const {
    fullscreenAuto,
    toggleFullscreenAuto,
    isFullscreen,
    toggleFullscreenManual,
    applyAutoFullscreenForView,
    registerFullscreenHost,
    updateRecordingContext,
    switchSettings,
  } = useScreenRecorder();
  const groups = groupsOverride && groupsOverride.length > 0 ? groupsOverride : EXAMEN_CIA_DATA.groups;
  const totalGroups = groups.length;
  const totalCours = useMemo(
    () =>
      groups.reduce(
        (sum, grp) => sum + grp.entries.filter((e) => e.kind === 'cours').length,
        0
      ),
    [groups]
  );
  const totalQcm = useMemo(
    () =>
      groups.reduce(
        (sum, grp) => sum + grp.entries.filter((e) => e.kind === 'qcm').length,
        0
      ),
    [groups]
  );
  const totalEntries = totalCours + totalQcm;

  const initialGroupIndex =
    selectedGroupId !== null
      ? Math.max(
          0,
          groups.findIndex((g) => g.id === selectedGroupId)
        )
      : 0;

  const [groupIndex, setGroupIndex] = useState(initialGroupIndex);
  const [explorerOpen, setExplorerOpen] = useState(false);
  const [activeEntryId, setActiveEntryId] = useState<string>(
    groups[initialGroupIndex]?.entries[0]?.id ?? 'A1.1'
  );
  const [expandedGroupId, setExpandedGroupId] = useState<string | null>(
    groups[initialGroupIndex]?.id ?? 'A1'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | 'cours' | 'qcm'>('all');
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, CiaChoiceKey>>({});
  const [revealedComments, setRevealedComments] = useState<Record<string, boolean>>({});

  const touchStartX = useRef<number | null>(null);
  const detailScrollRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);

  const handleToggleFullscreen = useCallback(() => {
    toggleFullscreenManual();
  }, [toggleFullscreenManual]);

  useEffect(() => {
    if (isOpen) {
      applyAutoFullscreenForView();
      registerFullscreenHost(overlayRef.current);
    } else {
      registerFullscreenHost(null);
      if (typeof document !== 'undefined' && document.fullscreenElement) {
        document.exitFullscreen?.().catch(() => {});
      }
    }
    return () => {
      registerFullscreenHost(null);
    };
  }, [isOpen, applyAutoFullscreenForView, registerFullscreenHost]);

  const safeGroupIndex = Math.max(0, Math.min(totalGroups - 1, groupIndex));
  const activeGroup = groups[safeGroupIndex] ?? groups[0];

  const normalizedQuery = useMemo(() => normalizeText(searchQuery.trim()), [searchQuery]);

  const filteredGroups: ExamenCiaGroup[] = useMemo(() => {
    if (!normalizedQuery && kindFilter === 'all') {
      return groups;
    }
    return groups
      .map((grp) => {
        const filteredEntries = grp.entries.filter((entry) => {
          if (kindFilter !== 'all' && entry.kind !== kindFilter) return false;
          if (!normalizedQuery) return true;
          const choicesText = entry.choices
            ? `${entry.choices.A} ${entry.choices.B} ${entry.choices.C} ${entry.choices.D}`
            : '';
          const haystack = normalizeText(
            `${entry.code} ${entry.rubrique} ${entry.title} ${entry.content} ${choicesText}`
          );
          return haystack.includes(normalizedQuery);
        });
        return { ...grp, entries: filteredEntries };
      })
      .filter((grp) => grp.entries.length > 0);
  }, [groups, normalizedQuery, kindFilter]);

  const flatFilteredItems = useMemo(() => {
    const items: { group: ExamenCiaGroup; entry: ExamenCiaEntry }[] = [];
    filteredGroups.forEach((grp) => {
      grp.entries.forEach((entry) => {
        items.push({ group: grp, entry });
      });
    });
    return items;
  }, [filteredGroups]);

  const activeItemIndex = flatFilteredItems.findIndex(
    (item) => item.entry.id === activeEntryId
  );
  const safeActiveItemIndex = activeItemIndex >= 0 ? activeItemIndex : 0;
  const currentEntry = flatFilteredItems[safeActiveItemIndex] ?? null;

  useEffect(() => {
    if (!isOpen) return;
    if (explorerOpen && currentEntry) {
      updateRecordingContext(
        `E-CIA EXAM · ${modeLabel}`,
        `${currentEntry.entry.code} — ${currentEntry.group.shortTitle}`
      );
    } else if (activeGroup) {
      updateRecordingContext(
        `E-CIA EXAM · ${modeLabel}`,
        `${activeGroup.code} — ${activeGroup.shortTitle}`
      );
    }
  }, [isOpen, explorerOpen, currentEntry, activeGroup, modeLabel, updateRecordingContext]);

  const goToGroupSlide = (target: number) => {
    const clamped = Math.max(0, Math.min(totalGroups - 1, target));
    const targetGrp = groups[clamped];
    setGroupIndex(clamped);
    if (targetGrp) {
      onSelectGroupId(targetGrp.id);
      setExpandedGroupId(targetGrp.id);
      if (targetGrp.entries[0]) {
        setActiveEntryId(targetGrp.entries[0].id);
      }
    }
  };

  const openExplorerAt = (grpIdx: number, entryId?: string, focusSearch = false) => {
    const targetGrp = groups[grpIdx] ?? groups[0];
    setGroupIndex(grpIdx);
    setSearchQuery('');
    setKindFilter('all');
    if (targetGrp) {
      onSelectGroupId(targetGrp.id);
      setExpandedGroupId(targetGrp.id);
      setActiveEntryId(entryId ?? targetGrp.entries[0]?.id ?? 'A1.1');
    }
    setExplorerOpen(true);
    if (focusSearch) {
      setTimeout(() => {
        searchInputRef.current?.focus();
      }, 60);
    }
  };

  const handleJumpToQcm = () => {
    const qcmIdx = groups.findIndex((g) => g.kind === 'qcm');
    if (qcmIdx >= 0) {
      openExplorerAt(qcmIdx);
    }
  };

  useEffect(() => {
    if (detailScrollRef.current) {
      detailScrollRef.current.scrollTop = 0;
    }
  }, [explorerOpen, activeEntryId]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const targetTag = (e.target as HTMLElement | null)?.tagName;
      const isTyping = targetTag === 'INPUT' || targetTag === 'TEXTAREA';

      if (explorerOpen) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setExplorerOpen(false);
        } else if (!isTyping && e.key === 'ArrowRight' && flatFilteredItems.length > 0) {
          const next = flatFilteredItems[safeActiveItemIndex + 1];
          if (next) {
            e.preventDefault();
            setActiveEntryId(next.entry.id);
            setExpandedGroupId(next.group.id);
          }
        } else if (!isTyping && e.key === 'ArrowLeft' && flatFilteredItems.length > 0) {
          const prev = flatFilteredItems[safeActiveItemIndex - 1];
          if (prev) {
            e.preventDefault();
            setActiveEntryId(prev.entry.id);
            setExpandedGroupId(prev.group.id);
          }
        }
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        const nextIdx = Math.min(totalGroups - 1, safeGroupIndex + 1);
        setGroupIndex(nextIdx);
        const targetGrp = groups[nextIdx];
        if (targetGrp) {
          onSelectGroupId(targetGrp.id);
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        const prevIdx = Math.max(0, safeGroupIndex - 1);
        setGroupIndex(prevIdx);
        const targetGrp = groups[prevIdx];
        if (targetGrp) {
          onSelectGroupId(targetGrp.id);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isOpen,
    explorerOpen,
    flatFilteredItems,
    safeActiveItemIndex,
    safeGroupIndex,
    totalGroups,
    groups,
    onSelectGroupId,
    onClose,
  ]);

  if (!isOpen) return null;

  const qcmGroupIndex = groups.findIndex((g) => g.kind === 'qcm');

  return (
    <div
      ref={overlayRef}
      className={`fixed inset-0 z-50 bg-[#141414] text-[#f5f5f5] ${
        explorerOpen ? 'overflow-hidden' : 'overflow-y-auto'
      } ${theme === 'light' ? 'theme-light-overlay' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label="Examen CIA cours intégral — Mode plein écran"
    >
      <div
        className={`mx-auto flex flex-col items-center transition-all ${
          isFullscreen
            ? 'min-h-dvh w-full max-w-none justify-between px-3 pt-3 pb-4 sm:px-6 sm:pt-4 sm:pb-5'
            : 'min-h-screen max-w-[1360px] px-4 pt-6 pb-10 sm:px-8 sm:pt-7'
        }`}
      >
        {/* Top Row: Entry count + Brand + Fullscreen + Theme Switch + Close */}
        <div className="flex w-full items-center justify-between gap-4">
          <div className="hidden items-center gap-2 text-xs text-[#a8a8a8] tabular-nums sm:flex sm:w-64">
            <Award className="h-4 w-4 text-[#ec4899]" />
            <span>
              {totalCours} fiches · {totalQcm} QCM
            </span>
          </div>

          <div className="flex items-center gap-2.5 text-xl font-bold tracking-tight text-[#f5f5f5]">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-[#8B0000] to-[#ec4899] text-sm font-bold text-white">
              CIA
            </span>
            <span className="whitespace-nowrap">E-CIA EXAM · {modeLabel}</span>
          </div>

          <div className="flex w-auto items-center justify-end gap-2 sm:w-64">
            {switchSettings.fullscreenManual.visible && (
              <button
                type="button"
                role="switch"
                aria-checked={isFullscreen}
                onClick={handleToggleFullscreen}
                title={
                  isFullscreen
                    ? 'Désactiver le plein écran (mode normal)'
                    : 'Activer le mode plein écran'
                }
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  isFullscreen
                    ? 'border-[#ec4899] bg-[#ec4899]/15 text-[#f5f5f5]'
                    : 'border-[#2c2c2c] bg-[#1e1e1e] text-[#f5f5f5] hover:border-[#ec4899]'
                }`}
              >
                {isFullscreen ? (
                  <Minimize2 className="h-3.5 w-3.5 text-[#ec4899]" />
                ) : (
                  <Maximize2 className="h-3.5 w-3.5 text-[#ec4899]" />
                )}
                <span className="hidden sm:inline">
                  {isFullscreen ? 'Mode normal' : 'Plein écran'}
                </span>
              </button>
            )}
            {onToggleTheme && (
              <button
                type="button"
                onClick={onToggleTheme}
                aria-label={theme === 'dark' ? 'Passer au thème clair' : 'Passer au thème sombre'}
                title={theme === 'dark' ? 'Passer au thème clair' : 'Passer au thème sombre'}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#2c2c2c] bg-[#1e1e1e] px-3 py-2 text-xs font-semibold text-[#f5f5f5] transition-colors hover:border-[#ec4899] whitespace-nowrap shrink-0"
              >
                {theme === 'dark' ? (
                  <>
                    <Sun className="h-3.5 w-3.5 text-[#ec4899]" />
                    <span className="hidden sm:inline">Clair</span>
                  </>
                ) : (
                  <>
                    <Moon className="h-3.5 w-3.5 text-[#ec4899]" />
                    <span className="hidden sm:inline">Sombre</span>
                  </>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#2c2c2c] bg-[#1e1e1e] px-3.5 py-2 text-xs font-semibold text-[#f5f5f5] transition-colors hover:border-[#ec4899] hover:text-white whitespace-nowrap shrink-0"
            >
              <X className="h-3.5 w-3.5" />
              <span>Fermer</span>
            </button>
          </div>
        </div>

        {/* 16 Theme Progress Bars */}
        <div
          className={`mt-6 flex w-full max-w-[740px] gap-1.5 transition-opacity ${
            explorerOpen ? 'pointer-events-none opacity-30' : ''
          }`}
          role="tablist"
          aria-label="Thèmes de l'Examen CIA"
        >
          {groups.map((grp, idx) => (
            <button
              key={grp.id}
              type="button"
              role="tab"
              aria-selected={idx === safeGroupIndex}
              aria-label={`${grp.code} — ${grp.shortTitle}`}
              onClick={() => goToGroupSlide(idx)}
              className={`h-1.5 flex-1 cursor-pointer rounded-sm transition-colors ${
                idx === safeGroupIndex ? 'bg-[#f5f5f5]' : 'bg-[#3a3a3a] hover:bg-[#525252]'
              }`}
            />
          ))}
        </div>

        <p
          className={`mt-3 text-xs font-medium text-[#a8a8a8] tabular-nums transition-opacity ${
            explorerOpen ? 'pointer-events-none opacity-30' : ''
          }`}
        >
          Thème {safeGroupIndex + 1} sur {totalGroups} · {activeGroup.code} ·{' '}
          {activeGroup.plageCodes}
        </p>

        {/* Main Sliding Carousel Stage */}
        <div
          className={`relative mt-4 flex w-full flex-1 min-h-0 flex-col ${
            isFullscreen ? 'max-w-none' : 'max-w-[1260px] justify-center'
          }`}
        >
          <button
            type="button"
            disabled={safeGroupIndex === 0}
            onClick={() => goToGroupSlide(safeGroupIndex - 1)}
            aria-label="Thème CIA précédent"
            className={`absolute top-1/2 z-10 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-[#2c2c2c] bg-[#1e1e1e] text-[#f5f5f5] shadow-lg transition-colors md:inline-flex ${
              isFullscreen ? 'left-3 md:left-4' : '-left-2 md:-left-5'
            } ${
              safeGroupIndex === 0
                ? 'cursor-not-allowed opacity-35'
                : 'hover:border-[#ec4899] hover:bg-[#ec4899] hover:text-white'
            } ${explorerOpen ? 'pointer-events-none opacity-30' : ''}`}
          >
            <ArrowLeft className="h-5 w-5" />
          </button>

          <div
            className={`flex flex-col overflow-hidden rounded-2xl border border-[#2c2c2c] bg-[#1e1e1e] ${
              isFullscreen ? 'flex-1 min-h-0' : ''
            }`}
            onTouchStart={(e) => {
              touchStartX.current = e.touches[0].clientX;
            }}
            onTouchEnd={(e) => {
              if (touchStartX.current === null) return;
              const diff = e.changedTouches[0].clientX - touchStartX.current;
              if (Math.abs(diff) > 50) {
                goToGroupSlide(safeGroupIndex + (diff < 0 ? 1 : -1));
              }
              touchStartX.current = null;
            }}
          >
            <div
              className={`flex transition-transform duration-500 ease-[cubic-bezier(0.4,0,0.2,1)] ${
                isFullscreen ? 'flex-1 min-h-0 items-stretch' : ''
              }`}
              style={{ transform: `translateX(-${safeGroupIndex * 100}%)` }}
            >
              {groups.map((grp, grpIdx) => {
                const examTipsCount = grp.entries.filter(
                  (e) =>
                    e.rubrique === "Astuces pour l'examen" ||
                    e.rubrique === 'erreur' ||
                    e.rubrique === 'norme'
                ).length;

                return (
                  <section
                    key={grp.id}
                    className={`grid w-full shrink-0 grid-cols-1 md:grid-cols-2 ${
                      isFullscreen
                        ? 'min-h-full md:min-h-[540px]'
                        : 'min-h-[520px] md:min-h-[580px]'
                    }`}
                  >
                    {/* Left Panel: Interactive Entry Preview List */}
                    <div className="flex flex-col justify-between border-b border-[#2c2c2c] bg-[#141414]/85 p-6 sm:p-8 md:border-r md:border-b-0">
                      <div className="flex min-h-0 flex-1 flex-col">
                        <div className="flex items-center justify-between gap-2 text-xs text-[#a8a8a8] tabular-nums">
                          <span className="font-mono font-bold tracking-wider text-[#ec4899] uppercase">
                            {grp.code} · {grp.plageCodes}
                          </span>
                          <span>
                            {grp.entries.length}{' '}
                            {grp.kind === 'qcm' ? 'questions' : 'fiches'}
                          </span>
                        </div>

                        <p className="mt-2 text-xs font-medium text-[#d4d4d4]">
                          {grp.kind === 'qcm'
                            ? 'Accès direct aux 25 QCM commentés :'
                            : 'Accès direct aux fiches de ce sous-thème :'}
                        </p>

                        <div
                          className={`mt-3 space-y-2 overflow-y-auto pr-1 ${
                            isFullscreen ? 'max-h-[52dvh]' : 'max-h-[390px]'
                          }`}
                        >
                          {grp.entries.map((entry) => {
                            const answeredKey = selectedAnswers[entry.id];
                            const isCorrect =
                              answeredKey && entry.correctKey && answeredKey === entry.correctKey;

                            return (
                              <button
                                key={entry.id}
                                type="button"
                                onClick={() => openExplorerAt(grpIdx, entry.id)}
                                className="group flex w-full items-center gap-3 rounded-xl border border-[#2c2c2c] bg-[#1e1e1e] px-3.5 py-2.5 text-left transition-colors hover:border-[#ec4899]"
                              >
                                <span className="inline-flex h-6 min-w-12 shrink-0 items-center justify-center rounded-md bg-[#2c2c2c] px-1.5 font-mono text-[11px] font-bold text-[#f5f5f5] tabular-nums group-hover:bg-[#ec4899] group-hover:text-white">
                                  {entry.code}
                                </span>
                                <span className="min-w-0 flex-1 truncate text-xs font-medium text-[#e5e5e5] group-hover:text-white">
                                  {entry.title}
                                </span>
                                {entry.kind === 'qcm' && answeredKey ? (
                                  <span
                                    className={`shrink-0 font-mono text-[10px] font-semibold ${
                                      isCorrect ? 'text-emerald-400' : 'text-rose-400'
                                    }`}
                                  >
                                    {isCorrect ? 'OK' : 'Rev.'}
                                  </span>
                                ) : (
                                  <span className="hidden shrink-0 font-mono text-[10px] font-semibold text-[#ec4899] sm:inline">
                                    {entry.kind === 'qcm'
                                      ? 'QCM'
                                      : getExamenCiaRubriqueLabel(entry.rubrique)}
                                  </span>
                                )}
                                <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#737373] transition-transform group-hover:translate-x-0.5 group-hover:text-[#ec4899]" />
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="mt-4 flex items-center justify-between rounded-xl border border-[#2c2c2c] bg-[#1e1e1e] px-4 py-2.5 text-xs tabular-nums">
                        <span className="text-[#a8a8a8]">
                          Plage couverte :{' '}
                          <strong className="text-[#f5f5f5]">{grp.plageCodes}</strong>
                        </span>
                        <span className="font-semibold text-[#ec4899]">
                          {grp.kind === 'qcm'
                            ? `${grp.entries.length} QCM corrigés`
                            : `${examTipsCount} normes & astuces`}
                        </span>
                      </div>
                    </div>

                    {/* Right Panel: Theme Presentation & Actions */}
                    <div className="flex flex-col justify-center gap-4 p-7 sm:p-10 lg:px-12">
                      <span className="text-xs font-bold tracking-wider text-[#ec4899] uppercase">
                        {grp.sectionLabel} · {grp.code}
                      </span>

                      <h2 className="text-balance text-2xl leading-tight font-bold text-[#f5f5f5] sm:text-[28px]">
                        {grp.title}
                      </h2>

                      <p className="text-sm leading-relaxed text-[#a8a8a8] sm:text-base">
                        {grp.kind === 'qcm'
                          ? 'Entraînement interactif sur le triangle de la fraude, l’erreur vs fraude, la collusion et le scepticisme professionnel.'
                          : `${EXAMEN_CIA_DATA.coursSectionTitle} (${EXAMEN_CIA_DATA.version}).`}
                      </p>

                      <ul className="space-y-2">
                        <li className="flex items-start gap-2.5 text-sm leading-snug text-[#e5e5e5]">
                          <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#ec4899]" />
                          <span>
                            {grp.kind === 'qcm'
                              ? `${grp.entries.length} QCM interactifs avec correction immédiate et commentaire détaillé`
                              : `${grp.entries.length} fiches exhaustives structurées par rubrique (${grp.plageCodes})`}
                          </span>
                        </li>
                        <li className="flex items-start gap-2.5 text-sm leading-snug text-[#e5e5e5]">
                          <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#ec4899]" />
                          <span>
                            {grp.kind === 'qcm'
                              ? 'Analyse détaillée des bonnes réponses et des distracteurs selon les Normes IIA'
                              : `${examTipsCount} repères Normes IIA 2025, erreurs à éviter et astuces d’examen`}
                          </span>
                        </li>
                        <li className="flex items-start gap-2.5 text-sm leading-snug text-[#e5e5e5]">
                          <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#ec4899]" />
                          <span>
                            Recherche instantanée et menu coulissant sur les {totalEntries} fiches &amp; QCM
                          </span>
                        </li>
                      </ul>

                      <div className="inline-flex items-baseline gap-2.5 self-start rounded-xl border border-[#2c2c2c] bg-[#141414]/60 px-3.5 py-2 text-xs text-[#a8a8a8]">
                        <strong className="text-xl font-bold text-[#f5f5f5] tabular-nums">
                          {grp.entries.length}
                        </strong>
                        <span>
                          {grp.kind === 'qcm'
                            ? 'questions d’entraînement dans cette section'
                            : 'fiches dans ce thème'}
                        </span>
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => openExplorerAt(grpIdx)}
                          className="inline-flex items-center gap-2 rounded-lg bg-[#ec4899] px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#db2777] whitespace-nowrap shrink-0"
                        >
                          <span>
                            {grp.kind === 'qcm' ? 'Lancer les QCM' : 'Consulter ce thème'}
                          </span>
                          <ArrowRight className="h-4 w-4" />
                        </button>

                        <button
                          type="button"
                          onClick={() => openExplorerAt(grpIdx, undefined, true)}
                          className="inline-flex items-center gap-2 rounded-lg border border-[#ec4899] px-4 py-2.5 text-xs font-bold text-[#f5f5f5] transition-colors hover:bg-[#ec4899] hover:text-white whitespace-nowrap shrink-0"
                        >
                          <Search className="h-3.5 w-3.5" />
                          <span>Rechercher (Cours &amp; QCM)</span>
                        </button>
                      </div>
                    </div>
                  </section>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            disabled={safeGroupIndex === totalGroups - 1}
            onClick={() => goToGroupSlide(safeGroupIndex + 1)}
            aria-label="Thème CIA suivant"
            className={`absolute top-1/2 z-10 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-[#2c2c2c] bg-[#1e1e1e] text-[#f5f5f5] shadow-lg transition-colors md:inline-flex ${
              isFullscreen ? 'right-3 md:right-4' : '-right-2 md:-right-5'
            } ${
              safeGroupIndex === totalGroups - 1
                ? 'cursor-not-allowed opacity-35'
                : 'hover:border-[#ec4899] hover:bg-[#ec4899] hover:text-white'
            } ${explorerOpen ? 'pointer-events-none opacity-30' : ''}`}
          >
            <ArrowRight className="h-5 w-5" />
          </button>

          {/* Full-Screen CIA Explorer with Collapsible Menu */}
          {explorerOpen && (
            <div
              className={`fixed z-50 mx-auto flex flex-col overflow-hidden bg-[#1e1e1e] ${
                isFullscreen
                  ? 'inset-0 max-w-none rounded-none border-0'
                  : 'inset-1.5 max-w-[1520px] rounded-2xl border border-[#2c2c2c] shadow-[0_0_0_100vmax_rgba(0,0,0,0.78)] sm:inset-3'
              }`}
              role="dialog"
              aria-modal="true"
              aria-label="Explorateur complet Examen CIA cours intégral"
            >
              {/* Explorer Header */}
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[#2c2c2c] px-5 py-3.5 sm:px-6">
                <div className="min-w-0">
                  <span className="block text-xs font-bold tracking-wider text-[#ec4899] uppercase tabular-nums">
                    {currentEntry
                      ? `${currentEntry.group.sectionLabel} · ${currentEntry.group.code} (${currentEntry.group.plageCodes})`
                      : `E-CIA EXAM · ${modeLabel} · ${totalEntries} éléments`}
                  </span>
                  <h3 className="truncate text-base font-bold text-[#f5f5f5] sm:text-lg">
                    {currentEntry ? currentEntry.group.title : EXAMEN_CIA_DATA.titre}
                  </h3>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {qcmGroupIndex >= 0 && currentEntry?.group.kind !== 'qcm' && (
                    <button
                      type="button"
                      onClick={handleJumpToQcm}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#2c2c2c] bg-[#141414] px-3.5 py-2 text-xs font-semibold text-[#f5f5f5] transition-colors hover:border-[#ec4899] whitespace-nowrap shrink-0"
                    >
                      <ClipboardCheck className="h-3.5 w-3.5 text-[#ec4899]" />
                      <span>QCM Section D ({totalQcm})</span>
                    </button>
                  )}

                  {switchSettings.fullscreenManual.visible && (
                    <button
                      type="button"
                      role="switch"
                      aria-checked={isFullscreen}
                      onClick={handleToggleFullscreen}
                      title={
                        isFullscreen
                          ? 'Désactiver le plein écran (mode normal)'
                          : 'Activer le mode plein écran'
                      }
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        isFullscreen
                          ? 'border-[#ec4899] bg-[#ec4899]/15 text-[#f5f5f5]'
                          : 'border-[#2c2c2c] bg-[#141414] text-[#f5f5f5] hover:border-[#ec4899]'
                      }`}
                    >
                      {isFullscreen ? (
                        <Minimize2 className="h-3.5 w-3.5 text-[#ec4899]" />
                      ) : (
                        <Maximize2 className="h-3.5 w-3.5 text-[#ec4899]" />
                      )}
                      <span>{isFullscreen ? 'Mode normal' : 'Plein écran'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setExplorerOpen(false)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#2c2c2c] px-3.5 py-2 text-xs font-semibold text-[#f5f5f5] transition-colors hover:border-[#ec4899] whitespace-nowrap shrink-0"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Thèmes</span>
                  </button>

                  <button
                    type="button"
                    onClick={onClose}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#ec4899] px-3.5 py-2 text-xs font-bold text-white transition-colors hover:bg-[#db2777] whitespace-nowrap shrink-0"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>Fermer</span>
                  </button>
                </div>
              </div>

              {/* Explorer Body: Search + Collapsible Sliding Sidebar + Detail View */}
              <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[auto_minmax(0,1fr)] overflow-hidden md:grid-cols-[310px_minmax(0,1fr)] md:grid-rows-[minmax(0,1fr)]">
                {/* Left Sliding Collapsible Menu */}
                <aside className="flex min-h-0 max-h-52 flex-col overflow-hidden border-b border-[#2c2c2c] bg-[#141414]/60 md:h-full md:max-h-none md:border-r md:border-b-0">
                  <div className="shrink-0 space-y-2 border-b border-[#2c2c2c] p-3">
                    <div className="relative">
                      <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#a8a8a8]" />
                      <input
                        ref={searchInputRef}
                        type="search"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Rechercher (Norme 7.1, fraude, A1.1...)"
                        aria-label="Rechercher dans Examen CIA cours intégral"
                        className="h-9 w-full rounded-lg border border-[#2c2c2c] bg-[#1e1e1e] pr-8 pl-8 text-xs text-[#f5f5f5] placeholder:text-[#737373] focus:border-[#ec4899] focus:outline-none"
                      />
                      {searchQuery && (
                        <button
                          type="button"
                          onClick={() => setSearchQuery('')}
                          aria-label="Effacer la recherche"
                          className="absolute top-1/2 right-2 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-[#a8a8a8] hover:text-white"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-1.5 text-[11px]">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            setKindFilter((prev) => (prev === 'cours' ? 'all' : 'cours'))
                          }
                          className={`rounded-md border px-2 py-1 font-medium transition-colors whitespace-nowrap shrink-0 ${
                            kindFilter === 'cours'
                              ? 'border-[#ec4899] bg-[#ec4899]/15 text-[#ec4899]'
                              : 'border-[#2c2c2c] bg-[#1e1e1e] text-[#a8a8a8] hover:text-white'
                          }`}
                        >
                          Cours
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setKindFilter((prev) => (prev === 'qcm' ? 'all' : 'qcm'))
                          }
                          className={`rounded-md border px-2 py-1 font-medium transition-colors whitespace-nowrap shrink-0 ${
                            kindFilter === 'qcm'
                              ? 'border-[#ec4899] bg-[#ec4899]/15 text-[#ec4899]'
                              : 'border-[#2c2c2c] bg-[#1e1e1e] text-[#a8a8a8] hover:text-white'
                          }`}
                        >
                          QCM
                        </button>
                      </div>
                      <span className="font-mono text-[#a8a8a8] tabular-nums">
                        {flatFilteredItems.length} / {totalEntries}
                      </span>
                    </div>
                  </div>

                  <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
                    {filteredGroups.length === 0 ? (
                      <div className="rounded-lg border border-[#2c2c2c] bg-[#1e1e1e] p-4 text-center text-xs text-[#a8a8a8]">
                        <p>Aucun résultat trouvé.</p>
                        <button
                          type="button"
                          onClick={() => {
                            setSearchQuery('');
                            setKindFilter('all');
                          }}
                          className="mt-2 font-semibold text-[#ec4899] hover:underline"
                        >
                          Réinitialiser
                        </button>
                      </div>
                    ) : (
                      filteredGroups.map((grp) => {
                        const isFiltering = Boolean(normalizedQuery || kindFilter !== 'all');
                        const isExpanded = isFiltering || expandedGroupId === grp.id;
                        const isCurrentGrp = currentEntry?.group.id === grp.id;

                        return (
                          <div key={grp.id} className="mb-2 last:mb-0">
                            <button
                              type="button"
                              onClick={() => {
                                if (isFiltering) {
                                  if (grp.entries[0]) {
                                    setActiveEntryId(grp.entries[0].id);
                                  }
                                  return;
                                }
                                setExpandedGroupId((prev) => (prev === grp.id ? null : grp.id));
                              }}
                              aria-expanded={isExpanded}
                              className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold transition-colors ${
                                isCurrentGrp
                                  ? 'bg-[#262626] text-white'
                                  : 'text-[#d4d4d4] hover:bg-[#242424] hover:text-white'
                              }`}
                            >
                              <span className="truncate">
                                <span className="mr-1.5 font-mono text-[11px] text-[#ec4899] tabular-nums">
                                  {grp.code}
                                </span>
                                <span>{grp.shortTitle}</span>
                              </span>
                              <span className="flex shrink-0 items-center gap-1.5">
                                <span className="font-mono text-[10px] text-[#a8a8a8] tabular-nums">
                                  {grp.entries.length}
                                </span>
                                {isExpanded ? (
                                  <ChevronDown className="h-3.5 w-3.5 text-[#a8a8a8]" />
                                ) : (
                                  <ChevronRight className="h-3.5 w-3.5 text-[#a8a8a8]" />
                                )}
                              </span>
                            </button>

                            {isExpanded && (
                              <div className="mt-1 ml-2 space-y-1 border-l border-[#2c2c2c] pl-2">
                                {grp.entries.map((entry) => {
                                  const isSelectedEntry = currentEntry?.entry.id === entry.id;
                                  return (
                                    <button
                                      key={entry.id}
                                      type="button"
                                      onClick={() => {
                                        setActiveEntryId(entry.id);
                                        const foundIdx = groups.findIndex((g) => g.id === grp.id);
                                        if (foundIdx >= 0) {
                                          setGroupIndex(foundIdx);
                                          onSelectGroupId(grp.id);
                                        }
                                      }}
                                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                                        isSelectedEntry
                                          ? 'bg-[#ec4899] font-bold text-white'
                                          : 'text-[#d4d4d4] hover:bg-[#2c2c2c]'
                                      }`}
                                    >
                                      <span className="truncate">
                                        <span className="mr-1 font-mono text-[10px] opacity-85 tabular-nums">
                                          {entry.code}
                                        </span>
                                        <span>{entry.title}</span>
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </aside>

                {/* Right Detail Panel */}
                <div className="flex min-h-0 h-full flex-col overflow-hidden">
                  {currentEntry ? (
                    <>
                      <div
                        ref={detailScrollRef}
                        className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5 pb-8 sm:p-8 sm:pb-10"
                      >
                        <div className="space-y-5">
                          <div>
                            <div className="flex flex-wrap items-center gap-2 text-xs text-[#a8a8a8]">
                          <span className="font-mono font-bold text-[#ec4899] tabular-nums">
                            {currentEntry.entry.code}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {currentEntry.group.code} — {currentEntry.group.shortTitle}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-[#ec4899]">
                            {getExamenCiaRubriqueLabel(currentEntry.entry.rubrique)}
                          </span>
                        </div>

                        <h4 className="mt-2 text-lg leading-snug font-bold text-[#f5f5f5] sm:text-xl">
                          {currentEntry.entry.title}
                        </h4>
                      </div>

                      {currentEntry.entry.kind === 'cours' ? (
                        <div className="rounded-xl border border-[#2c2c2c] bg-[#141414] px-5 py-4 text-sm leading-relaxed text-[#e5e5e5] sm:text-[15px]">
                          <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-[#ec4899]">
                            <BookOpen className="h-3.5 w-3.5" />
                            <span>
                              Rubrique : {getExamenCiaRubriqueLabel(currentEntry.entry.rubrique)}
                            </span>
                          </div>
                          <p className="whitespace-pre-line">{currentEntry.entry.content}</p>
                        </div>
                      ) : (
                        (() => {
                          const entry = currentEntry.entry;
                          const chosen = selectedAnswers[entry.id];
                          const isRevealed = Boolean(chosen || revealedComments[entry.id]);

                          return (
                            <div className="space-y-4">
                              <div className="space-y-2">
                                {CHOICE_KEYS.map((key) => {
                                  const optionText = entry.choices?.[key];
                                  if (!optionText) return null;
                                  const isChosen = chosen === key;
                                  const isCorrectChoice = entry.correctKey === key;

                                  let cardClass =
                                    'border-[#2c2c2c] bg-[#141414] text-[#e5e5e5] hover:border-[#ec4899]';
                                  if (isRevealed) {
                                    if (isCorrectChoice) {
                                      cardClass =
                                        'border-emerald-500/70 bg-emerald-950/60 text-emerald-100';
                                    } else if (isChosen && !isCorrectChoice) {
                                      cardClass =
                                        'border-rose-500/70 bg-rose-950/60 text-rose-100';
                                    } else {
                                      cardClass =
                                        'border-[#2c2c2c] bg-[#141414]/60 text-[#a8a8a8]';
                                    }
                                  }

                                  return (
                                    <button
                                      key={key}
                                      type="button"
                                      onClick={() =>
                                        setSelectedAnswers((prev) => ({
                                          ...prev,
                                          [entry.id]: key,
                                        }))
                                      }
                                      className={`flex w-full items-start gap-3 rounded-xl border px-4 py-3 text-left text-sm transition-colors ${cardClass}`}
                                    >
                                      <span className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-current/25 font-mono text-xs font-bold">
                                        {key}
                                      </span>
                                      <span className="flex-1 leading-snug">{optionText}</span>
                                      {isRevealed && isCorrectChoice && (
                                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                                      )}
                                      {isRevealed && isChosen && !isCorrectChoice && (
                                        <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                                      )}
                                    </button>
                                  );
                                })}
                              </div>

                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setRevealedComments((prev) => ({
                                      ...prev,
                                      [entry.id]: !prev[entry.id],
                                    }))
                                  }
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#2c2c2c] bg-[#141414] px-3 py-1.5 text-xs font-semibold text-[#f5f5f5] transition-colors hover:border-[#ec4899]"
                                >
                                  {isRevealed ? (
                                    <>
                                      <EyeOff className="h-3.5 w-3.5 text-[#ec4899]" />
                                      <span>Masquer le corrigé</span>
                                    </>
                                  ) : (
                                    <>
                                      <Eye className="h-3.5 w-3.5 text-[#ec4899]" />
                                      <span>Afficher le corrigé</span>
                                    </>
                                  )}
                                </button>

                                {chosen && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedAnswers((prev) => {
                                        const next = { ...prev };
                                        delete next[entry.id];
                                        return next;
                                      });
                                      setRevealedComments((prev) => {
                                        const next = { ...prev };
                                        delete next[entry.id];
                                        return next;
                                      });
                                    }}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#2c2c2c] bg-[#141414] px-3 py-1.5 text-xs font-medium text-[#a8a8a8] transition-colors hover:border-[#ec4899] hover:text-white"
                                  >
                                    <RotateCcw className="h-3.5 w-3.5" />
                                    <span>Rejouer</span>
                                  </button>
                                )}
                              </div>

                              {isRevealed && (
                                <div className="rounded-xl border border-emerald-500/70 bg-emerald-950/60 p-4 text-emerald-100">
                                  <p className="text-xs font-bold text-emerald-400">
                                    Bonne réponse ({entry.correctKey}) : {entry.correctAnswerText}
                                  </p>
                                  <p className="mt-2 text-sm leading-relaxed whitespace-pre-line">
                                    {entry.content}
                                  </p>
                                </div>
                              )}
                            </div>
                          );
                        })()
                      )}

                        </div>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-[#2c2c2c] bg-[#1e1e1e] px-5 py-3.5 sm:px-8">
                        <button
                          type="button"
                          disabled={safeActiveItemIndex === 0}
                          onClick={() => {
                            const prev = flatFilteredItems[safeActiveItemIndex - 1];
                            if (prev) {
                              setActiveEntryId(prev.entry.id);
                              setExpandedGroupId(prev.group.id);
                              const gIdx = groups.findIndex((g) => g.id === prev.group.id);
                              if (gIdx >= 0) setGroupIndex(gIdx);
                            }
                          }}
                          className={`inline-flex items-center gap-1.5 rounded-lg border border-[#2c2c2c] px-3.5 py-2 text-xs font-medium text-[#f5f5f5] transition-colors whitespace-nowrap shrink-0 ${
                            safeActiveItemIndex === 0
                              ? 'cursor-not-allowed opacity-35'
                              : 'hover:border-[#ec4899]'
                          }`}
                        >
                          <ArrowLeft className="h-3.5 w-3.5" />
                          <span>Fiche précédente</span>
                        </button>

                        <span className="font-mono text-xs text-[#a8a8a8] tabular-nums">
                          {safeActiveItemIndex + 1} / {flatFilteredItems.length}
                        </span>

                        <button
                          type="button"
                          disabled={safeActiveItemIndex >= flatFilteredItems.length - 1}
                          onClick={() => {
                            const next = flatFilteredItems[safeActiveItemIndex + 1];
                            if (next) {
                              setActiveEntryId(next.entry.id);
                              setExpandedGroupId(next.group.id);
                              const gIdx = groups.findIndex((g) => g.id === next.group.id);
                              if (gIdx >= 0) setGroupIndex(gIdx);
                            }
                          }}
                          className={`inline-flex items-center gap-1.5 rounded-lg border border-[#2c2c2c] px-3.5 py-2 text-xs font-medium text-[#f5f5f5] transition-colors whitespace-nowrap shrink-0 ${
                            safeActiveItemIndex >= flatFilteredItems.length - 1
                              ? 'cursor-not-allowed opacity-35'
                              : 'hover:border-[#ec4899]'
                          }`}
                        >
                          <span>Fiche suivante</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="my-auto p-6 text-center text-sm text-[#a8a8a8]">
                      Sélectionnez une fiche ou un QCM dans le menu coulissant à gauche ou ajustez
                      votre recherche.
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Bottom Footer Controls */}
        <div
          className={`mt-4 flex w-full flex-wrap items-center justify-between gap-3 transition-opacity ${
            isFullscreen ? 'max-w-none' : 'max-w-[1260px]'
          } ${explorerOpen ? 'pointer-events-none opacity-30' : ''}`}
        >
          <button
            type="button"
            disabled={safeGroupIndex === 0}
            onClick={() => goToGroupSlide(safeGroupIndex - 1)}
            className={`rounded-lg border border-[#2c2c2c] px-5 py-2.5 text-sm font-medium text-[#f5f5f5] transition-colors whitespace-nowrap shrink-0 ${
              safeGroupIndex === 0 ? 'cursor-not-allowed opacity-35' : 'hover:border-[#ec4899]'
            }`}
          >
            Retour
          </button>

          <div className="flex flex-wrap items-center gap-2.5">
            {switchSettings.fullscreenAuto.visible && (
              <label
                className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[#2c2c2c] bg-[#1e1e1e] px-3.5 py-2.5 text-xs font-semibold text-[#f5f5f5] transition-colors hover:border-[#ec4899] whitespace-nowrap shrink-0"
                title="Activer ou désactiver le passage automatique en plein écran"
              >
                <input
                  type="checkbox"
                  checked={fullscreenAuto}
                  onChange={toggleFullscreenAuto}
                  className="sr-only"
                />
                <span
                  className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                    fullscreenAuto ? 'bg-[#ec4899]' : 'bg-[#3a3a3a]'
                  }`}
                >
                  <span
                    className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
                      fullscreenAuto ? 'translate-x-3.5' : 'translate-x-0.5'
                    }`}
                  />
                </span>
                <span>Plein écran auto</span>
              </label>
            )}

            {switchSettings.fullscreenManual.visible && (
              <button
                type="button"
                role="switch"
                aria-checked={isFullscreen}
                onClick={handleToggleFullscreen}
                title={
                  isFullscreen
                    ? 'Désactiver le plein écran (mode normal)'
                    : 'Activer le mode plein écran'
                }
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  isFullscreen
                    ? 'border-[#ec4899] bg-[#ec4899]/15 text-[#f5f5f5]'
                    : 'border-[#2c2c2c] bg-[#1e1e1e] text-[#f5f5f5] hover:border-[#ec4899]'
                }`}
              >
                {isFullscreen ? (
                  <Minimize2 className="h-3.5 w-3.5 text-[#ec4899]" />
                ) : (
                  <Maximize2 className="h-3.5 w-3.5 text-[#ec4899]" />
                )}
                <span>{isFullscreen ? 'Mode normal' : 'Plein écran'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#2c2c2c] px-4 py-2.5 text-sm font-medium text-[#d4d4d4] transition-colors hover:border-[#f5f5f5] hover:text-white whitespace-nowrap shrink-0"
            >
              Vue liste CIA
            </button>

            <button
              type="button"
              onClick={() => {
                if (safeGroupIndex === totalGroups - 1) {
                  onClose();
                } else {
                  goToGroupSlide(safeGroupIndex + 1);
                }
              }}
              className="rounded-lg bg-[#ec4899] px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#db2777] whitespace-nowrap shrink-0"
            >
              {safeGroupIndex === totalGroups - 1 ? 'Terminer' : 'Suivant'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
