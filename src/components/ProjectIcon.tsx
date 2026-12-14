import { useEffect, useState } from "react";

function hue(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return h % 360;
}

const failedIds = new Set<string>();
// ponytail: page-lifetime icon cache; revoke on project delete if it ever matters.
const iconUrls = new Map<string, string>();

export default function ProjectIcon({
  projectId,
  name,
  className,
}: {
  projectId: string;
  name: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(() => failedIds.has(projectId));
  const [url, setUrl] = useState<string | null>(
    () => iconUrls.get(projectId) ?? null,
  );

  useEffect(() => {
    if (url || failed) return;
    let live = true;
    const ctrl = new AbortController();
    fetch(`/api/projects/${projectId}/icon`, { signal: ctrl.signal })
      .then((res) => (res.ok ? res.blob() : null))
      .then((blob) => {
        if (!live) return;
        if (!blob) {
          failedIds.add(projectId);
          setFailed(true);
          return;
        }
        const objectUrl = URL.createObjectURL(blob);
        iconUrls.set(projectId, objectUrl);
        setUrl(objectUrl);
      })
      .catch(() => {
        if (live) {
          failedIds.add(projectId);
          setFailed(true);
        }
      });
    return () => {
      live = false;
      ctrl.abort();
    };
  }, [projectId, url, failed]);

  if (failed || !url) {
    const initial = (name.trim()[0] ?? "?").toUpperCase();
    return (
      <span
        aria-hidden
        className={`${className ?? ""} flex items-center justify-center text-[11px] font-semibold text-white`}
        style={{ backgroundColor: `hsl(${hue(name)} 55% 42%)` }}
      >
        {initial}
      </span>
    );
  }

  return (
    <img
      src={url}
      alt=""
      decoding="async"
      className={className}
      onError={() => {
        failedIds.add(projectId);
        setFailed(true);
      }}
    />
  );
}