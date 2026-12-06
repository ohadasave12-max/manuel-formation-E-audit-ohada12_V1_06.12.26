import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Award,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ChevronsDownUp,
  ChevronsUpDown,
  ClipboardCheck,
  Database,
  Eye,
  EyeOff,
  Loader2,
  Maximize2,
  RefreshCw,
  RotateCcw,
  Search,
  Webhook,
  X,
  XCircle,
} from 'lucide-react';
import {
  CiaChoiceKey,
  EXAMEN_CIA_DATA,
  ExamenCiaEntry,
  ExamenCiaGroup,
  getExamenCiaRubriqueLabel,
  normalizeDynamicCiaPayload,
} from '../data/examenCiaData';
import { ExamenCiaHeroOverlay } from './ExamenCiaHeroOverlay';

export type CiaSubMode = 'statique' | 'dynamique';

interface ExamenCiaViewProps {
  ciaSubMode: CiaSubMode;
  onSelectCiaSubMode: (mode: CiaSubMode) => void;
  selectedGroupId: string | null;
  onSelectGroupId: (groupId: string | null) => void;
  slideOpen: boolean;
  onOpenSlide: () => void;
  onCloseSlide: () => void;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
}

const N8N_ENDPOINT_STORAGE_KEY = 'eaudit_cia_n8n_endpoint_v1';

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

const CHOICE_KEYS: CiaChoiceKey[] = ['A', 'B', 'C', 'D'];

