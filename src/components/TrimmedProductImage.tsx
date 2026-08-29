import { useEffect, useState, useRef } from "react";

interface TrimmedProductImageProps {
  src: string;
  alt: string;
  className?: string;
  style?: React.CSSProperties;
  zoomOnDoubleClick?: boolean;
}

const ALPHA_THRESHOLD = 10;
const RGB_THRESHOLD = 253;

const isBackgroundPixel = (r: number, g: number, b: number, a: number) =>
  a <= ALPHA_THRESHOLD || (r >= RGB_THRESHOLD && g >= RGB_THRESHOLD && b >= RGB_THRESHOLD);

const TrimmedProductImage = ({
  src,
  alt,
  className,
  style,
  zoomOnDoubleClick = false,
}: TrimmedProductImageProps) => {
  const [displaySrc, setDisplaySrc] = useState(src);
  const [hasError, setHasError] = useState(false);

  // Zoom & Drag State
  const [isZoomed, setIsZoomed] = useState(false);
  const [zoomOrigin, setZoomOrigin] = useState({ x: 50, y: 50 });
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [isDraggingState, setIsDraggingState] = useState(false);

  const dragStartRef = useRef({ x: 0, y: 0 });
  const isDraggingRef = useRef(false);
  const lastTapRef = useRef(0);

  useEffect(() => {
    let isMounted = true;
    let objectUrlToRevoke: string | null = null;

    setDisplaySrc(src);
    setHasError(false);
    setIsZoomed(false);
    setDragOffset({ x: 0, y: 0 });

    if (!src || typeof src !== "string") return;

    // If it's a data URL or local URL or external URL, attempt trimming gracefully
    const image = new Image();
    // Don't set crossOrigin for data URLs to avoid canvas taint false-positives
    if (!src.startsWith("data:")) {
      image.crossOrigin = "anonymous";
    }

    image.onload = () => {
      try {
        const width = image.naturalWidth;
        const height = image.naturalHeight;

        if (!width || !height) {
          return;
        }

        const sourceCanvas = document.createElement("canvas");
        sourceCanvas.width = width;
        sourceCanvas.height = height;

        const sourceContext = sourceCanvas.getContext("2d", { willReadFrequently: true });
        if (!sourceContext) {
          return;
        }

        sourceContext.drawImage(image, 0, 0);
        const { data } = sourceContext.getImageData(0, 0, width, height);

        let top = height;
        let left = width;
        let right = -1;
        let bottom = -1;

        for (let y = 0; y < height; y += 1) {
          for (let x = 0; x < width; x += 1) {
            const offset = (y * width + x) * 4;
            const r = data[offset];
            const g = data[offset + 1];
            const b = data[offset + 2];
            const a = data[offset + 3];

            if (isBackgroundPixel(r, g, b, a)) {
              continue;
            }

            if (x < left) left = x;
            if (x > right) right = x;
            if (y < top) top = y;
            if (y > bottom) bottom = y;
          }
        }

        if (right < left || bottom < top) {
          return;
        }

        const paddingX = Math.max(4, Math.round((right - left + 1) * 0.02));
        const paddingY = Math.max(4, Math.round((bottom - top + 1) * 0.02));
        const cropLeft = Math.max(0, left - paddingX);
        const cropTop = Math.max(0, top - paddingY);
        const cropRight = Math.min(width, right + paddingX + 1);
        const cropBottom = Math.min(height, bottom + paddingY + 1);
        const cropWidth = cropRight - cropLeft;
        const cropHeight = cropBottom - cropTop;

        if (cropWidth <= 0 || cropHeight <= 0) {
          return;
        }

        const trimmedCanvas = document.createElement("canvas");
        trimmedCanvas.width = cropWidth;
        trimmedCanvas.height = cropHeight;

        const trimmedContext = trimmedCanvas.getContext("2d");
        if (!trimmedContext) {
          return;
        }

        trimmedContext.drawImage(
          image,
          cropLeft,
          cropTop,
          cropWidth,
          cropHeight,
          0,
          0,
          cropWidth,
          cropHeight
        );

        const trimmedDataUrl = trimmedCanvas.toDataURL("image/png");

        if (!isMounted) {
          return;
        }

        objectUrlToRevoke = trimmedDataUrl.startsWith("blob:") ? trimmedDataUrl : null;
        setDisplaySrc(trimmedDataUrl);
      } catch {
        // Fallback silently to original src on any CORS or canvas restriction
        if (isMounted) {
          setDisplaySrc(src);
        }
      }
    };

    image.onerror = () => {
      if (isMounted) {
        setDisplaySrc(src);
      }
    };

    image.src = src;

    return () => {
      isMounted = false;
      if (objectUrlToRevoke) {
        URL.revokeObjectURL(objectUrlToRevoke);
      }
    };
  }, [src]);

  const handleDoubleSelect = (
    e: React.MouseEvent<HTMLDivElement> | React.TouchEvent<HTMLDivElement>
  ) => {
    if (!zoomOnDoubleClick) return;
    e.preventDefault();
    if (isZoomed) {
      setIsZoomed(false);
      setDragOffset({ x: 0, y: 0 });
    } else {
      const rect = e.currentTarget.getBoundingClientRect();
      let clientX = 0;
      let clientY = 0;
      if ("clientX" in e) {
        clientX = e.clientX;
      } else if (e.touches && e.touches.length > 0) {
        clientX = e.touches[0].clientX;
      } else if (e.changedTouches && e.changedTouches.length > 0) {
        clientX = e.changedTouches[0].clientX;
      } else {
        clientX = rect.left + rect.width / 2;
      }

      if ("clientY" in e) {
        clientY = e.clientY;
      } else if (e.touches && e.touches.length > 0) {
        clientY = e.touches[0].clientY;
      } else if (e.changedTouches && e.changedTouches.length > 0) {
        clientY = e.changedTouches[0].clientY;
      } else {
        clientY = rect.top + rect.height / 2;
      }

      const x = ((clientX - rect.left) / rect.width) * 100;
      const y = ((clientY - rect.top) / rect.height) * 100;

      setZoomOrigin({ x, y });
      setIsZoomed(true);
      setDragOffset({ x: 0, y: 0 });
    }
  };

  const startDrag = (clientX: number, clientY: number) => {
    if (!isZoomed || !zoomOnDoubleClick) return;
    isDraggingRef.current = true;
    setIsDraggingState(true);
    dragStartRef.current = {
      x: clientX - dragOffset.x,
      y: clientY - dragOffset.y,
    };
  };

  const moveDrag = (clientX: number, clientY: number) => {
    if (!isDraggingRef.current || !zoomOnDoubleClick) return;
    const newX = clientX - dragStartRef.current.x;
    const newY = clientY - dragStartRef.current.y;
    setDragOffset({ x: newX, y: newY });
  };

  const endDrag = () => {
    isDraggingRef.current = false;
    setIsDraggingState(false);
  };

  if (hasError || !displaySrc) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center text-[#ccc]">
        <span className="text-[12px] font-heading font-black uppercase tracking-widest text-[#999] opacity-50">
          Image Not Available
        </span>
      </div>
    );
  }

  return (
    <div
      className={`relative w-full h-full overflow-hidden flex items-center justify-center ${
        zoomOnDoubleClick ? (isZoomed ? "cursor-grab" : "cursor-zoom-in") : ""
      }`}
      onDoubleClick={(e) => {
        if (zoomOnDoubleClick) {
          handleDoubleSelect(e);
        }
      }}
      onMouseDown={(e) => {
        if (zoomOnDoubleClick && isZoomed) {
          startDrag(e.clientX, e.clientY);
        }
      }}
      onMouseMove={(e) => {
        if (zoomOnDoubleClick && isZoomed && isDraggingRef.current) {
          moveDrag(e.clientX, e.clientY);
        }
      }}
      onMouseUp={endDrag}
      onMouseLeave={endDrag}
      onTouchStart={(e) => {
        if (zoomOnDoubleClick) {
          const now = Date.now();
          if (now - lastTapRef.current < 300) {
            handleDoubleSelect(e);
          } else {
            if (isZoomed && e.touches.length === 1) {
              startDrag(e.touches[0].clientX, e.touches[0].clientY);
            }
          }
          lastTapRef.current = now;
        }
      }}
      onTouchMove={(e) => {
        if (zoomOnDoubleClick && isZoomed && isDraggingRef.current && e.touches.length === 1) {
          moveDrag(e.touches[0].clientX, e.touches[0].clientY);
        }
      }}
      onTouchEnd={endDrag}
    >
      <img
        src={displaySrc}
        alt={alt}
        className={className}
        style={{
          ...style,
          transform: isZoomed
            ? `translate(${dragOffset.x}px, ${dragOffset.y}px) scale(3)`
            : "scale(1)",
          transformOrigin: `${zoomOrigin.x}% ${zoomOrigin.y}%`,
          cursor: isZoomed ? (isDraggingState ? "grabbing" : "grab") : "default",
          transition: isDraggingState ? "none" : "transform 0.2s ease-out",
        }}
        loading="eager"
        draggable={false}
        onError={() => setHasError(true)}
      />
    </div>
  );
};

export default TrimmedProductImage;
