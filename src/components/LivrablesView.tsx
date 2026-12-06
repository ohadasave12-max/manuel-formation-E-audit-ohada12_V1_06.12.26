import { useState } from 'react';
import { BookCheck, Check, CheckCircle2, Copy, Maximize2, ShieldCheck } from 'lucide-react';
import { DELIVERABLE_SCREENSHOTS, DeliverableScreenshot } from '../data/screenshotsData';
import { ChapterId } from '../data/suiteData';
import { CourseOverviewCard } from './CourseOverviewCard';
import { CourseSlideItem, CourseSlideWindow } from './CourseSlideWindow';
import type { LightboxAsset } from './ScreenshotViewerModal';

interface LivrablesViewProps {
  onSelectChapter: (id: ChapterId) => void;
  onOpenLightbox: (asset: LightboxAsset) => void;
  onMarkCompleted: (id: ChapterId) => void;
  onToggleComplete: (id: ChapterId) => void;
  isCompleted: boolean;
  slideOpen: boolean;
  activeSlideIndex: number;
  onOpenSlide: (index: number) => void;
  onCloseSlide: () => void;
  onChangeSlide: (index: number) => void;
}

const MODULE_FILTERS: Array<'Tous' | DeliverableScreenshot['module']> = [
  'Tous',
  'Menu & Interface',
  'E-audit Pro',
  'E-Audit Révision',
  'E-Cartographie',
];

const CRIPP_MAPPING = [
  {
    norme: 'Normes 9.1, 9.3 & 13.1',
    intitule: 'Compréhension du domaine & collecte initiale',
    etapeEaudit: 'Collecte documentaire, QPC & Règles comptables SYSCOHADA',
    livrable: 'Grille documentaire par direction et questionnaire de prise de connaissance',
  },
  {
    norme: 'Norme 9.4',
    intitule: 'Plan d’audit interne basé sur les risques',
    etapeEaudit: 'E-Audit Plan / ex E-Audit Manager (Plan annuel d’audit)',
    livrable: 'Plan annuel hiérarchisé par criticité justifié devant le Comité d’Audit',
  },
  {
    norme: 'Normes 13.2 & 13.3',
    intitule: 'Évaluation des risques & périmètre de mission',
    etapeEaudit: 'Cartographie des risques & Rapport d’orientation',
    livrable: 'Matrice probabilité × impact (4 ou 5 niveaux) et objectifs spécifiques',
  },
  {
    norme: 'Normes 13.4 & 13.6',
    intitule: 'Critères d’évaluation & programme de travail',
    etapeEaudit: 'Référentiel de contrôle interne, Design & Programme de travail',
    livrable: 'Tableaux RCI-001, matrice R1/R2/R3 et points de contrôle terrain',
  },
  {
    norme: 'Normes 14.2, 14.3 & 14.6',
    intitule: 'Analyses, constats et documentation de mission',
    etapeEaudit: 'Feuille de couverture, Leadsheet, Lead Balance & FRAP',
    livrable: 'Papiers de travail avec X-Ref, calcul d’écart, pointages (+ / -) et FRAP',
  },
  {
    norme: 'Normes 11.3, 14.5, 15.1 & 15.2',
    intitule: 'Communication des résultats & suivi des actions',
    etapeEaudit: 'Synthèse des FRAP, Rapport provisoire, Clôture, Rapport final & Suivi',
    livrable: 'Rapports consolidés Word/PDF avec commentaires audités et plans d’action',
  },
];

