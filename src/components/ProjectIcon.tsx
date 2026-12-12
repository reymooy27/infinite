import { useState } from "react";

const FALLBACK_ICON = "/icon-192.png";

export default function ProjectIcon({
  projectId,
  className,
}: {
  projectId: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <img
      src={failed ? FALLBACK_ICON : `/api/projects/${projectId}/icon`}
      alt=""
      className={className}
      onError={() => setFailed(true)}
    />
  );
}