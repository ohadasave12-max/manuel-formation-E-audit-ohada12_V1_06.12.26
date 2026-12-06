import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Eye,
  HelpCircle,
  Maximize2,
  RotateCcw,
  Terminal,
  XCircle,
} from 'lucide-react';
import {
  QCM_MODULES,
  QcmModule,
  QcmQuestion,
  TOTAL_QCM_QUESTIONS,
} from '../data/qcmData';
import { QcmHeroOverlay, QcmTab } from './QcmHeroOverlay';

interface QcmViewProps {
  activeModuleIndex: number;
  onSelectModule: (index: number) => void;
  slideOpen: boolean;
  onOpenSlide: (index: number) => void;
  onCloseSlide: () => void;
  onOpenAtelier: () => void;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

export function QcmView({
  activeModuleIndex,
  onSelectModule,
  slideOpen,
  onOpenSlide,
  onCloseSlide,
  onOpenAtelier,
  theme = 'light',
  onToggleTheme,
}: QcmViewProps) {
  const safeModuleIdx = Math.min(
    Math.max(activeModuleIndex, 0),
    Math.max(QCM_MODULES.length - 1, 0)
  );
  const currentModule = QCM_MODULES[safeModuleIdx];

  const [activeTab, setActiveTab] = useState<QcmTab>('questionnaire');
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, number>>({});
  const [correctedQuestions, setCorrectedQuestions] = useState<Record<string, boolean>>({});

  const handleSelectOption = (questionId: string, optionIndex: number) => {
    setSelectedAnswers((prev) => ({ ...prev, [questionId]: optionIndex }));
  };

  const handleCorrectQuestion = (questionId: string) => {
    setCorrectedQuestions((prev) => ({ ...prev, [questionId]: true }));
  };

  const handleCorrectModule = (mod: QcmModule) => {
    setCorrectedQuestions((prev) => {
      const next = { ...prev };
      mod.questions.forEach((q) => {
        next[q.id] = true;
      });
      return next;
    });
  };

  const handleResetModule = (mod: QcmModule) => {
    setSelectedAnswers((prev) => {
      const next = { ...prev };
      mod.questions.forEach((q) => {
        delete next[q.id];
      });
      return next;
    });
    setCorrectedQuestions((prev) => {
      const next = { ...prev };
      mod.questions.forEach((q) => {
        delete next[q.id];
      });
      return next;
    });
    setActiveTab('questionnaire');
  };

  const handleSwitchModule = (idx: number) => {
    onSelectModule(idx);
    setActiveTab('questionnaire');
  };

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

  const globalAnswered = useMemo(
    () =>
      QCM_MODULES.reduce(
        (acc, mod) =>
          acc + mod.questions.filter((q) => selectedAnswers[q.id] !== undefined).length,
        0
      ),
    [selectedAnswers]
  );

  const renderQuestionCard = (q: QcmQuestion, mod: QcmModule) => {
    const chosen = selectedAnswers[q.id];
    const isRevealed = activeTab === 'corrige' || Boolean(correctedQuestions[q.id]);
    const isCorrect = chosen === q.correctIndex;
    const hasAnswered = chosen !== undefined;

    return (
      <article key={q.id} className="p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="font-mono font-bold text-[#8B0000] tabular-nums">
                Question {mod.numero}.{q.numero}
              </span>
              <span aria-hidden="true">·</span>
              <span>{q.reference}</span>
              {isRevealed && (
                <>
                  <span aria-hidden="true">·</span>
                  {hasAnswered ? (
                    <span
                      className={`inline-flex items-center gap-1 font-semibold ${
                        isCorrect ? 'text-emerald-700' : 'text-[#8B0000]'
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
                    <span className="font-medium text-slate-600">Corrigé affiché</span>
                  )}
                </>
              )}
            </div>
            <h3 className="mt-1.5 text-sm font-bold leading-snug text-slate-900 sm:text-[15px]">
              {q.question}
            </h3>
          </div>
        </div>

        <div className="mt-4 space-y-2">
          {q.options.map((opt, idx) => {
            const isSelected = chosen === idx;
            const isRightAnswer = q.correctIndex === idx;

            let optionClasses =
              'border-slate-200 bg-white text-slate-800 hover:border-slate-300 hover:bg-slate-50';
            let letterClasses = 'border-slate-300 bg-slate-50 text-slate-700';

            if (!isRevealed) {
              if (isSelected) {
                optionClasses = 'border-[#8B0000] bg-rose-50/70 text-slate-900';
                letterClasses = 'border-[#8B0000] bg-[#8B0000] text-white';
              }
            } else if (isRightAnswer) {
              optionClasses = 'border-emerald-300 bg-emerald-50/70 text-emerald-950';
              letterClasses = 'border-emerald-700 bg-emerald-700 text-white';
            } else if (isSelected && !isRightAnswer) {
              optionClasses = 'border-rose-300 bg-rose-50/70 text-[#8B0000]';
              letterClasses = 'border-[#8B0000] bg-[#8B0000] text-white';
            } else {
              optionClasses = 'border-slate-200 bg-slate-50/40 text-slate-500';
              letterClasses = 'border-slate-200 bg-slate-100 text-slate-400';
            }

            return (
              <button
                key={idx}
                type="button"
                onClick={() => handleSelectOption(q.id, idx)}
                aria-pressed={isSelected}
                className={`flex w-full items-start gap-3 rounded-lg border px-3.5 py-2.5 text-left text-xs leading-relaxed transition-colors sm:text-[13px] ${optionClasses}`}
              >
                <span
                  className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border font-mono text-[11px] font-bold ${letterClasses}`}
                >
                  {OPTION_LETTERS[idx]}
                </span>
                <span className="flex-1">{opt}</span>
                {isRevealed && isRightAnswer && (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                )}
                {isRevealed && isSelected && !isRightAnswer && (
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#8B0000]" />
                )}
              </button>
            );
          })}
        </div>

        {/* Action row: Answer is strictly hidden until user clicks "Corriger" button or "Corrigé" tab */}
        {!isRevealed ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-slate-500">
              {hasAnswered
                ? `Choix sélectionné : ${OPTION_LETTERS[chosen]}`
                : 'Sélectionnez une réponse puis cliquez sur Corriger.'}
            </span>
            <button
              type="button"
              onClick={() => handleCorrectQuestion(q.id)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-800 transition-colors hover:border-[#8B0000] hover:bg-rose-50/50 hover:text-[#8B0000] whitespace-nowrap shrink-0"
            >
              <Eye className="h-3.5 w-3.5 text-[#8B0000]" />
              <span>Corriger</span>
            </button>
          </div>
        ) : (
          <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs leading-relaxed text-slate-700">
            <p className="font-semibold text-slate-900">
              Réponse attendue : {OPTION_LETTERS[q.correctIndex]}
            </p>
            <p className="mt-1">{q.explanation}</p>
          </div>
        )}
      </article>
    );
  };

  const renderModuleWorkspace = (mod: QcmModule) => {
    const stats = getModuleStats(mod);
    const hasAnyRevealed = stats.corrected > 0;

    return (
      <div className="rounded-xl border border-slate-200 bg-white">
        {/* Toolbar with Questionnaire vs Corrigé tabs + Corriger action */}
        <div className="flex flex-col justify-between gap-3 border-b border-slate-200 px-6 py-4 sm:flex-row sm:items-center">
          <div>
            <p className="text-xs font-semibold text-[#8B0000] tabular-nums">
              Module {mod.numero} · {mod.questions.length} questions
            </p>
            <h2 className="mt-0.5 text-base font-bold text-slate-900">{mod.title}</h2>
            <p className="mt-0.5 text-xs text-slate-600">{mod.subtitle}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div
              role="tablist"
              aria-label="Mode d'affichage du QCM"
              className="flex items-center gap-1 rounded-lg bg-slate-100 p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'questionnaire'}
                onClick={() => setActiveTab('questionnaire')}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'questionnaire'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Questionnaire
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'corrige'}
                onClick={() => setActiveTab('corrige')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'corrige'
                    ? 'bg-[#8B0000] text-white shadow-xs'
                    : 'text-slate-700 hover:text-[#8B0000]'
                }`}
              >
                <ClipboardCheck className="h-3.5 w-3.5" />
                <span>Corrigé</span>
              </button>
            </div>
          </div>
        </div>

        {/* Status Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/70 px-6 py-2.5 text-xs text-slate-600">
          <div className="flex flex-wrap items-center gap-3 tabular-nums">
            <span>
              Réponses sélectionnées :{' '}
              <strong className="text-slate-900">
                {stats.answered} / {stats.total}
              </strong>
            </span>
            {hasAnyRevealed && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  Score obtenu :{' '}
                  <strong className="text-[#8B0000]">
                    {stats.score} / {stats.total}
                  </strong>
                </span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeTab === 'questionnaire' && stats.corrected < stats.total && (
              <button
                type="button"
                onClick={() => handleCorrectModule(mod)}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#8B0000] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#700000] whitespace-nowrap shrink-0"
              >
                <ClipboardCheck className="h-3.5 w-3.5" />
                <span>Corriger tout le QCM</span>
              </button>
            )}
            {(stats.answered > 0 || stats.corrected > 0) && (
              <button
                type="button"
                onClick={() => handleResetModule(mod)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap shrink-0"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Réinitialiser</span>
              </button>
            )}
          </div>
        </div>

        {/* Questions List */}
        <div className="divide-y divide-slate-200">
          {mod.questions.map((q) => renderQuestionCard(q, mod))}
        </div>

        {/* Bottom Corriger Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/60 px-6 py-4">
          <p className="text-xs text-slate-600">
            {activeTab === 'corrige' || stats.corrected === stats.total
              ? `Correction affichée — Note sur ce module : ${stats.score} / ${stats.total}.`
              : 'Les réponses restent masquées tant que vous n’avez pas cliqué sur « Corriger » ou l’onglet « Corrigé ».'}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {activeTab !== 'corrige' && stats.corrected < stats.total && (
              <button
                type="button"
                onClick={() => handleCorrectModule(mod)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#8B0000] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#700000] whitespace-nowrap shrink-0"
              >
                <ClipboardCheck className="h-3.5 w-3.5" />
                <span>Corriger le QCM</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => handleResetModule(mod)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Recommencer</span>
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Header Overview Card */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-[#8B0000] tabular-nums">
              QCM &amp; Évaluation · {QCM_MODULES.length} modules · {TOTAL_QCM_QUESTIONS} questions
              officielles
            </p>
            <h1 className="mt-1.5 text-balance text-2xl font-bold tracking-tight text-slate-900">
              Testez vos connaissances sur la Suite E-audit
            </h1>
            <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-600">
              Sélectionnez vos réponses sur chaque module. Les réponses et explications n’apparaissent
              qu’au moment où vous cliquez sur un bouton « Corriger » ou sur l’onglet « Corrigé ».
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onOpenSlide(safeModuleIdx)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#8B0000] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#700000] whitespace-nowrap shrink-0"
            >
              <Maximize2 className="h-3.5 w-3.5" />
              <span>Mode plein écran</span>
            </button>
            <button
              type="button"
              onClick={onOpenAtelier}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Terminal className="h-3.5 w-3.5 text-[#8B0000]" />
              <span>Atelier Pratique</span>
            </button>
          </div>
        </div>

        {/* Module Selector Tabs */}
        <div className="mt-5 flex flex-wrap items-center gap-1.5 rounded-lg bg-slate-100 p-1.5">
          {QCM_MODULES.map((mod, idx) => {
            const isActive = idx === safeModuleIdx;
            return (
              <button
                key={mod.id}
                type="button"
                onClick={() => handleSwitchModule(idx)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-white font-semibold text-[#8B0000] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span className="font-mono tabular-nums">{mod.numero}</span>
                {' · '}
                {mod.shortTitle}
              </button>
            );
          })}
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 tabular-nums">
          <span>
            Progression globale : {globalAnswered} / {TOTAL_QCM_QUESTIONS} questions répondues
          </span>
          <span className="inline-flex items-center gap-1 text-slate-600">
            <HelpCircle className="h-3.5 w-3.5 text-[#8B0000]" />
            <span>Réponses masquées jusqu’à correction volontaire</span>
          </span>
        </div>
      </section>

      {/* Active QCM Module */}
      {renderModuleWorkspace(currentModule)}

      {slideOpen && (
        <QcmHeroOverlay
          isOpen={slideOpen}
          activeModuleIndex={safeModuleIdx}
          activeTab={activeTab}
          selectedAnswers={selectedAnswers}
          correctedQuestions={correctedQuestions}
          onChangeModule={handleSwitchModule}
          onChangeTab={setActiveTab}
          onSelectOption={handleSelectOption}
          onCorrectQuestion={handleCorrectQuestion}
          onCorrectModule={handleCorrectModule}
          onResetModule={handleResetModule}
          theme={theme}
          onToggleTheme={onToggleTheme}
          onClose={onCloseSlide}
        />
      )}
    </div>
  );
}