export function LivrablesView({
  onSelectChapter,
  onOpenLightbox,
  onMarkCompleted,
  onToggleComplete,
  isCompleted,
  slideOpen,
  activeSlideIndex,
  onOpenSlide,
  onCloseSlide,
  onChangeSlide,
}: LivrablesViewProps) {
  const [moduleFilter, setModuleFilter] =
    useState<'Tous' | DeliverableScreenshot['module']>('Tous');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [validated, setValidated] = useState(isCompleted);

  const visibleShots = DELIVERABLE_SCREENSHOTS.filter(
    (s) => moduleFilter === 'Tous' || s.module === moduleFilter
  );

  const handleCopy = async (id: string, cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Ignore
    }
  };

  const slides: CourseSlideItem[] = [
    {
      id: 'livrables-galerie',
      title: `Galerie des captures réelles (${DELIVERABLE_SCREENSHOTS.length} livrables)`,
      subtitle: 'Cliquez sur une capture pour l’agrandir en haute définition et copier sa commande',
      content: (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-3">
            <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1">
              {MODULE_FILTERS.map((mod) => (
                <button
                  key={mod}
                  type="button"
                  onClick={() => setModuleFilter(mod)}
                  className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    moduleFilter === mod
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {mod}
                </button>
              ))}
            </div>
            <span className="px-2 text-xs font-medium text-slate-500 tabular-nums">
              {visibleShots.length} capture{visibleShots.length > 1 ? 's' : ''}
            </span>
          </div>

          <div className="space-y-5">
            {visibleShots.map((shot) => (
              <article
                key={shot.id}
                className="flex flex-col justify-between overflow-hidden rounded-xl border border-slate-200 bg-white"
              >
                <div>
                  <button
                    type="button"
                    onClick={() =>
                      onOpenLightbox({
                        title: shot.title,
                        subtitle: `${shot.module} · ${shot.phase} · ${shot.norme}`,
                        imagePath: shot.imagePath,
                        caption: shot.caption,
                        commandUsed: shot.commandUsed,
                      })
                    }
                    className="group relative block w-full overflow-hidden border-b border-slate-200 bg-white text-left"
                  >
                    <img
                      src={shot.imagePath}
                      alt={shot.title}
                      referrerPolicy="no-referrer"
                      className="max-h-80 w-full object-contain object-top transition-transform duration-200 group-hover:scale-[1.01]"
                    />
                    <span className="absolute right-3 bottom-3 inline-flex items-center gap-1 rounded-md bg-slate-900/85 px-2.5 py-1 text-[11px] font-medium text-white">
                      <Maximize2 className="h-3 w-3" />
                      <span>Agrandir</span>
                    </span>
                  </button>

                  <div className="space-y-2.5 p-5">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-semibold text-[#8B0000]">{shot.module}</span>
                      <span aria-hidden="true">·</span>
                      <span>{shot.phase}</span>
                      <span aria-hidden="true">·</span>
                      <span>{shot.norme}</span>
                    </div>

                    <h3 className="text-base font-bold text-slate-900">{shot.title}</h3>
                    <p className="text-xs leading-relaxed text-slate-600">{shot.caption}</p>

                    <ul className="space-y-1 border-t border-slate-100 pt-2.5">
                      {shot.whatToNotice.map((item, idx) => (
                        <li key={idx} className="flex items-start gap-2 text-xs text-slate-600">
                          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 border-t border-slate-100 bg-slate-50 px-5 py-3">
                  <code className="truncate font-mono text-[11px] text-slate-700">
                    {shot.commandUsed.split('\n')[0]}
                  </code>
                  <button
                    type="button"
                    onClick={() => handleCopy(shot.id, shot.commandUsed)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
                  >
                    {copiedId === shot.id ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-700" />
                        <span>Copié</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        <span>Copier</span>
                      </>
                    )}
                  </button>
                </div>
              </article>
            ))}
          </div>
        </div>
      ),
    },
    {
      id: 'livrables-cripp',
      title: 'Correspondance Normes CRIPP (IIA) & Validation',
      subtitle: 'Comment chaque étape E-audit répond aux exigences CRIPP et SYSCOHADA révisé',
      content: (
        <div className="space-y-5">
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="flex items-center gap-2.5 border-b border-slate-200 px-6 py-4">
              <ShieldCheck className="h-5 w-5 text-[#8B0000]" />
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Correspondance entre les Normes CRIPP (IIA) et les étapes E-audit
                </h3>
                <p className="text-xs text-slate-600">
                  Chaque livrable généré respecte la numérotation et les exigences des Normes
                  Internationales pour la Pratique Professionnelle de l’Audit Interne.
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="bg-[#8B0000] text-white">
                    <th className="px-4 py-3 font-semibold whitespace-nowrap">Norme CRIPP</th>
                    <th className="px-4 py-3 font-semibold">Exigence professionnelle</th>
                    <th className="px-4 py-3 font-semibold">Étape dans E-audit</th>
                    <th className="px-4 py-3 font-semibold">Livrable produit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {CRIPP_MAPPING.map((row) => (
                    <tr key={row.norme} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono font-semibold text-[#8B0000] whitespace-nowrap">
                        {row.norme}
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-900">{row.intitule}</td>
                      <td className="px-4 py-3 text-slate-700">{row.etapeEaudit}</td>
                      <td className="px-4 py-3 text-slate-600">{row.livrable}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex flex-col items-start gap-4 rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex items-start gap-3">
              <BookCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#8B0000]" />
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Fin du Manuel de Formation E-audit Pro 2.0
                </h3>
                <p className="text-xs text-slate-600">
                  Validez ce chapitre pour compléter votre parcours ou revenez au Sommaire général.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  onMarkCompleted('livrables');
                  setValidated(true);
                }}
                className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  validated
                    ? 'bg-emerald-700 text-white'
                    : 'bg-[#8B0000] text-white hover:bg-[#700000]'
                }`}
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>{validated ? 'Formation validée' : 'Valider la fin du manuel'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onCloseSlide();
                  onSelectChapter('sommaire');
                }}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                Retour au Sommaire
              </button>
            </div>
          </div>
        </div>
      ),
    },
  ];

  return (
    <>
      <CourseOverviewCard
        chapterId="livrables"
        previewImage="/assets/ressources/FRAP_D.png"
        previewAlt="Exemple de FRAP et livrables CRIPP E-audit"
        isCompleted={isCompleted}
        onToggleComplete={() => onToggleComplete('livrables')}
        onOpenCourse={(idx = 0) => onOpenSlide(idx)}
      />

      <CourseSlideWindow
        isOpen={slideOpen}
        chapterNumber="08"
        chapterTitle="Galerie des Captures Réelles, Livrables & Normes CRIPP"
        slides={slides}
        activeSlideIndex={activeSlideIndex}
        onChangeSlide={onChangeSlide}
        onClose={onCloseSlide}
        chapterId="livrables"
        isCompleted={isCompleted}
        onMarkCompleted={onMarkCompleted}
        nextChapterLabel="Retour au Sommaire"
        onGoNextChapter={() => onSelectChapter('sommaire')}
      />
    </>
  );
}
