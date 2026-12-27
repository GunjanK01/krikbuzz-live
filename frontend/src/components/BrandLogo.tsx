export function BrandLogo() {
  return (
    <h1 className="flex min-w-0 items-center gap-2 text-[1.12rem] font-extrabold tracking-tight sm:text-xl">
      <svg aria-hidden="true" viewBox="0 0 32 32" className="size-8 shrink-0 text-lime-live" fill="none">
        <circle cx="16" cy="16" r="13" stroke="currentColor" strokeWidth="2" />
        <path d="M6.8 24.6c2.1-4.1 4.5-7.5 7.6-10.4 3-2.9 6.6-5.1 10.6-7.4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        <path d="m11 23 2 1m.7-5 2 1.5m1.1-4.7 1.8 1.7m1-4.3 1.4 1.8" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      </svg>
      <span>Krikbuzz</span>
      <span className="rounded bg-lime-live px-1.5 py-0.5 text-[0.59rem] font-black tracking-[0.12em] text-canvas">LIVE</span>
    </h1>
  );
}
