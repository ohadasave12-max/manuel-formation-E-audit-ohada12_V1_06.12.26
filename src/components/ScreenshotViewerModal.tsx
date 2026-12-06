import { useEffect } from 'react';
import { X, Copy, Check } from 'lucide-react';
import { useState } from 'react';

export interface LightboxAsset {
  title: string;
  subtitle?: string;
  imagePath: string;
  caption?: string;
  commandUsed?: string;
}

interface ScreenshotViewerModalProps {
  asset: LightboxAsset | null;
  onClose: () => void;
}

export function ScreenshotViewerModal({ asset, onClose }: ScreenshotViewerModalProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!asset) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [asset, onClose]);

  if (!asset) return null;

  const handleCopy = async () => {
    if (!asset.commandUsed) return;
    try {
      await navigator.clipboard.writeText(asset.commandUsed);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback ignored if clipboard unavailable
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={asset.title}
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div className="min-w-0">
            <h3 className="truncate text-lg font-semibold text-slate-900">{asset.title}</h3>
            {asset.subtitle && (
              <p className="mt-0.5 truncate text-xs text-slate-500">{asset.subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8B0000]"
            aria-label="Fermer l’aperçu"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto bg-slate-50 p-6">
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <img
              src={asset.imagePath}
              alt={asset.title}
              referrerPolicy="no-referrer"
              className="mx-auto max-h-[60vh] w-full object-contain"
            />
          </div>

          {asset.caption && (
            <p className="mt-4 text-sm leading-relaxed text-slate-700">{asset.caption}</p>
          )}

          {asset.commandUsed && (
            <div className="mt-4 rounded-lg border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between gap-4">
                <span className="text-xs font-semibold text-slate-700">
                  Commande associée dans E-audit
                </span>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-700" />
                      <span>Copié</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copier la commande</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="mt-2 overflow-x-auto rounded-md bg-slate-900 p-3 font-mono text-xs leading-relaxed text-slate-100">
                {asset.commandUsed}
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
