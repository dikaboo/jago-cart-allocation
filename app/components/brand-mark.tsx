export function BrandMark({ light = false }: { light?: boolean }) {
  return (
    <span className={`brand-mark ${light ? "brand-mark-light" : ""}`} aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/jago-logo-mark.jpg"
        alt=""
        width={32}
        height={32}
        className="brand-mark-img"
      />
    </span>
  );
}
