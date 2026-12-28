import type { DiagnosticsSnapshot } from '../game/types';

export function DiagnosticsOverlay({ data }: { data: DiagnosticsSnapshot }) {
  return (
    <div className="pointer-events-none fixed left-3 bottom-3 z-50 rounded-lg border border-cyan-500/40 bg-black/80 p-2.5 font-mono text-[10px] leading-relaxed text-cyan-200">
      <div className="font-bold text-cyan-400">DEV DIAGNOSTICS (F3 to hide)</div>
      <div>FPS: {data.fps} ({data.frameMs} ms) · DPR: {data.pixelRatio}</div>
      <div>Renderer: {data.backend.toUpperCase()} (WebGPU: {data.webgpuAvailable ? 'YES' : 'NO'})</div>
      <div>Draw Calls: {data.calls} · Tris: {data.triangles.toLocaleString()}</div>
      <div>Chunks: {data.activeChunks}/{data.totalChunks} · Inst: {data.instances}</div>
      <div>Physics: {data.physicsMs} ms · AI: {data.aiMs} ms · Bodies: {data.rapierBodies}</div>
      <div>Cache: {data.cachedModels} · Failed: {data.failedAssets}{data.memoryMb !== null ? ` · Heap: ${data.memoryMb} MB` : ''}</div>
    </div>
  );
}
