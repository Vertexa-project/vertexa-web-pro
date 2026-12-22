import { useState } from "react";
import { Loader2 } from "lucide-react";

import { cropOf, frameStyle, type CropRow } from "@/lib/domain/photoFrame";
import { cn } from "@/lib/utils";

/** Foto num quadro 3:4 sem distorção: inteira (contain) ou no enquadramento guardado. */
export function FramedPhoto({ src, alt, photo, className, lazy }: { src: string; alt: string; photo: CropRow; className?: string; lazy?: boolean }) {
  const [ratio, setRatio] = useState<number | null>(null);
  const [ready, setReady] = useState(false);
  const crop = cropOf(photo);
  return (
    <div className={cn("relative aspect-[3/4] w-full overflow-hidden rounded-md bg-muted", className)}>
      {ready ? null : <Loader2 className="absolute inset-0 m-auto h-5 w-5 animate-spin text-muted-foreground" aria-hidden />}
      <img
        src={src}
        alt={alt}
        loading={lazy ? "lazy" : undefined}
        draggable={false}
        onError={() => setReady(true)}
        onLoad={(e) => {
          setReady(true);
          const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
          if (w && h) setRatio(w / h);
        }}
        className={crop && ratio ? "absolute max-w-none" : "absolute inset-0 h-full w-full object-contain"}
        style={crop && ratio ? frameStyle(crop, ratio) : undefined}
      />
    </div>
  );
}
