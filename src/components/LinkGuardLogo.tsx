export function LinkGuardMark({ className = 'w-6 h-6' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect width="32" height="32" rx="8" className="fill-slate-900 dark:fill-blue-600" />
      <path
        d="M16 6.25L8.75 9.15V15.1C8.75 19.86 11.83 24.22 16 25.75C20.17 24.22 23.25 19.86 23.25 15.1V9.15L16 6.25Z"
        stroke="white"
        strokeWidth="1.75"
        strokeLinejoin="round"
        className="fill-blue-600/30 dark:fill-white/15"
      />
      <path
        d="M12.5 16.1L14.85 18.45L19.75 13.4"
        stroke="white"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
