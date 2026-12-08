export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <div className="relative hidden overflow-hidden bg-ink lg:block">
        <svg className="absolute inset-0 h-full w-full opacity-[0.18]" aria-hidden>
          <defs>
            <pattern id="grid" width="32" height="32" patternUnits="userSpaceOnUse"><path d="M32 0H0V32" fill="none" stroke="#f7f5f1" strokeWidth="0.5" /></pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#grid)" />
          <g fill="none" stroke="#c9a876" strokeWidth="3">
            <path d="M120 160h440v320H120z" /><path d="M360 160v200" /><path d="M360 400v80" /><path d="M120 330h140" /><path d="M300 330h60" />
          </g>
        </svg>
        <div className="relative flex h-full flex-col justify-between p-12 text-paper">
          <div className="font-display text-3xl">Renoviz</div>
          <div>
            <p className="font-display text-5xl leading-[1.05]">Turn renovation blueprints into spaces your clients can walk through.</p>
            <p className="mt-6 max-w-md text-sm text-[#cfc8bc]">Blueprints, 3D models, revisions and client presentations, connected in one studio.</p>
          </div>
        </div>
      </div>
      <div className="flex items-center justify-center p-6">{children}</div>
    </div>
  );
}
