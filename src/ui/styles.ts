export const panel = 'rounded-2xl border border-white/12 bg-black/68 backdrop-blur-md shadow-2xl';
export const btn = 'cursor-pointer rounded-lg border border-white/15 bg-white/8 px-3 py-1.5 text-xs font-semibold uppercase tracking-wider transition hover:bg-white/18 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400 disabled:cursor-not-allowed disabled:opacity-40';
export const btnPrimary = 'cursor-pointer rounded-lg bg-gradient-to-r from-pink-600 to-amber-500 px-4 py-2 text-xs font-bold uppercase tracking-wider text-white shadow-lg transition hover:brightness-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-300 disabled:cursor-not-allowed disabled:opacity-40';
export const fmtTime = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`;
export const fmtCr = (n: number) => `${n.toLocaleString()} CR`;
