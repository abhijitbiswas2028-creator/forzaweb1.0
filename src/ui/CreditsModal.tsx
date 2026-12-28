import { MANIFEST } from '../game/registry';
import { btn, panel } from './styles';

export function CreditsModal({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/80 p-4">
      <div className={`${panel} flex max-h-full w-full max-w-3xl flex-col`}>
        <div className="flex items-center justify-between border-b border-white/10 p-4">
          <h2 className="text-lg font-bold">Asset credits &amp; licences</h2>
          <button className={btn} onClick={onClose}>Close</button>
        </div>
        <div className="space-y-2 overflow-y-auto p-4 text-xs text-zinc-300">
          <p className="text-zinc-400">
            All assets were modified (rescaled, simplified, recompressed). Sketchfab models were obtained through the Objaverse research dataset. Vehicle names and badges are trademarks of their manufacturers; no endorsement is implied. Engine, ambience, and music audio are synthesized procedurally via Web Audio API.
          </p>
          {MANIFEST.filter((a) => a.kind !== 'lod').map((a) => (
            <p key={a.id}>
              <b className="text-white">{a.name}</b> — {a.creator} —{' '}
              <a className="underline" href={a.licenseUrl} target="_blank" rel="noreferrer">{a.license}</a> —{' '}
              <a className="break-all text-pink-300 underline" href={a.sourceUrl} target="_blank" rel="noreferrer">{a.sourceUrl}</a>
            </p>
          ))}
        </div>
      </div>
    </div>
  );
}
