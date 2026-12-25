import { useEffect } from "react";
import { IconClose } from "../components/Icons";
import { RichText } from "../components/RichText";
import { useBlueprintStore } from "../store/useBlueprintStore";

export function WalkthroughBar() {
  const doc = useBlueprintStore((s) => s.document);
  const graphStack = useBlueprintStore((s) => s.graphStack);
  const activeWalkthroughId = useBlueprintStore((s) => s.activeWalkthroughId);
  const stepIndex = useBlueprintStore((s) => s.walkthroughStepIndex);
  const playing = useBlueprintStore((s) => s.walkthroughPlaying);
  const startWalkthrough = useBlueprintStore((s) => s.startWalkthrough);
  const stopWalkthrough = useBlueprintStore((s) => s.stopWalkthrough);
  const setStep = useBlueprintStore((s) => s.setWalkthroughStep);
  const nextStep = useBlueprintStore((s) => s.nextWalkthroughStep);
  const prevStep = useBlueprintStore((s) => s.prevWalkthroughStep);
  const togglePlaying = useBlueprintStore((s) => s.toggleWalkthroughPlaying);

  const currentGraphId = graphStack[graphStack.length - 1];
  const currentGraph = doc && currentGraphId ? doc.graphs[currentGraphId] : null;
  const walkthroughs = currentGraph?.walkthroughs ?? [];
  const activeWt = walkthroughs.find((w) => w.id === activeWalkthroughId) ?? null;

  // Auto-play timer
  useEffect(() => {
    if (!activeWt || !playing) return;
    const timer = window.setInterval(() => {
      nextStep();
    }, 2400);
    return () => window.clearInterval(timer);
  }, [activeWt, playing, nextStep]);

  // Keyboard shortcuts: Left / Right / Escape
  useEffect(() => {
    if (!activeWt) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "ArrowRight") {
        e.preventDefault();
        nextStep();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        prevStep();
      } else if (e.key === "Escape") {
        e.preventDefault();
        stopWalkthrough();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeWt, nextStep, prevStep, stopWalkthrough]);

  if (!activeWt || activeWt.steps.length === 0) return null;

  const step = activeWt.steps[stepIndex] ?? activeWt.steps[0];
  const stepNode = currentGraph?.nodes.find((n) => n.id === step.nodeId);
  const stateEntries = step.state ? Object.entries(step.state) : [];

  return (
    <section className="wt-bar" aria-label="单步模拟演示">
      <div className="wt-row-top">
        <div className="wt-left">
          <span className="wt-tag">WALKTHROUGH</span>
          {walkthroughs.length > 1 ? (
            <select
              className="wt-select"
              value={activeWt.id}
              onChange={(e) => startWalkthrough(e.target.value)}
            >
              {walkthroughs.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.title}
                </option>
              ))}
            </select>
          ) : (
            <span className="wt-title">{activeWt.title}</span>
          )}
          <span className="wt-step-count">
            {stepIndex + 1} / {activeWt.steps.length}
          </span>
        </div>

        <div className="wt-dots" role="tablist" aria-label="步骤进度">
          {activeWt.steps.map((s, idx) => (
            <button
              key={`${idx}:${s.nodeId}`}
              type="button"
              role="tab"
              aria-selected={idx === stepIndex}
              className={`wt-dot${idx === stepIndex ? " active" : ""}${idx < stepIndex ? " done" : ""}`}
              title={`第 ${idx + 1} 步：${s.nodeId}`}
              onClick={() => setStep(idx)}
            />
          ))}
        </div>

        <div className="wt-actions">
          <button
            type="button"
            className="btn-action-ghost"
            onClick={prevStep}
            disabled={stepIndex <= 0}
          >
            ← 上一步
          </button>
          <button
            type="button"
            className="btn-action-cta"
            onClick={togglePlaying}
          >
            {playing ? "⏸ 暂停" : "▶ 自动播放"}
          </button>
          <button
            type="button"
            className="btn-action-ghost"
            onClick={nextStep}
            disabled={stepIndex >= activeWt.steps.length - 1}
          >
            下一步 →
          </button>
          <button
            type="button"
            className="btn-action-ghost"
            style={{ width: 30, padding: 0 }}
            onClick={stopWalkthrough}
            title="退出演示 (Esc)"
          >
            <IconClose />
          </button>
        </div>
      </div>

      <div className="wt-row-body">
        <div className="wt-text">
          {stepNode && <span className="wt-node-badge">{stepNode.name}</span>}
          <RichText text={step.text} nodeId={step.nodeId} />
        </div>
        {stateEntries.length > 0 && (
          <div className="wt-state-board" aria-label="实时状态看板">
            {stateEntries.map(([k, v]) => (
              <span key={k} className="wt-state-chip">
                <span>{k}</span>
                <b>{v}</b>
              </span>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