export function ExamenCiaView({
  ciaSubMode,
  onSelectCiaSubMode,
  selectedGroupId,
  onSelectGroupId,
  slideOpen,
  onOpenSlide,
  onCloseSlide,
  theme = 'light',
  onToggleTheme,
}: ExamenCiaViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | 'cours' | 'qcm'>('all');
  const [openEntries, setOpenEntries] = useState<Record<string, boolean>>({ 'A1.1': true });
  const [showMetaDetails, setShowMetaDetails] = useState(false);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, CiaChoiceKey>>({});
  const [revealedComments, setRevealedComments] = useState<Record<string, boolean>>({});

  // État du Mode dynamique (n8n API)
  const [n8nEndpointUrl, setN8nEndpointUrl] = useState<string>(() => {
    try {
      return window.localStorage.getItem(N8N_ENDPOINT_STORAGE_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [n8nLoading, setN8nLoading] = useState(false);
  const [n8nError, setN8nError] = useState<string | null>(null);
  const [dynamicGroups, setDynamicGroups] = useState<ExamenCiaGroup[]>([]);
  const [dynamicSelectedGroupId, setDynamicSelectedGroupId] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  const isDynamicMode = ciaSubMode === 'dynamique';
  const sourceGroups = isDynamicMode ? dynamicGroups : EXAMEN_CIA_DATA.groups;
  const activeSelectedGroupId = isDynamicMode ? dynamicSelectedGroupId : selectedGroupId;
  const handleChangeSelectedGroup = isDynamicMode ? setDynamicSelectedGroupId : onSelectGroupId;

  const totalSourceCours = useMemo(
    () =>
      sourceGroups.reduce(
        (sum, grp) => sum + grp.entries.filter((e) => e.kind === 'cours').length,
        0
      ),
    [sourceGroups]
  );
  const totalSourceQcm = useMemo(
    () =>
      sourceGroups.reduce(
        (sum, grp) => sum + grp.entries.filter((e) => e.kind === 'qcm').length,
        0
      ),
    [sourceGroups]
  );
  const totalSourceEntries = totalSourceCours + totalSourceQcm;

  const normalizedQuery = useMemo(() => normalizeText(searchQuery.trim()), [searchQuery]);

  const filteredGroups = useMemo(() => {
    const activeGroups =
      activeSelectedGroupId === null
        ? sourceGroups
        : sourceGroups.filter((g) => g.id === activeSelectedGroupId);

    return activeGroups
      .map((grp) => {
        const entries = grp.entries.filter((entry) => {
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
        return { ...grp, entries };
      })
      .filter((grp) => grp.entries.length > 0);
  }, [sourceGroups, activeSelectedGroupId, kindFilter, normalizedQuery]);

  const visibleEntryCount = useMemo(
    () => filteredGroups.reduce((sum, grp) => sum + grp.entries.length, 0),
    [filteredGroups]
  );

  const allVisibleExpanded = useMemo(() => {
    if (visibleEntryCount === 0) return false;
    return filteredGroups.every((grp) =>
      grp.entries.every((entry) => Boolean(openEntries[entry.id]))
    );
  }, [filteredGroups, openEntries, visibleEntryCount]);

  const toggleEntry = (id: string) => {
    setOpenEntries((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleToggleExpandAll = () => {
    if (allVisibleExpanded) {
      setOpenEntries({});
      return;
    }
    const nextState: Record<string, boolean> = { ...openEntries };
    filteredGroups.forEach((grp) => {
      grp.entries.forEach((entry) => {
        nextState[entry.id] = true;
      });
    });
    setOpenEntries(nextState);
  };

  const handleResetFilters = () => {
    setSearchQuery('');
    setKindFilter('all');
    handleChangeSelectedGroup(null);
  };

  const handleJumpToQcmSection = () => {
    setKindFilter('all');
    const qcmGroup = sourceGroups.find((g) => g.kind === 'qcm');
    if (!qcmGroup) return;
    handleChangeSelectedGroup(qcmGroup.id);
    const firstQcm = qcmGroup.entries[0];
    if (firstQcm) {
      setOpenEntries((prev) => ({ ...prev, [firstQcm.id]: true }));
    }
  };

  const handleSaveN8nUrl = (value: string) => {
    setN8nEndpointUrl(value);
    try {
      window.localStorage.setItem(N8N_ENDPOINT_STORAGE_KEY, value);
    } catch {
      // Ignore storage errors
    }
  };

  const handleSyncN8nEndpoint = async () => {
    const trimmed = n8nEndpointUrl.trim();
    if (!trimmed) {
      setN8nError('Renseignez une URL d’endpoint n8n valide pour charger les cours dynamiques.');
      return;
    }
    setN8nLoading(true);
    setN8nError(null);
    try {
      const response = await fetch(trimmed, {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} — ${response.statusText}`);
      }
      const json = await response.json();
      const normalized = normalizeDynamicCiaPayload(json);
      if (normalized.length === 0) {
        setN8nError(
          'Réponse reçue de n8n, mais aucun cours ou QCM compatible (Sous-section / Sub-items ou tableau QCM) n’a été détecté.'
        );
      } else {
        setDynamicGroups(normalized);
        setDynamicSelectedGroupId(null);
        const firstId = normalized[0]?.entries[0]?.id;
        if (firstId) {
          setOpenEntries((prev) => ({ ...prev, [firstId]: true }));
        }
        setLastSyncedAt(new Date().toLocaleTimeString('fr-FR'));
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur de connexion à l’endpoint n8n';
      setN8nError(`Impossible de joindre l’endpoint n8n (${msg}).`);
    } finally {
      setN8nLoading(false);
    }
  };

  const renderEntryRow = (entry: ExamenCiaEntry, grp: ExamenCiaGroup) => {
    const isExpanded = Boolean(openEntries[entry.id]);
    const chosen = selectedAnswers[entry.id];
    const isCorrectAnswer = Boolean(chosen && entry.correctKey && chosen === entry.correctKey);
    const isRevealed = Boolean(chosen || revealedComments[entry.id]);

    return (
      <div key={entry.id} className="bg-white transition-colors">
        <button
          type="button"
          onClick={() => toggleEntry(entry.id)}
          aria-expanded={isExpanded}
          className="flex w-full items-start justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-slate-50/80 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#8B0000]"
        >
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="font-mono font-bold text-[#8B0000] tabular-nums">{entry.code}</span>
              <span aria-hidden="true">·</span>
              <span>
                {grp.code} — {grp.shortTitle}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-medium text-slate-700">
                {getExamenCiaRubriqueLabel(entry.rubrique)}
              </span>
              {entry.kind === 'qcm' && chosen && (
                <>
                  <span aria-hidden="true">·</span>
                  <span
                    className={`font-semibold ${
                      isCorrectAnswer ? 'text-emerald-700' : 'text-[#8B0000]'
                    }`}
                  >
                    {isCorrectAnswer ? 'Bonne réponse' : 'À revoir'}
                  </span>
                </>
              )}
            </div>
            <h3 className="mt-1 text-sm font-semibold leading-snug text-slate-900">
              {entry.title}
            </h3>
          </div>

          <span className="mt-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-500">
            {isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </span>
        </button>

        {isExpanded && (
          <div className="space-y-3 border-t border-slate-100 bg-slate-50/50 px-5 py-4">
            {entry.kind === 'cours' ? (
              <p className="text-[13px] leading-relaxed whitespace-pre-line text-slate-700">
                {entry.content}
              </p>
            ) : (
              <div className="space-y-3">
                <div className="space-y-2">
                  {CHOICE_KEYS.map((key) => {
                    const optionText = entry.choices?.[key];
                    if (!optionText) return null;
                    const isChosen = chosen === key;
                    const isRight = entry.correctKey === key;

                    let optionStyle =
                      'border-slate-200 bg-white text-slate-800 hover:border-[#8B0000]/40 hover:bg-rose-50/40';
                    if (isRevealed) {
                      if (isRight) {
                        optionStyle = 'border-emerald-300 bg-emerald-50 text-emerald-950';
                      } else if (isChosen && !isRight) {
                        optionStyle = 'border-rose-300 bg-rose-50 text-rose-800';
                      } else {
                        optionStyle = 'border-slate-200 bg-white text-slate-500';
                      }
                    }

                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() =>
                          setSelectedAnswers((prev) => ({ ...prev, [entry.id]: key }))
                        }
                        className={`flex w-full items-start gap-3 rounded-lg border px-3.5 py-2.5 text-left text-[13px] transition-colors ${optionStyle}`}
                      >
                        <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border border-current/25 font-mono text-[11px] font-bold">
                          {key}
                        </span>
                        <span className="flex-1 leading-snug">{optionText}</span>
                        {isRevealed && isRight && (
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                        )}
                        {isRevealed && isChosen && !isRight && (
                          <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#8B0000]" />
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
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
                  >
                    {isRevealed ? (
                      <>
                        <EyeOff className="h-3.5 w-3.5 text-[#8B0000]" />
                        <span>Masquer le corrigé</span>
                      </>
                    ) : (
                      <>
                        <Eye className="h-3.5 w-3.5 text-[#8B0000]" />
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
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Réinitialiser</span>
                    </button>
                  )}
                </div>

                {isRevealed && (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3.5">
                    <p className="text-xs font-bold text-emerald-800">
                      Bonne réponse ({entry.correctKey}) : {entry.correctAnswerText}
                    </p>
                    <p className="mt-1.5 text-[13px] leading-relaxed whitespace-pre-line text-emerald-950">
                      {entry.content}
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Header / Overview Card with E-CIA EXAM Mode Switcher */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-[#8B0000]">
              E-CIA EXAM ·{' '}
              {isDynamicMode
                ? `Mode dynamique (API n8n) · ${sourceGroups.length} modules chargés`
                : `Mode statique · ${EXAMEN_CIA_DATA.total_cours} fiches de cours · ${EXAMEN_CIA_DATA.total_qcm} QCM corrigés · ${EXAMEN_CIA_DATA.total_groups} thèmes`}
            </p>
            <h1 className="mt-1.5 text-balance text-2xl font-bold tracking-tight text-slate-900">
              {isDynamicMode
                ? 'E-CIA EXAM — Mode dynamique (n8n)'
                : 'E-CIA EXAM — Mode statique (Cours intégral & QCM)'}
            </h1>
            <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-600">
              {isDynamicMode
                ? 'Section dédiée aux cours et séries QCM alimentés dynamiquement par appel API vers un endpoint n8n.'
                : 'Retrouvez l’intégralité du cours approfondi sur le Modèle des Trois Lignes de l’IIA (Partie 1 · Section A, Normes mondiales 2025) ainsi que les 25 QCM commentés sur le Triangle de la fraude (Partie 1 · Section D).'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {(!isDynamicMode || sourceGroups.length > 0) && (
              <button
                type="button"
                onClick={onOpenSlide}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#8B0000] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#700000] whitespace-nowrap shrink-0"
              >
                <Maximize2 className="h-3.5 w-3.5" />
                <span>Mode plein écran</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowMetaDetails((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Award className="h-3.5 w-3.5 text-[#8B0000]" />
              <span>{showMetaDetails ? 'Masquer programme' : 'Public & objectifs'}</span>
            </button>
            {!isDynamicMode && (
              <button
                type="button"
                onClick={handleJumpToQcmSection}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <ClipboardCheck className="h-3.5 w-3.5 text-[#8B0000]" />
                <span>QCM Section D ({EXAMEN_CIA_DATA.total_qcm})</span>
              </button>
            )}
          </div>
        </div>

        {/* 2 Sections E-CIA EXAM : Mode statique vs Mode dynamique */}
        <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
          <div
            role="tablist"
            aria-label="Sections de E-CIA EXAM"
            className="inline-flex flex-wrap gap-1.5 rounded-lg bg-slate-100 p-1.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={ciaSubMode === 'statique'}
              onClick={() => onSelectCiaSubMode('statique')}
              className={`inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                ciaSubMode === 'statique'
                  ? 'bg-white text-[#8B0000] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Database className="h-3.5 w-3.5" />
              <span>Mode statique</span>
              <span className="font-mono text-[11px] opacity-80 tabular-nums">
                ({EXAMEN_CIA_DATA.total_entries})
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={ciaSubMode === 'dynamique'}
              onClick={() => onSelectCiaSubMode('dynamique')}
              className={`inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                ciaSubMode === 'dynamique'
                  ? 'bg-white text-[#8B0000] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Webhook className="h-3.5 w-3.5" />
              <span>Mode dynamique</span>
              <span className="font-mono text-[11px] opacity-80">API n8n</span>
            </button>
          </div>
        </div>

        {showMetaDetails && (
          <div className="mt-5 grid grid-cols-1 gap-5 border-t border-slate-200 pt-5 md:grid-cols-2">
            <div>
              <h2 className="text-xs font-bold text-slate-900">Public cible</h2>
              <ul className="mt-2 space-y-1.5 text-xs text-slate-600">
                {EXAMEN_CIA_DATA.public_cible.map((role) => (
                  <li key={role} className="flex items-baseline gap-2">
                    <span className="text-[#8B0000]" aria-hidden="true">
                      •
                    </span>
                    <span>{role}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h2 className="text-xs font-bold text-slate-900">Objectifs du programme CIA</h2>
              <ul className="mt-2 space-y-1.5 text-xs text-slate-600">
                {EXAMEN_CIA_DATA.objectifs.map((obj) => (
                  <li key={obj} className="flex items-baseline gap-2">
                    <span className="text-[#8B0000]" aria-hidden="true">
                      •
                    </span>
                    <span>{obj}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </section>

      {/* Dynamic Mode Endpoint Panel */}
      {isDynamicMode && (
        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Connexion Endpoint API n8n (cours dynamiques)
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                Les prochains cours et QCM dynamiques seront chargés depuis votre workflow n8n au
                format JSON CIA. Saisissez une URL d’endpoint lorsqu’il sera déployé pour
                synchroniser les modules ici.
              </p>
            </div>
            {lastSyncedAt && (
              <span className="shrink-0 font-mono text-[11px] font-semibold text-emerald-700">
                Synchronisé à {lastSyncedAt}
              </span>
            )}
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Webhook className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="url"
                value={n8nEndpointUrl}
                onChange={(e) => handleSaveN8nUrl(e.target.value)}
                placeholder="https://votre-instance-n8n/webhook/e-cia-cours"
                aria-label="URL de l'endpoint n8n pour les cours dynamiques"
                className="h-10 w-full rounded-lg border border-slate-200 bg-slate-50 pr-4 pl-10 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#8B0000] focus:bg-white focus:outline-none"
              />
            </div>

            <button
              type="button"
              disabled={n8nLoading}
              onClick={handleSyncN8nEndpoint}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#8B0000] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#700000] disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {n8nLoading ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Chargement...</span>
                </>
              ) : (
                <>
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Charger depuis n8n</span>
                </>
              )}
            </button>
          </div>

          {n8nError && (
            <div className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#8B0000]" />
              <span>{n8nError}</span>
            </div>
          )}

          {dynamicGroups.length === 0 && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-6 text-center">
              <p className="text-sm font-semibold text-slate-900">
                Aucun cours dynamique chargé pour le moment
              </p>
              <p className="mx-auto mt-1.5 max-w-xl text-xs leading-relaxed text-slate-600">
                Ce compartiment est prêt à recevoir vos flux JSON depuis n8n (sections de cours
                exhaustifs et QCM). En attendant la mise en ligne de votre endpoint n8n, consultez
                l’intégralité des cours et QCM dans le <strong>Mode statique</strong>.
              </p>
              <button
                type="button"
                onClick={() => onSelectCiaSubMode('statique')}
                className="mt-4 inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50"
              >
                <Database className="h-3.5 w-3.5 text-[#8B0000]" />
                <span>Accéder au Mode statique ({EXAMEN_CIA_DATA.total_entries} fiches &amp; QCM)</span>
              </button>
            </div>
          )}
        </section>
      )}

      {/* Search & Filter Controls (shown in Mode statique OR when dynamic n8n groups are loaded) */}
      {sourceGroups.length > 0 && (
        <>
          <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Rechercher par concept, norme (Norme 7.1), triangle de la fraude ou code (A1.1, QCM 04)..."
                  aria-label="Rechercher dans E-CIA EXAM"
                  className="h-10 w-full rounded-lg border border-slate-200 bg-slate-50 pr-9 pl-10 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#8B0000] focus:bg-white focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Effacer la recherche"
                    className="absolute top-1/2 right-2.5 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setKindFilter((prev) => (prev === 'cours' ? 'all' : 'cours'))}
                  className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    kindFilter === 'cours'
                      ? 'border-[#8B0000] bg-rose-50 text-[#8B0000]'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  Cours ({totalSourceCours})
                </button>

                <button
                  type="button"
                  onClick={() => setKindFilter((prev) => (prev === 'qcm' ? 'all' : 'qcm'))}
                  className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    kindFilter === 'qcm'
                      ? 'border-[#8B0000] bg-rose-50 text-[#8B0000]'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  QCM ({totalSourceQcm})
                </button>

                <button
                  type="button"
                  onClick={handleToggleExpandAll}
                  disabled={visibleEntryCount === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap shrink-0"
                >
                  {allVisibleExpanded ? (
                    <>
                      <ChevronsDownUp className="h-3.5 w-3.5" />
                      <span>Tout replier</span>
                    </>
                  ) : (
                    <>
                      <ChevronsUpDown className="h-3.5 w-3.5" />
                      <span>Tout déplier</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Theme Filter Tabs */}
            <div className="flex flex-wrap items-center gap-1.5 rounded-lg bg-slate-100 p-1.5">
              <button
                type="button"
                onClick={() => handleChangeSelectedGroup(null)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  activeSelectedGroupId === null
                    ? 'bg-white font-semibold text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {isDynamicMode
                  ? `Tous les modules n8n (${totalSourceEntries})`
                  : `Examen CIA cours intégral (${totalSourceEntries})`}
              </button>

              {sourceGroups.map((grp) => {
                const isActive = activeSelectedGroupId === grp.id;
                return (
                  <button
                    key={grp.id}
                    type="button"
                    onClick={() => handleChangeSelectedGroup(grp.id)}
                    className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      isActive
                        ? 'bg-white font-semibold text-[#8B0000] shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span className="font-mono tabular-nums">{grp.code}</span>
                    {' · '}
                    {grp.shortTitle}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <span className="tabular-nums">
                {visibleEntryCount}{' '}
                {visibleEntryCount > 1 ? 'éléments affichés' : 'élément affiché'} sur{' '}
                {totalSourceEntries}
              </span>
              {(searchQuery || kindFilter !== 'all' || activeSelectedGroupId !== null) && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="font-semibold text-[#8B0000] hover:underline"
                >
                  Réinitialiser les filtres
                </button>
              )}
            </div>
          </section>

          {/* Entries List Grouped by Theme */}
          {filteredGroups.length === 0 ? (
            <section className="rounded-xl border border-slate-200 bg-white p-10 text-center">
              <p className="text-sm font-semibold text-slate-900">
                Aucun élément ne correspond à votre recherche
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Essayez un autre mot-clé ou réinitialisez les filtres pour consulter l’intégralité
                des {totalSourceEntries} fiches &amp; QCM.
              </p>
              <button
                type="button"
                onClick={handleResetFilters}
                className="mt-4 inline-flex items-center rounded-lg bg-[#8B0000] px-4 py-2 text-xs font-semibold text-white hover:bg-[#700000]"
              >
                Tout afficher
              </button>
            </section>
          ) : (
            <div className="space-y-4">
              {filteredGroups.map((grp) => (
                <section
                  key={grp.id}
                  className="overflow-hidden rounded-xl border border-slate-200 bg-white"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 bg-slate-50/70 px-5 py-3.5">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#8B0000] tabular-nums">
                        {grp.sectionLabel} · {grp.plageCodes}
                      </p>
                      <h2 className="mt-0.5 text-sm font-bold text-slate-900">
                        {grp.code} — {grp.title}
                      </h2>
                    </div>
                    <span className="text-xs font-medium text-slate-500 tabular-nums shrink-0">
                      {grp.entries.length}{' '}
                      {grp.kind === 'qcm'
                        ? grp.entries.length > 1
                          ? 'questions'
                          : 'question'
                        : grp.entries.length > 1
                          ? 'fiches'
                          : 'fiche'}
                    </span>
                  </div>

                  <div className="divide-y divide-slate-200">
                    {grp.entries.map((entry) => renderEntryRow(entry, grp))}
                  </div>
                </section>
              ))}
            </div>
          )}
        </>
      )}

      {slideOpen && sourceGroups.length > 0 && (
        <ExamenCiaHeroOverlay
          isOpen={slideOpen}
          selectedGroupId={activeSelectedGroupId}
          onSelectGroupId={handleChangeSelectedGroup}
          groupsOverride={isDynamicMode ? sourceGroups : undefined}
          modeLabel={isDynamicMode ? 'Mode dynamique' : 'Mode statique'}
          theme={theme}
          onToggleTheme={onToggleTheme}
          onClose={onCloseSlide}
        />
      )}
    </div>
  );
}
