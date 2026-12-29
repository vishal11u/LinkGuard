import { Link, useLocation } from 'react-router-dom';
import { ArrowLeft, Home, Search, ShieldAlert, Sparkles } from 'lucide-react';
import { PixelAccentStrip } from './PixelAssets';
import { handleSpotlightMove } from '../utils/spotlight';

export function NotFoundView() {
  const location = useLocation();

  return (
    <section
      onPointerMove={handleSpotlightMove}
      className="lg-spotlight border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] shadow-[6px_6px_0px_#0F172A] dark:shadow-[6px_6px_0px_#0EA5E9] overflow-hidden"
    >
      <div className="p-8 sm:p-12 bg-gradient-to-br from-white via-sky-50/40 to-indigo-50/50 dark:from-[#0F172A] dark:via-slate-900 dark:to-indigo-950/35 flex flex-col items-center text-center gap-6">
        {/* Badge */}
        <div className="lg-pop inline-flex items-center gap-2 border border-amber-300 bg-amber-100 text-amber-950 dark:bg-amber-500/20 dark:text-amber-200 dark:border-amber-500/40 px-3 py-1 font-mono text-[11px] font-bold uppercase tracking-wider">
          <ShieldAlert className="w-3.5 h-3.5" />
          Route Not Found
        </div>

        {/* Bold 404 Display */}
        <div className="space-y-2">
          <div
            className="lg-pop font-mono text-7xl sm:text-8xl font-extrabold tracking-tighter leading-none text-slate-950 dark:text-white select-none"
            aria-label="Error 404"
          >
            4<span className="text-indigo-600 dark:text-sky-400">0</span>4
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-950 dark:text-white">
            This page doesn&rsquo;t exist
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto leading-relaxed">
            The route{' '}
            <span className="font-mono text-xs font-bold bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 px-1.5 py-0.5 break-all">
              {location.pathname}
            </span>{' '}
            could not be found. It may have been mistyped, moved, or removed.
          </p>
        </div>

        {/* Primary Action: Go Home */}
        <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
          <Link
            to="/"
            className="lg-pressable lg-btn-shine inline-flex items-center gap-2 border border-slate-950 dark:border-sky-400 bg-slate-950 dark:bg-sky-500 hover:bg-indigo-600 dark:hover:bg-sky-400 text-white dark:text-slate-950 px-6 py-3 font-mono text-xs font-bold uppercase tracking-wider shadow-[3px_3px_0px_#6366F1]"
          >
            <Home className="w-4 h-4" />
            Go Home
          </Link>
          <button
            type="button"
            onClick={() => window.history.back()}
            className="lg-pressable inline-flex items-center gap-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-slate-950 dark:hover:border-sky-400 text-slate-800 dark:text-slate-100 px-5 py-3 font-mono text-xs font-bold uppercase tracking-wider cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Go Back
          </button>
        </div>

        {/* Quick Recovery Links */}
        <div className="w-full max-w-lg border-t border-slate-200 dark:border-slate-800 pt-5 mt-2">
          <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3">
            Or jump to a valid page
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 font-mono text-[11px] font-bold uppercase">
            <Link
              to="/scam-check"
              className="lg-pressable inline-flex items-center gap-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 hover:border-indigo-600 hover:text-indigo-600 dark:hover:text-sky-400"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Scam Check
            </Link>
            <Link
              to="/rules"
              className="lg-pressable inline-flex items-center gap-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 hover:border-indigo-600 hover:text-indigo-600 dark:hover:text-sky-400"
            >
              <Search className="w-3.5 h-3.5" />
              Domain Rules
            </Link>
            <Link
              to="/how-to-use"
              className="lg-pressable inline-flex items-center gap-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 hover:border-indigo-600 hover:text-indigo-600 dark:hover:text-sky-400"
            >
              How to Use
            </Link>
          </div>
        </div>
      </div>
      <PixelAccentStrip height={8} animated />
    </section>
  );
}
