import type { DepotAnnouncement } from "@/app/lib/allocation";

function formatAnnouncementTime(iso: string) {
  return new Date(iso).toLocaleString("id-ID", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Jakarta",
  });
}

export function DepotAnnouncementBanner({ announcement }: { announcement: DepotAnnouncement | null }) {
  if (!announcement) return null;

  const toneLabel =
    announcement.tone === "urgent"
      ? "MENDESAK"
      : announcement.tone === "warning"
        ? "PERHATIAN"
        : "INFO DEPOT";

  return (
    <section
      className={`depot-announcement depot-announcement-${announcement.tone}`}
      role="status"
      aria-live="polite"
    >
      <div className="depot-announcement-icon" aria-hidden="true">
        {announcement.tone === "urgent" ? (
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
            <path d="M12 9v4m0 4h.01" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" strokeLinejoin="round" />
          </svg>
        ) : (
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1Z" strokeLinejoin="round" />
            <path d="M15.5 8.5a5 5 0 0 1 0 7" strokeLinecap="round" />
            <path d="M18.5 5.5a9 9 0 0 1 0 13" strokeLinecap="round" />
          </svg>
        )}
      </div>

      <div className="depot-announcement-body">
        <div className="depot-announcement-meta">
          <span className="depot-announcement-pill">{toneLabel}</span>
          <span className="depot-announcement-time">
            Diperbarui {formatAnnouncementTime(announcement.created_at)} WIB
          </span>
        </div>
        <strong>{announcement.title}</strong>
        <p>{announcement.message}</p>
      </div>
    </section>
  );
}
