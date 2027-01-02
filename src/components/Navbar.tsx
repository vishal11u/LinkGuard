import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import {
  AlertTriangle,
  ChevronDown,
  Clock,
  CreditCard,
  Crown,
  Loader2,
  LogIn,
  LogOut,
  Menu,
  Moon,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import { User } from 'firebase/auth';
import { PixelShieldMark } from './PixelAssets';

interface NavbarProps {
  protectionEnabled: boolean;
  darkMode: boolean;
  rulesCount: number;
  historyCount: number;
  user: User | null;
  hasProAccess?: boolean;
  managingBilling?: boolean;
  signingIn?: boolean;
  signingOut?: boolean;
  cloudLoading?: boolean;
  onOpenUpgrade?: () => void;
  onManageBilling?: () => void;
  onToggleTheme: () => void;
  onSignIn: () => void;
  onSignOut: () => void;
}

interface NavItem {
  to: string;
  label: string;
  description: string;
  icon: typeof Shield;
  end: boolean;
  badge?: number;
  accent?: 'default' | 'warning';
}

export function Navbar({
  protectionEnabled,
  darkMode,
  rulesCount,
  historyCount,
  user,
  hasProAccess = false,
  managingBilling = false,
  signingIn = false,
  signingOut = false,
  cloudLoading = false,
  onOpenUpgrade,
  onManageBilling,
  onToggleTheme,
  onSignIn,
  onSignOut,
}: NavbarProps) {
  const location = useLocation();
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);

  const navItems: NavItem[] = [
    {
      to: '/',
      label: 'Live Popup',
      description: 'Inspect URLs & preview extension',
      icon: Shield,
      end: true,
    },
    {
      to: '/scam-check',
      label: 'Scam Check',
      description: 'AI messages, QR radar & promo scripts',
      icon: Sparkles,
      end: false,
    },
    {
      to: '/rules',
      label: 'Rules',
      description: 'Allow/block lists & custom detectors',
      icon: SlidersHorizontal,
      end: false,
      badge: rulesCount > 0 ? rulesCount : undefined,
    },
    {
      to: '/history',
      label: 'History',
      description: 'Saved scans & event timeline',
      icon: Clock,
      end: false,
      badge: user && historyCount > 0 ? historyCount : undefined,
    },
    {
      to: '/warning',
      label: 'Warning',
      description: 'Blocked-site interstitial preview',
      icon: AlertTriangle,
      end: false,
      accent: 'warning',
    },
  ];

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 10);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    setMobileOpen(false);
    setAccountOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!mobileOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileOpen]);

  useEffect(() => {
    if (!accountOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAccountOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [accountOpen]);

  const firstName = user?.displayName?.trim().split(/\s+/)[0] || 'Account';
  const avatarInitial = (user?.displayName || user?.email || 'U').slice(0, 1).toUpperCase();
  const isFloatingHeader = scrolled && !mobileOpen;

  return (
    <>
      {/* Dimming backdrop behind open mobile drawer */}
      <div
        aria-hidden="true"
        onClick={() => setMobileOpen(false)}
        className={`lg:hidden fixed inset-0 z-40 bg-slate-950/55 backdrop-blur-[2px] transition-opacity duration-300 ease-out ${
          mobileOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      />

      <header
        className={`sticky top-0 transition-all duration-300 ${
          mobileOpen ? 'z-50 pt-0 px-0' : isFloatingHeader ? 'z-40 pt-2 px-3 sm:px-5' : 'z-40 pt-0 px-0'
        }`}
      >
        <div
          className={`relative mx-auto transition-all duration-300 backdrop-blur-xl ${
            isFloatingHeader
              ? 'max-w-[1200px] border border-slate-900/15 dark:border-sky-400/20 bg-white/88 dark:bg-[#0B1120]/88 shadow-[0_12px_36px_-12px_rgba(15,23,42,0.22)] dark:shadow-[0_14px_40px_-14px_rgba(14,165,233,0.28)]'
              : mobileOpen
              ? 'max-w-full border-b border-slate-900/10 dark:border-white/10 bg-white/98 dark:bg-[#080F1D]/98'
              : 'max-w-full border-b border-slate-900/10 dark:border-white/10 bg-white/82 dark:bg-[#080F1D]/82'
          }`}
        >
          <div className="max-w-[1200px] mx-auto px-3.5 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-4">
            {/* Left: Brand Lockup */}
            <Link
              to="/"
              className="group inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
            >
              <span className="relative flex items-center justify-center w-9 h-9 border border-slate-200/90 dark:border-white/10 bg-slate-50 dark:bg-slate-900/90 transition-all duration-200 group-hover:scale-105 group-hover:-rotate-3 group-hover:border-sky-400/70 group-hover:shadow-[0_0_20px_-4px_rgba(56,189,248,0.65)]">
                <PixelShieldMark size={22} />
                <span
                  aria-hidden="true"
                  className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 border-2 border-white dark:border-[#0B1120] transition-colors ${
                    protectionEnabled ? 'bg-emerald-500' : 'bg-slate-400'
                  }`}
                />
              </span>
              <span className="flex flex-col leading-none">
                <span className="text-[17px] font-extrabold tracking-tight text-slate-950 dark:text-white transition-colors group-hover:text-indigo-600 dark:group-hover:text-sky-300">
                  LinkGuard
                </span>
                <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400 mt-0.5">
                  {protectionEnabled ? 'Shield Active' : 'Paused'}
                </span>
              </span>
            </Link>

            {/* Center: Modern Elevated Nav Rail (Desktop) */}
            <nav
              aria-label="Primary navigation"
              className="hidden lg:flex items-center gap-1 p-1 border border-slate-200/80 dark:border-white/10 bg-slate-100/70 dark:bg-slate-900/65"
            >
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) =>
                      `lg-nav-link group relative inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-semibold whitespace-nowrap shrink-0 transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                        isActive
                          ? 'text-slate-950 dark:text-white bg-white dark:bg-slate-800/95 shadow-[0_1px_2px_rgba(15,23,42,0.08)] dark:shadow-[0_0_20px_-8px_rgba(56,189,248,0.55)] ring-1 ring-slate-900/8 dark:ring-sky-400/35'
                          : item.accent === 'warning'
                          ? 'text-slate-600 dark:text-slate-400 hover:text-amber-700 dark:hover:text-amber-300 hover:bg-white/75 dark:hover:bg-white/5'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white hover:bg-white/75 dark:hover:bg-white/5'
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <Icon
                          className={`w-3.5 h-3.5 shrink-0 transition-all duration-200 group-hover:scale-110 group-hover:-translate-y-[0.5px] ${
                            isActive
                              ? item.accent === 'warning'
                                ? 'text-amber-500 dark:text-amber-400'
                                : 'text-indigo-600 dark:text-sky-400'
                              : 'text-slate-400 dark:text-slate-500 group-hover:text-indigo-500 dark:group-hover:text-sky-400'
                          }`}
                        />
                        <span>{item.label}</span>
                        {typeof item.badge === 'number' && (
                          <span
                            className={`ml-0.5 px-1.5 py-[1px] font-mono text-[10px] font-bold tabular-nums leading-tight transition-colors ${
                              isActive
                                ? 'bg-indigo-600 text-white dark:bg-sky-400 dark:text-slate-950'
                                : 'bg-slate-200/90 text-slate-700 dark:bg-slate-800 dark:text-slate-300 group-hover:bg-indigo-100 group-hover:text-indigo-700 dark:group-hover:bg-sky-500/20 dark:group-hover:text-sky-300'
                            }`}
                          >
                            {item.badge}
                          </span>
                        )}
                        <span
                          aria-hidden="true"
                          className={`pointer-events-none absolute left-2 right-2 -bottom-[1px] h-[2px] bg-gradient-to-r transition-all duration-250 origin-center ${
                            item.accent === 'warning'
                              ? 'from-amber-400 via-orange-500 to-rose-500'
                              : 'from-sky-400 via-indigo-500 to-sky-400'
                          } ${
                            isActive
                              ? 'opacity-100 scale-x-100'
                              : 'opacity-0 scale-x-0 group-hover:opacity-60 group-hover:scale-x-100'
                          }`}
                        />
                      </>
                    )}
                  </NavLink>
                );
              })}
            </nav>

            {/* Right: Plan/Upgrade CTA, Account Menu, Theme Toggle & Mobile Menu Button */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {onOpenUpgrade && (
                <button
                  type="button"
                  disabled={hasProAccess && managingBilling}
                  onClick={hasProAccess && onManageBilling ? onManageBilling : onOpenUpgrade}
                  className={`hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 font-mono text-[10px] font-bold uppercase tracking-wider transition-all duration-200 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-65 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                    hasProAccess
                      ? 'border border-indigo-500/60 dark:border-sky-400/60 bg-indigo-50 dark:bg-sky-500/15 text-indigo-700 dark:text-sky-200 hover:bg-indigo-100 dark:hover:bg-sky-500/25'
                      : 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-[0_3px_12px_-4px_rgba(99,102,241,0.55)] hover:-translate-y-[1px]'
                  }`}
                >
                  {hasProAccess && managingBilling ? (
                    <Loader2 className="w-3 h-3 shrink-0 animate-spin" />
                  ) : (
                    <Crown className="w-3 h-3 shrink-0" />
                  )}
                  <span>{hasProAccess ? (managingBilling ? 'Opening...' : 'Pro') : 'Upgrade'}</span>
                </button>
              )}
              {user ? (
                <div ref={accountMenuRef} className="relative">
                  <button
                    type="button"
                    disabled={signingOut}
                    onClick={() => {
                      setMobileOpen(false);
                      setAccountOpen((prev) => !prev);
                    }}
                    aria-expanded={accountOpen}
                    aria-haspopup="menu"
                    className={`group inline-flex items-center gap-1.5 sm:gap-2 border px-2 py-1.5 transition-all duration-200 cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                      accountOpen
                        ? 'border-indigo-500 dark:border-sky-400 bg-white dark:bg-slate-800 shadow-[0_0_20px_-6px_rgba(99,102,241,0.5)]'
                        : 'border-slate-200 dark:border-white/12 bg-white/80 dark:bg-slate-900/75 hover:border-indigo-400 dark:hover:border-sky-400/60 hover:-translate-y-[1px]'
                    }`}
                  >
                    {signingOut ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin text-rose-500 shrink-0" />
                        <span className="hidden sm:inline font-mono text-[11px] font-bold uppercase tracking-wide text-slate-900 dark:text-slate-100">
                          Signing out...
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="relative shrink-0">
                          {user.photoURL ? (
                            <img
                              src={user.photoURL}
                              alt=""
                              className="w-6 h-6 object-cover border border-slate-300 dark:border-slate-700"
                              referrerPolicy="no-referrer"
                            />
                          ) : (
                            <span className="w-6 h-6 bg-indigo-600 dark:bg-sky-500 text-white dark:text-slate-950 font-mono text-[11px] font-bold flex items-center justify-center">
                              {avatarInitial}
                            </span>
                          )}
                          <span
                            aria-hidden="true"
                            className={`absolute -bottom-0.5 -right-0.5 w-2 h-2 border border-white dark:border-slate-900 ${
                              cloudLoading ? 'bg-sky-400 animate-pulse' : 'bg-emerald-500'
                            }`}
                          />
                        </span>
                        <span className="hidden sm:inline font-mono text-[11px] font-bold uppercase tracking-wide text-slate-900 dark:text-slate-100 max-w-[96px] truncate">
                          {firstName}
                        </span>
                        <ChevronDown
                          className={`w-3.5 h-3.5 text-slate-500 dark:text-slate-400 transition-transform duration-200 ${
                            accountOpen ? 'rotate-180 text-indigo-600 dark:text-sky-400' : 'group-hover:text-slate-900 dark:group-hover:text-white'
                          }`}
                        />
                      </>
                    )}
                  </button>

                  {accountOpen && (
                    <div
                      role="menu"
                      className="lg-nav-dropdown absolute right-0 mt-2 w-60 border border-slate-900/15 dark:border-sky-400/25 bg-white/95 dark:bg-[#0F172A]/95 backdrop-blur-xl shadow-[0_20px_48px_-14px_rgba(15,23,42,0.28)] dark:shadow-[0_20px_48px_-14px_rgba(0,0,0,0.65)] divide-y divide-slate-200 dark:divide-slate-800 z-50"
                    >
                      <div className="px-3.5 py-3 space-y-0.5">
                        <div className="text-xs font-extrabold text-slate-950 dark:text-white truncate">
                          {user.displayName || firstName}
                        </div>
                        <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400 truncate">
                          {user.email}
                        </div>
                        <div className="pt-1.5 flex items-center gap-2 font-mono text-[10px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                          {cloudLoading ? (
                            <span className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400 uppercase">
                              <Loader2 className="w-2.5 h-2.5 animate-spin" />
                              Syncing...
                            </span>
                          ) : (
                            <span className="text-emerald-600 dark:text-emerald-400 uppercase">Synced</span>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>{rulesCount} rules</span>
                          <span aria-hidden="true">·</span>
                          <span>{historyCount} scans</span>
                        </div>
                      </div>
                      <div className="p-1.5 space-y-0.5">
                        {onOpenUpgrade && (
                          <button
                            type="button"
                            role="menuitem"
                            disabled={hasProAccess && managingBilling}
                            onClick={() => {
                              setAccountOpen(false);
                              if (hasProAccess && onManageBilling) onManageBilling();
                              else onOpenUpgrade();
                            }}
                            className="w-full flex items-center gap-2 px-2.5 py-2 text-xs font-bold text-indigo-700 dark:text-sky-300 hover:bg-indigo-50 dark:hover:bg-sky-500/10 disabled:opacity-60 disabled:cursor-not-allowed transition-colors cursor-pointer"
                          >
                            {hasProAccess && managingBilling ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : hasProAccess ? (
                              <CreditCard className="w-3.5 h-3.5" />
                            ) : (
                              <Crown className="w-3.5 h-3.5" />
                            )}
                            {hasProAccess
                              ? managingBilling
                                ? 'Opening Billing Portal...'
                                : 'Manage Pro Billing'
                              : 'Upgrade to Pro AI'}
                          </button>
                        )}
                        <Link
                          to="/rules"
                          role="menuitem"
                          className="flex items-center gap-2 px-2.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-600 dark:text-sky-400" />
                          Manage Custom Rules
                        </Link>
                        <Link
                          to="/history"
                          role="menuitem"
                          className="flex items-center gap-2 px-2.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                        >
                          <Clock className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                          View Scan History
                        </Link>
                        <button
                          type="button"
                          role="menuitem"
                          disabled={signingOut}
                          onClick={() => {
                            setAccountOpen(false);
                            onSignOut();
                          }}
                          className="w-full flex items-center gap-2 px-2.5 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-60 disabled:cursor-not-allowed transition-colors cursor-pointer"
                        >
                          {signingOut ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <LogOut className="w-3.5 h-3.5" />
                          )}
                          {signingOut ? 'Signing out...' : 'Sign Out'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  disabled={signingIn}
                  onClick={onSignIn}
                  className="lg-btn-shine group inline-flex items-center gap-1.5 bg-gradient-to-r from-indigo-600 to-sky-500 hover:from-indigo-500 hover:to-sky-400 px-3 sm:px-3.5 py-2 font-mono text-[11px] font-bold uppercase tracking-wide text-white shadow-[0_4px_16px_-4px_rgba(99,102,241,0.55)] hover:-translate-y-[1px] active:scale-[0.98] disabled:opacity-70 disabled:cursor-not-allowed transition-all duration-200 whitespace-nowrap shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                >
                  {signingIn ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <LogIn className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
                  )}
                  <span>{signingIn ? 'Signing in...' : 'Sign In'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={onToggleTheme}
                aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
                title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
                className="group inline-flex items-center justify-center gap-1.5 h-9 px-2.5 sm:px-3 border border-slate-200 dark:border-sky-400/35 bg-white/80 dark:bg-sky-400/12 text-slate-800 dark:text-sky-200 hover:border-slate-950 dark:hover:border-sky-300 hover:bg-slate-950 hover:text-white dark:hover:bg-sky-400 dark:hover:text-slate-950 hover:-translate-y-[1px] hover:shadow-[0_4px_16px_-6px_rgba(56,189,248,0.65)] active:scale-[0.96] transition-all duration-200 font-mono text-[11px] font-bold uppercase cursor-pointer whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
              >
                <span
                  key={darkMode ? 'sun' : 'moon'}
                  className="inline-flex lg-pop transition-transform duration-300 group-hover:rotate-45"
                >
                  {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                </span>
                <span className="hidden xl:inline">{darkMode ? 'Light' : 'Dark'}</span>
              </button>

              {/* Mobile / Tablet Hamburger Toggle */}
              <button
                type="button"
                onClick={() => {
                  setAccountOpen(false);
                  setMobileOpen((prev) => !prev);
                }}
                aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
                aria-expanded={mobileOpen}
                aria-controls="mobile-nav-drawer"
                className={`lg:hidden relative inline-flex items-center justify-center w-9 h-9 border transition-all duration-200 cursor-pointer shrink-0 active:scale-[0.94] focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                  mobileOpen
                    ? 'border-indigo-500/70 dark:border-sky-400/60 bg-indigo-50 dark:bg-sky-500/15 text-indigo-700 dark:text-sky-200'
                    : 'border-slate-200 dark:border-white/15 bg-white/80 dark:bg-slate-900/80 text-slate-900 dark:text-slate-100 hover:border-indigo-500 dark:hover:border-sky-400'
                }`}
              >
                <Menu
                  className={`absolute w-4 h-4 transition-all duration-250 ease-out ${
                    mobileOpen ? 'opacity-0 rotate-90 scale-75' : 'opacity-100 rotate-0 scale-100'
                  }`}
                />
                <X
                  className={`absolute w-4 h-4 transition-all duration-250 ease-out ${
                    mobileOpen ? 'opacity-100 rotate-0 scale-100' : 'opacity-0 -rotate-90 scale-75'
                  }`}
                />
              </button>
            </div>
          </div>

          {/* Subtle luminous bottom hairline */}
          <div aria-hidden="true" className="lg-nav-hairline h-[1px] w-full" />

          {/* Smooth Overlay Drawer (Tablet & Mobile) — never pushes page content */}
          <div
            id="mobile-nav-drawer"
            aria-hidden={!mobileOpen}
            className={`lg:hidden absolute left-0 right-0 top-full grid transition-[grid-template-rows,opacity,transform] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] origin-top ${
              mobileOpen
                ? 'grid-rows-[1fr] opacity-100 translate-y-0 pointer-events-auto visible'
                : 'grid-rows-[0fr] opacity-0 -translate-y-2 pointer-events-none invisible'
            }`}
          >
            <div className="overflow-hidden">
              <nav
                aria-label="Mobile navigation"
                className="max-h-[calc(100dvh-4.25rem)] overflow-y-auto overscroll-contain border-b border-slate-900/15 dark:border-sky-400/20 bg-white/98 dark:bg-[#080F1D]/98 backdrop-blur-xl shadow-[0_24px_48px_-14px_rgba(2,6,23,0.45)] dark:shadow-[0_28px_56px_-12px_rgba(0,0,0,0.78)] px-3.5 sm:px-5 py-3.5 space-y-1.5"
              >
                {navItems.map((item, idx) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.end}
                      tabIndex={mobileOpen ? undefined : -1}
                      onClick={() => setMobileOpen(false)}
                      style={{
                        transitionDelay: mobileOpen ? `${idx * 35 + 40}ms` : '0ms',
                      }}
                      className={({ isActive }) =>
                        `flex items-center justify-between gap-3 px-3 py-2.5 border transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                          mobileOpen ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-2'
                        } ${
                          isActive
                            ? item.accent === 'warning'
                              ? 'border-amber-500/60 dark:border-amber-400/50 bg-amber-50/80 dark:bg-amber-500/10 text-slate-950 dark:text-white'
                              : 'border-indigo-500/60 dark:border-sky-400/50 bg-indigo-50/85 dark:bg-sky-500/12 text-slate-950 dark:text-white'
                            : 'border-transparent hover:border-slate-200 dark:hover:border-white/10 hover:bg-slate-50 dark:hover:bg-white/5 text-slate-700 dark:text-slate-300'
                        }`
                      }
                    >
                      {({ isActive }) => (
                        <>
                          <div className="flex items-center gap-3 min-w-0">
                            <span
                              className={`flex items-center justify-center w-9 h-9 border shrink-0 transition-colors ${
                                isActive
                                  ? item.accent === 'warning'
                                    ? 'border-amber-500 bg-amber-500 text-slate-950'
                                    : 'border-indigo-500 bg-indigo-600 text-white dark:border-sky-400 dark:bg-sky-400 dark:text-slate-950'
                                  : 'border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-slate-900/90 text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              <Icon className="w-4 h-4" />
                            </span>
                            <div className="min-w-0 leading-tight">
                              <div className="text-sm font-bold truncate">{item.label}</div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                {item.description}
                              </div>
                            </div>
                          </div>
                          {typeof item.badge === 'number' && (
                            <span
                              className={`px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums shrink-0 ${
                                isActive
                                  ? 'bg-indigo-600 text-white dark:bg-sky-400 dark:text-slate-950'
                                  : 'bg-slate-200/90 dark:bg-slate-800 text-slate-800 dark:text-slate-200'
                              }`}
                            >
                              {item.badge}
                            </span>
                          )}
                        </>
                      )}
                    </NavLink>
                  );
                })}
                {onOpenUpgrade && (
                  <button
                    type="button"
                    tabIndex={mobileOpen ? undefined : -1}
                    disabled={hasProAccess && managingBilling}
                    onClick={() => {
                      setMobileOpen(false);
                      if (hasProAccess && onManageBilling) onManageBilling();
                      else onOpenUpgrade();
                    }}
                    className={`w-full mt-2 flex items-center justify-center gap-2 px-3 py-2.5 font-mono text-[11px] font-bold uppercase tracking-wider transition-all duration-200 disabled:opacity-65 disabled:cursor-not-allowed cursor-pointer ${
                      hasProAccess
                        ? 'border border-indigo-500/60 dark:border-sky-400/60 bg-indigo-50 dark:bg-sky-500/15 text-indigo-700 dark:text-sky-200'
                        : 'bg-indigo-600 hover:bg-indigo-500 text-white'
                    }`}
                  >
                    {hasProAccess && managingBilling ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : hasProAccess ? (
                      <CreditCard className="w-3.5 h-3.5" />
                    ) : (
                      <Crown className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {hasProAccess
                        ? managingBilling
                          ? 'Opening Billing Portal...'
                          : 'Manage Pro Subscription'
                        : 'Upgrade to LinkGuard Pro'}
                    </span>
                  </button>
                )}
              </nav>
            </div>
          </div>
        </div>
      </header>
    </>
  );
}
