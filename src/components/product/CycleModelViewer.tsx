import { createElement, useEffect, useState } from "react";

interface CycleModelViewerProps {
  modelUrl: string;
  poster?: string;
  productName: string;
}

const CycleModelViewer = ({ modelUrl, poster, productName }: CycleModelViewerProps) => {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    import("@google/model-viewer")
      .then(() => {
        if (!cancelled) setReady(true);
      })
      .catch((err) => {
        console.error("Failed to load @google/model-viewer:", err);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="relative h-full w-full select-none bg-white">
      {ready ? (
        createElement("model-viewer", {
          src: modelUrl,
          poster,
          alt: `${productName} 3D model`,
          "camera-controls": true,
          "auto-rotate": true,
          "camera-orbit": "auto auto 130%",
          "shadow-intensity": "1",
          "interaction-prompt": "none",
          "touch-action": "pan-y",
          loading: "eager",
          className: "h-full w-full block cursor-grab active:cursor-grabbing",
          style: { width: "100%", height: "100%", outline: "none", backgroundColor: "#ffffff" },
        })
      ) : (
        <div className="flex h-full w-full items-center justify-center text-xs font-heading font-bold uppercase tracking-widest text-[#6b7280]">
          Loading 3D view...
        </div>
      )}
    </div>
  );
};

export default CycleModelViewer;
