import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Eye,
  Maximize2,
  Minimize2,
  Moon,
  RotateCcw,
  Sun,
  X,
  XCircle,
} from 'lucide-react';
import { useScreenRecorder } from '../contexts/ScreenRecorderContext';
import { QCM_MODULES, QcmModule, TOTAL_QCM_QUESTIONS } from '../data/qcmData';

export type QcmTab = 'questionnaire' | 'corrige';

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

interface QcmHeroOverlayProps {
  isOpen: boolean;
  activeModuleIndex: number;
  activeTab: QcmTab;
  selectedAnswers: Record<string, number>;
  correctedQuestions: Record<string, boolean>;
  onChangeModule: (index: number) => void;
  onChangeTab: (tab: QcmTab) => void;
  onSelectOption: (questionId: string, optionIndex: number) => void;
  onCorrectQuestion: (questionId: string) => void;
  onCorrectModule: (mod: QcmModule) => void;
  onResetModule: (mod: QcmModule) => void;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
  onClose: () => void;
}

export function QcmHeroOverlay({
  isOpen,
  activeModuleIndex,
  activeTab,
  selectedAnswers,
  correctedQuestions,
  onChangeModule,
  onChangeTab,
  onSelectOption,
  onCorrectQuestion,
  onCorrectModule,
  onResetModule,
  theme = 'dark',
  onToggleTheme,
  onClose,
}: QcmHeroOverlayProps) {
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
  const [runnerOpen, setRunnerOpen] = useState(false);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [expandedSidebarModuleId, setExpandedSidebarModuleId] = useState<string>(
    QCM_MODULES[activeModuleIndex]?.id ?? QCM_MODULES[0].id
  );
  const touchStartX = useRef<number | null>(null);
  const questionScrollRef = useRef<HTMLDivElement | null>(null);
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

  const totalModules = QCM_MODULES.length;
  const safeModIndex = Math.max(0, Math.min(totalModules - 1, activeModuleIndex));
  const activeModule = QCM_MODULES[safeModIndex] ?? QCM_MODULES[0];
  const safeQuestionIndex = Math.max(
    0,
    Math.min(activeModule.questions.length - 1, questionIndex)
  );
  const activeQuestion = activeModule.questions[safeQuestionIndex];

  useEffect(() => {
    if (!isOpen) return;
    if (runnerOpen && activeQuestion) {
      updateRecordingContext(
        'QCM & Évaluation · Questionnaire',
        `Q${activeModule.numero}.${activeQuestion.numero} — ${activeModule.shortTitle}`
      );
    } else if (activeModule) {
      updateRecordingContext(
        'QCM & Évaluation',
        `Module ${activeModule.numero} — ${activeModule.shortTitle}`
      );
    }
  }, [isOpen, runnerOpen, activeModule, activeQuestion, updateRecordingContext]);

  const getModuleStats = (mod: QcmModule) => {
    const answered = mod.questions.filter((q) => selectedAnswers[q.id] !== undefined).length;
    const corrected = mod.questions.filter(
      (q) => activeTab === 'corrige' || Boolean(correctedQuestions[q.id])
    ).length;
    const score = mod.questions.filter(
      (q) =>
        (activeTab === 'corrige' || Boolean(correctedQuestions[q.id])) &&
        selectedAnswers[q.id] === q.correctIndex
    ).length;
    return { answered, corrected, score, total: mod.questions.length };
  };

  const globalAnswered = QCM_MODULES.reduce(
    (acc, mod) =>
      acc + mod.questions.filter((q) => selectedAnswers[q.id] !== undefined).length,
    0
  );

  const goToModuleSlide = (target: number) => {
    const clamped = Math.max(0, Math.min(totalModules - 1, target));
    onChangeModule(clamped);
    setQuestionIndex(0);
    setExpandedSidebarModuleId(QCM_MODULES[clamped].id);
  };

  const openModuleRunner = (modIdx: number, qIdx = 0, targetTab?: QcmTab) => {
    onChangeModule(modIdx);
    setQuestionIndex(qIdx);
    setExpandedSidebarModuleId(QCM_MODULES[modIdx].id);
    if (targetTab) {
      onChangeTab(targetTab);
    }
    setRunnerOpen(true);
  };

  useEffect(() => {
    if (questionScrollRef.current) {
      questionScrollRef.current.scrollTop = 0;
    }
  }, [runnerOpen, safeModIndex, safeQuestionIndex]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (runnerOpen) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setRunnerOpen(false);
        } else if (
          e.key === 'ArrowRight' &&
          safeQuestionIndex < activeModule.questions.length - 1
        ) {
          e.preventDefault();
          setQuestionIndex((prev) => prev + 1);
        } else if (e.key === 'ArrowLeft' && safeQuestionIndex > 0) {
          e.preventDefault();
          setQuestionIndex((prev) => prev - 1);
        }
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        onChangeModule(Math.min(totalModules - 1, safeModIndex + 1));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        onChangeModule(Math.max(0, safeModIndex - 1));
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isOpen,
    runnerOpen,
    safeQuestionIndex,
    activeModule.questions.length,
    safeModIndex,
    totalModules,
    onChangeModule,
    onClose,
  ]);

  if (!isOpen) return null;

  const activeModStats = getModuleStats(activeModule);
  const chosenOption = activeQuestion ? selectedAnswers[activeQuestion.id] : undefined;
  const hasAnswered = chosenOption !== undefined;
  const isRevealed = activeQuestion
    ? activeTab === 'corrige' || Boolean(correctedQuestions[activeQuestion.id])
    : false;
  const isCorrect = activeQuestion ? chosenOption === activeQuestion.correctIndex : false;

  return (
    <div
      ref={overlayRef}
      className={`fixed inset-0 z-50 bg-[#141414] text-[#f5f5f5] ${
        runnerOpen ? 'overflow-hidden' : 'overflow-y-auto'
      } ${theme === 'light' ? 'theme-light-overlay' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label="QCM & Évaluation — Mode plein écran"
    >
      <div
        className={`mx-auto flex flex-col items-center transition-all ${
          isFullscreen
            ? 'min-h-dvh w-full max-w-none justify-between px-3 pt-3 pb-4 sm:px-6 sm:pt-4 sm:pb-5'
            : 'min-h-screen max-w-[1320px] px-4 pt-6 pb-10 sm:px-8 sm:pt-7'
        }`}
      >
        {/* Top Row: Brand + Global Counter + Fullscreen + Theme Switch + Close */}
        <div className="flex w-full items-center justify-between gap-4">
          <div className="hidden items-center gap-2 text-xs text-[#a8a8a8] tabular-nums sm:flex sm:w-64">
            <ClipboardCheck className="h-4 w-4 text-[#ec4899]" />
            <span>
              {globalAnswered} / {TOTAL_QCM_QUESTIONS} répondues
            </span>
          </div>

          <div className="flex items-center gap-2.5 text-xl font-bold tracking-tight text-[#f5f5f5]">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-[#8B0000] to-[#ec4899] text-base font-bold text-white">
              Q
            </span>
            <span className="whitespace-nowrap">QCM &amp; Évaluation</span>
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

        {/* 5 Module Progress Bars */}
        <div
          className={`mt-6 flex w-full max-w-[520px] gap-2 transition-opacity ${
            runnerOpen ? 'pointer-events-none opacity-30' : ''
          }`}
          role="tablist"
          aria-label="Modules QCM"
        >
          {QCM_MODULES.map((mod, idx) => (
            <button
              key={mod.id}
              type="button"
              role="tab"
              aria-selected={idx === safeModIndex}
              aria-label={`QCM ${mod.numero} — ${mod.shortTitle}`}
              onClick={() => goToModuleSlide(idx)}
              className={`h-1.5 flex-1 cursor-pointer rounded-sm transition-colors ${
                idx === safeModIndex ? 'bg-[#f5f5f5]' : 'bg-[#3a3a3a] hover:bg-[#525252]'
              }`}
            />
          ))}
        </div>

        <p
          className={`mt-3 text-xs font-medium text-[#a8a8a8] tabular-nums transition-opacity ${
            runnerOpen ? 'pointer-events-none opacity-30' : ''
          }`}
        >
          Module {safeModIndex + 1} sur {totalModules}
        </p>

        {/* Main Sliding Carousel Stage */}
        <div
          className={`relative mt-4 flex w-full flex-1 min-h-0 flex-col ${
            isFullscreen ? 'max-w-none' : 'max-w-[1160px] justify-center'
          }`}
        >
          <button
            type="button"
            disabled={safeModIndex === 0}
            onClick={() => goToModuleSlide(safeModIndex - 1)}
            aria-label="Module QCM précédent"
            className={`absolute top-1/2 z-10 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-[#2c2c2c] bg-[#1e1e1e] text-[#f5f5f5] shadow-lg transition-colors md:inline-flex ${
              isFullscreen ? 'left-3 md:left-4' : '-left-2 md:-left-5'
            } ${
              safeModIndex === 0
                ? 'cursor-not-allowed opacity-35'
                : 'hover:border-[#ec4899] hover:bg-[#ec4899] hover:text-white'
            } ${runnerOpen ? 'pointer-events-none opacity-30' : ''}`}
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
                goToModuleSlide(safeModIndex + (diff < 0 ? 1 : -1));
              }
              touchStartX.current = null;
            }}
          >
            <div
              className={`flex transition-transform duration-500 ease-[cubic-bezier(0.4,0,0.2,1)] ${
                isFullscreen ? 'flex-1 min-h-0 items-stretch' : ''
              }`}
              style={{ transform: `translateX(-${safeModIndex * 100}%)` }}
            >
              {QCM_MODULES.map((mod, modIdx) => {
                const stats = getModuleStats(mod);
                const modPercent = Math.round((stats.answered / stats.total) * 100);

                return (
                  <section
                    key={mod.id}
                    className={`grid w-full shrink-0 grid-cols-1 md:grid-cols-2 ${
                      isFullscreen
                        ? 'min-h-full md:min-h-[540px]'
                        : 'min-h-[480px] md:min-h-[520px]'
                    }`}
                  >
                    {/* Left Panel: Interactive Question Overview Menu */}
                    <div className="flex flex-col justify-between border-b border-[#2c2c2c] bg-[#141414]/85 p-6 sm:p-8 md:border-r md:border-b-0">
                      <div>
                        <div className="flex items-center justify-between gap-2 text-xs text-[#a8a8a8] tabular-nums">
                          <span className="font-mono font-bold tracking-wider text-[#ec4899] uppercase">
                            Module {mod.numero}
                          </span>
                          <span>{mod.questions.length} questions</span>
                        </div>

                        <p className="mt-2 text-xs font-medium text-[#d4d4d4]">
                          Accès direct aux questions du module :
                        </p>

                        <div className="mt-3 space-y-2">
                          {mod.questions.map((q, qIdx) => {
                            const qChosen = selectedAnswers[q.id];
                            const qRevealed =
                              activeTab === 'corrige' || Boolean(correctedQuestions[q.id]);
                            const qIsCorrect = qChosen === q.correctIndex;

                            return (
                              <button
                                key={q.id}
                                type="button"
                                onClick={() => openModuleRunner(modIdx, qIdx)}
                                className="group flex w-full items-center gap-3 rounded-xl border border-[#2c2c2c] bg-[#1e1e1e] px-3.5 py-2.5 text-left transition-colors hover:border-[#ec4899]"
                              >
                                <span
                                  className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md font-mono text-[11px] font-bold tabular-nums ${
                                    qRevealed && qChosen !== undefined
                                      ? qIsCorrect
                                        ? 'bg-emerald-950 text-emerald-400'
                                        : 'bg-rose-950 text-rose-400'
                                      : qChosen !== undefined
                                      ? 'bg-[#ec4899] text-white'
                                      : 'bg-[#2c2c2c] text-[#d4d4d4]'
                                  }`}
                                >
                                  {mod.numero}.{q.numero}
                                </span>
                                <span className="min-w-0 flex-1 truncate text-xs font-medium text-[#e5e5e5] group-hover:text-white">
                                  {q.question}
                                </span>
                                <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#737373] transition-transform group-hover:translate-x-0.5 group-hover:text-[#ec4899]" />
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="mt-5 rounded-xl border border-[#2c2c2c] bg-[#1e1e1e] px-4 py-3">
                        <div className="flex items-center justify-between text-xs tabular-nums">
                          <span className="text-[#a8a8a8]">
                            Avancement :{' '}
                            <strong className="text-[#f5f5f5]">
                              {stats.answered} / {stats.total}
                            </strong>
                          </span>
                          {stats.corrected > 0 ? (
                            <span className="font-semibold text-[#ec4899]">
                              Score : {stats.score} / {stats.total}
                            </span>
                          ) : (
                            <span className="text-[#a8a8a8]">Corrigé masqué</span>
                          )}
                        </div>
                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#2c2c2c]">
                          <div
                            className="h-full rounded-full bg-[#ec4899] transition-all duration-300"
                            style={{ width: `${modPercent}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    {/* Right Panel: Module Presentation & Actions */}
                    <div className="flex flex-col justify-center gap-4 p-7 sm:p-10 lg:px-12">
                      <span className="text-xs font-bold tracking-wider text-[#ec4899] uppercase">
                        QCM {mod.numero} · {mod.shortTitle}
                      </span>

                      <h2 className="text-balance text-2xl leading-tight font-bold text-[#f5f5f5] sm:text-[28px]">
                        {mod.title}
                      </h2>

                      <p className="text-sm leading-relaxed text-[#a8a8a8] sm:text-base">
                        {mod.subtitle}
                      </p>

                      <ul className="space-y-2">
                        <li className="flex items-start gap-2.5 text-sm leading-snug text-[#e5e5e5]">
                          <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#ec4899]" />
                          <span>Références couvertes : {mod.targetChapters}</span>
                        </li>
                        <li className="flex items-start gap-2.5 text-sm leading-snug text-[#e5e5e5]">
                          <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#ec4899]" />
                          <span>
                            Réponses masquées jusqu’au clic sur « Corriger » ou « Corrigé »
                          </span>
                        </li>
                        <li className="flex items-start gap-2.5 text-sm leading-snug text-[#e5e5e5]">
                          <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#ec4899]" />
                          <span>Explication détaillée avec référence exacte du manuel</span>
                        </li>
                      </ul>

                      <div className="inline-flex items-baseline gap-2.5 self-start rounded-xl border border-[#2c2c2c] bg-[#141414]/60 px-3.5 py-2 text-xs text-[#a8a8a8]">
                        <strong className="text-xl font-bold text-[#f5f5f5] tabular-nums">
                          {stats.answered} / {stats.total}
                        </strong>
                        <span>questions répondues dans ce module</span>
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => openModuleRunner(modIdx, 0, 'questionnaire')}
                          className="inline-flex items-center gap-2 rounded-lg bg-[#ec4899] px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#db2777] whitespace-nowrap shrink-0"
                        >
                          <span>
                            {stats.answered > 0 ? 'Continuer ce QCM' : 'Démarrer ce QCM'}
                          </span>
                          <ArrowRight className="h-4 w-4" />
                        </button>

                        <button
                          type="button"
                          onClick={() => openModuleRunner(modIdx, 0, 'corrige')}
                          className="inline-flex items-center gap-2 rounded-lg border border-[#ec4899] px-4 py-2.5 text-xs font-bold text-[#f5f5f5] transition-colors hover:bg-[#ec4899] hover:text-white whitespace-nowrap shrink-0"
                        >
                          <ClipboardCheck className="h-3.5 w-3.5" />
                          <span>Ouvrir le corrigé</span>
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
            disabled={safeModIndex === totalModules - 1}
            onClick={() => goToModuleSlide(safeModIndex + 1)}
            aria-label="Module QCM suivant"
            className={`absolute top-1/2 z-10 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-[#2c2c2c] bg-[#1e1e1e] text-[#f5f5f5] shadow-lg transition-colors md:inline-flex ${
              isFullscreen ? 'right-3 md:right-4' : '-right-2 md:-right-5'
            } ${
              safeModIndex === totalModules - 1
                ? 'cursor-not-allowed opacity-35'
                : 'hover:border-[#ec4899] hover:bg-[#ec4899] hover:text-white'
            } ${runnerOpen ? 'pointer-events-none opacity-30' : ''}`}
          >
            <ArrowRight className="h-5 w-5" />
          </button>

          {/* Full-Screen QCM Runner / Explorer Panel */}
          {runnerOpen && activeQuestion && (
            <div
              className={`fixed z-50 mx-auto flex flex-col overflow-hidden bg-[#1e1e1e] ${
                isFullscreen
                  ? 'inset-0 max-w-none rounded-none border-0'
                  : 'inset-1.5 max-w-[1520px] rounded-2xl border border-[#2c2c2c] shadow-[0_0_0_100vmax_rgba(0,0,0,0.78)] sm:inset-3'
              }`}
              role="dialog"
              aria-modal="true"
              aria-label={`${activeModule.title} — Questionnaire interactif`}
            >
              {/* Runner Header */}
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[#2c2c2c] px-5 py-3.5 sm:px-6">
                <div className="min-w-0">
                  <span className="block text-xs font-bold tracking-wider text-[#ec4899] uppercase tabular-nums">
                    Module {activeModule.numero} · {activeModStats.answered} /{' '}
                    {activeModStats.total} répondues
                    {activeModStats.corrected > 0
                      ? ` · Score : ${activeModStats.score} / ${activeModStats.total}`
                      : ''}
                  </span>
                  <h3 className="truncate text-base font-bold text-[#f5f5f5] sm:text-lg">
                    {activeModule.title}
                  </h3>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {/* Questionnaire vs Corrigé Segmented Tabs */}
                  <div
                    role="tablist"
                    aria-label="Mode Questionnaire ou Corrigé"
                    className="flex items-center gap-1 rounded-lg border border-[#2c2c2c] bg-[#141414] p-1"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeTab === 'questionnaire'}
                      onClick={() => onChangeTab('questionnaire')}
                      className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        activeTab === 'questionnaire'
                          ? 'bg-[#2c2c2c] text-white'
                          : 'text-[#a8a8a8] hover:text-white'
                      }`}
                    >
                      Questionnaire
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeTab === 'corrige'}
                      onClick={() => onChangeTab('corrige')}
                      className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        activeTab === 'corrige'
                          ? 'bg-[#ec4899] text-white'
                          : 'text-[#d4d4d4] hover:text-white'
                      }`}
                    >
                      <ClipboardCheck className="h-3.5 w-3.5" />
                      <span>Corrigé</span>
                    </button>
                  </div>

                  {activeTab === 'questionnaire' &&
                    activeModStats.corrected < activeModStats.total && (
                      <button
                        type="button"
                        onClick={() => onCorrectModule(activeModule)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#ec4899] px-3.5 py-2 text-xs font-bold text-white transition-colors hover:bg-[#db2777] whitespace-nowrap shrink-0"
                      >
                        <ClipboardCheck className="h-3.5 w-3.5" />
                        <span>Corriger tout</span>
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
                    onClick={() => setRunnerOpen(false)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#2c2c2c] px-3.5 py-2 text-xs font-semibold text-[#f5f5f5] transition-colors hover:border-[#ec4899] whitespace-nowrap shrink-0"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Modules</span>
                  </button>

                  <button
                    type="button"
                    onClick={onClose}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#2c2c2c] bg-[#141414] px-3.5 py-2 text-xs font-semibold text-[#f5f5f5] transition-colors hover:border-[#ec4899] whitespace-nowrap shrink-0"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>Fermer</span>
                  </button>
                </div>
              </div>

              {/* Runner Body: Collapsible Sliding Menu Sidebar + Question Workspace */}
              <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[auto_minmax(0,1fr)] overflow-hidden md:grid-cols-[290px_minmax(0,1fr)] md:grid-rows-[minmax(0,1fr)]">
                {/* Collapsible Menu Sidebar across all 5 QCM Modules */}
                <aside className="min-h-0 max-h-48 overflow-y-auto overscroll-contain border-b border-[#2c2c2c] bg-[#141414]/60 p-3 md:h-full md:max-h-none md:border-r md:border-b-0">
                  {QCM_MODULES.map((mod, mIdx) => {
                    const isExpanded = expandedSidebarModuleId === mod.id;
                    const isCurrentModule = mIdx === safeModIndex;
                    const modStats = getModuleStats(mod);

                    return (
                      <div key={mod.id} className="mb-2 last:mb-0">
                        <button
                          type="button"
                          onClick={() => {
                            if (isExpanded) {
                              setExpandedSidebarModuleId('');
                            } else {
                              setExpandedSidebarModuleId(mod.id);
                              if (!isCurrentModule) {
                                onChangeModule(mIdx);
                                setQuestionIndex(0);
                              }
                            }
                          }}
                          aria-expanded={isExpanded}
                          className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold transition-colors ${
                            isCurrentModule
                              ? 'bg-[#262626] text-white'
                              : 'text-[#d4d4d4] hover:bg-[#242424] hover:text-white'
                          }`}
                        >
                          <span className="truncate">
                            <span className="mr-1.5 font-mono text-[11px] text-[#ec4899] tabular-nums">
                              {mod.numero}
                            </span>
                            <span>{mod.shortTitle}</span>
                          </span>
                          <span className="flex shrink-0 items-center gap-1.5">
                            <span className="font-mono text-[10px] text-[#a8a8a8] tabular-nums">
                              {modStats.answered}/{modStats.total}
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
                            {mod.questions.map((q, qIdx) => {
                              const isSelectedQ =
                                isCurrentModule && qIdx === safeQuestionIndex;
                              const qChosen = selectedAnswers[q.id];
                              const qRevealed =
                                activeTab === 'corrige' || Boolean(correctedQuestions[q.id]);
                              const qCorrect = qChosen === q.correctIndex;

                              return (
                                <button
                                  key={q.id}
                                  type="button"
                                  onClick={() => {
                                    if (!isCurrentModule) {
                                      onChangeModule(mIdx);
                                    }
                                    setQuestionIndex(qIdx);
                                  }}
                                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                                    isSelectedQ
                                      ? 'bg-[#ec4899] font-bold text-white'
                                      : 'text-[#d4d4d4] hover:bg-[#2c2c2c]'
                                  }`}
                                >
                                  <span className="truncate">
                                    Q{mod.numero}.{q.numero} · {q.question}
                                  </span>
                                  {qRevealed && qChosen !== undefined ? (
                                    qCorrect ? (
                                      <CheckCircle2
                                        className={`h-3.5 w-3.5 shrink-0 ${
                                          isSelectedQ ? 'text-white' : 'text-emerald-400'
                                        }`}
                                      />
                                    ) : (
                                      <XCircle
                                        className={`h-3.5 w-3.5 shrink-0 ${
                                          isSelectedQ ? 'text-white' : 'text-rose-400'
                                        }`}
                                      />
                                    )
                                  ) : qChosen !== undefined ? (
                                    <span
                                      className={`h-2 w-2 shrink-0 rounded-full ${
                                        isSelectedQ ? 'bg-white' : 'bg-[#ec4899]'
                                      }`}
                                    />
                                  ) : null}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </aside>

                {/* Active Question Stage */}
                <div className="flex min-h-0 h-full flex-col overflow-hidden">
                  <div
                    ref={questionScrollRef}
                    className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5 pb-8 sm:p-8 sm:pb-10"
                  >
                    <div className="space-y-5">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#a8a8a8]">
                      <span className="font-mono font-bold text-[#ec4899] tabular-nums">
                        Question {activeModule.numero}.{activeQuestion.numero}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{activeQuestion.reference}</span>
                      {isRevealed && (
                        <>
                          <span aria-hidden="true">·</span>
                          {hasAnswered ? (
                            <span
                              className={`inline-flex items-center gap-1 font-semibold ${
                                isCorrect ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {isCorrect ? (
                                <CheckCircle2 className="h-3.5 w-3.5" />
                              ) : (
                                <XCircle className="h-3.5 w-3.5" />
                              )}
                              <span>{isCorrect ? 'Bonne réponse' : 'À revoir'}</span>
                            </span>
                          ) : (
                            <span className="font-medium text-[#d4d4d4]">Corrigé affiché</span>
                          )}
                        </>
                      )}
                    </div>

                    <h4 className="mt-2 text-lg leading-snug font-bold text-[#f5f5f5] sm:text-xl">
                      {activeQuestion.question}
                    </h4>
                  </div>

                  {/* 4 Options */}
                  <div className="space-y-2.5">
                    {activeQuestion.options.map((opt, optIdx) => {
                      const isOptSelected = chosenOption === optIdx;
                      const isRightOpt = activeQuestion.correctIndex === optIdx;

                      let optionClasses =
                        'border-[#2c2c2c] bg-[#141414]/80 text-[#e5e5e5] hover:border-[#525252] hover:bg-[#262626]';
                      let letterClasses = 'border-[#3a3a3a] bg-[#262626] text-[#d4d4d4]';

                      if (!isRevealed) {
                        if (isOptSelected) {
                          optionClasses = 'border-[#ec4899] bg-[#ec4899]/15 text-white';
                          letterClasses = 'border-[#ec4899] bg-[#ec4899] text-white';
                        }
                      } else if (isRightOpt) {
                        optionClasses =
                          'border-emerald-500/70 bg-emerald-950/60 text-emerald-100';
                        letterClasses = 'border-emerald-500 bg-emerald-600 text-white';
                      } else if (isOptSelected && !isRightOpt) {
                        optionClasses = 'border-rose-500/70 bg-rose-950/60 text-rose-100';
                        letterClasses = 'border-rose-500 bg-rose-600 text-white';
                      } else {
                        optionClasses = 'border-[#262626] bg-[#141414]/40 text-[#8a8a8a]';
                        letterClasses = 'border-[#2c2c2c] bg-[#1e1e1e] text-[#737373]';
                      }

                      return (
                        <button
                          key={optIdx}
                          type="button"
                          onClick={() => onSelectOption(activeQuestion.id, optIdx)}
                          aria-pressed={isOptSelected}
                          className={`flex w-full items-start gap-3.5 rounded-xl border px-4 py-3.5 text-left text-sm leading-relaxed transition-colors ${optionClasses}`}
                        >
                          <span
                            className={`mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border font-mono text-xs font-bold ${letterClasses}`}
                          >
                            {OPTION_LETTERS[optIdx]}
                          </span>
                          <span className="flex-1">{opt}</span>
                          {isRevealed && isRightOpt && (
                            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                          )}
                          {isRevealed && isOptSelected && !isRightOpt && (
                            <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {/* Correction Action OR Revealed Answer (strictly hidden until Corriger / Corrigé) */}
                  {!isRevealed ? (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#2c2c2c] bg-[#141414] px-4 py-3">
                      <span className="text-xs text-[#a8a8a8]">
                        {hasAnswered
                          ? `Choix sélectionné : ${OPTION_LETTERS[chosenOption]} — Cliquez sur « Corriger » pour révéler la réponse.`
                          : 'Sélectionnez une option puis cliquez sur « Corriger » pour afficher la réponse.'}
                      </span>
                      <button
                        type="button"
                        onClick={() => onCorrectQuestion(activeQuestion.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#ec4899] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#db2777] whitespace-nowrap shrink-0"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>Corriger</span>
                      </button>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-[#2c2c2c] bg-[#141414] px-5 py-4 text-sm leading-relaxed text-[#e5e5e5]">
                      <p className="font-bold text-[#ec4899]">
                        Réponse attendue : {OPTION_LETTERS[activeQuestion.correctIndex]}
                      </p>
                      <p className="mt-1.5 text-[#d4d4d4]">{activeQuestion.explanation}</p>
                    </div>
                  )}

                    </div>
                  </div>

                  {/* Bottom Question Navigation Footer */}
                  <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-[#2c2c2c] bg-[#1e1e1e] px-5 py-3.5 sm:px-8">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={safeQuestionIndex === 0}
                        onClick={() => setQuestionIndex((prev) => Math.max(0, prev - 1))}
                        className={`inline-flex items-center gap-1.5 rounded-lg border border-[#2c2c2c] px-3.5 py-2 text-xs font-medium text-[#f5f5f5] transition-colors whitespace-nowrap shrink-0 ${
                          safeQuestionIndex === 0
                            ? 'cursor-not-allowed opacity-35'
                            : 'hover:border-[#ec4899]'
                        }`}
                      >
                        <ArrowLeft className="h-3.5 w-3.5" />
                        <span>Question précédente</span>
                      </button>

                      {(activeModStats.answered > 0 || activeModStats.corrected > 0) && (
                        <button
                          type="button"
                          onClick={() => onResetModule(activeModule)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#2c2c2c] px-3 py-2 text-xs font-medium text-[#a8a8a8] transition-colors hover:border-[#525252] hover:text-white whitespace-nowrap shrink-0"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>Réinitialiser</span>
                        </button>
                      )}
                    </div>

                    <span className="font-mono text-xs text-[#a8a8a8] tabular-nums">
                      {safeQuestionIndex + 1} / {activeModule.questions.length}
                    </span>

                    {safeQuestionIndex < activeModule.questions.length - 1 ? (
                      <button
                        type="button"
                        onClick={() =>
                          setQuestionIndex((prev) =>
                            Math.min(activeModule.questions.length - 1, prev + 1)
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#2c2c2c] px-3.5 py-2 text-xs font-medium text-[#f5f5f5] transition-colors hover:border-[#ec4899] whitespace-nowrap shrink-0"
                      >
                        <span>Question suivante</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    ) : safeModIndex < totalModules - 1 ? (
                      <button
                        type="button"
                        onClick={() => {
                          const nextMod = safeModIndex + 1;
                          onChangeModule(nextMod);
                          setQuestionIndex(0);
                          setExpandedSidebarModuleId(QCM_MODULES[nextMod].id);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#ec4899] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#db2777] whitespace-nowrap shrink-0"
                      >
                        <span>Module suivant</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setRunnerOpen(false)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#ec4899] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#db2777] whitespace-nowrap shrink-0"
                      >
                        <span>Terminer la série</span>
                        <Check className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Bottom Footer Controls */}
        <div
          className={`mt-4 flex w-full flex-wrap items-center justify-between gap-3 transition-opacity ${
            isFullscreen ? 'max-w-none' : 'max-w-[1160px]'
          } ${runnerOpen ? 'pointer-events-none opacity-30' : ''}`}
        >
          <button
            type="button"
            disabled={safeModIndex === 0}
            onClick={() => goToModuleSlide(safeModIndex - 1)}
            className={`rounded-lg border border-[#2c2c2c] px-5 py-2.5 text-sm font-medium text-[#f5f5f5] transition-colors whitespace-nowrap shrink-0 ${
              safeModIndex === 0 ? 'cursor-not-allowed opacity-35' : 'hover:border-[#ec4899]'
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
              Vue synthèse QCM
            </button>

            <button
              type="button"
              onClick={() => {
                if (safeModIndex === totalModules - 1) {
                  onClose();
                } else {
                  goToModuleSlide(safeModIndex + 1);
                }
              }}
              className="rounded-lg bg-[#ec4899] px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#db2777] whitespace-nowrap shrink-0"
            >
              {safeModIndex === totalModules - 1 ? 'Terminer' : 'Suivant'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
