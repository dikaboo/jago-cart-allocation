export function BrandMark({ light = false }: { light?: boolean }) {
  return (
    <span className={`brand-mark ${light ? "brand-mark-light" : ""}`} aria-hidden="true">
      <svg width="20" height="20" viewBox="0 0 64 64" fill="none">
        <path
          d="M12 18h7l4.8 26h28l3.9-18H22"
          stroke="#FAF6F0"
          strokeWidth="4.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="29" cy="51" r="4" fill="#E59572" />
        <circle cx="49" cy="51" r="4" fill="#E59572" />
        <rect x="30" y="18" width="13.5" height="9" rx="2.2" fill="#C85A32" />
        <path
          d="M32.5 18c.5-3.4 2.2-5 4.3-5s3.8 1.6 4.3 5"
          stroke="#E59572"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
      </svg>
    </span>
  );
}
