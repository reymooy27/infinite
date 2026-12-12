import { useState } from "react";

function hue(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return h % 360;
}

export default function ProjectIcon({
  projectId,
  name,
  className,
}: {
  projectId: string;
  name: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed) {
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
      src={`/api/projects/${projectId}/icon`}
      alt=""
      className={className}
      onError={() => setFailed(true)}
    />
  );
}