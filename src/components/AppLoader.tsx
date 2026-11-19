export function AppLoader({
  label = "Memuat data...",
  fullScreen = false,
  className = "",
}: {
  label?: string;
  fullScreen?: boolean;
  className?: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex flex-col items-center justify-center gap-4 ${
        fullScreen ? "min-h-screen px-4 py-10" : "py-10 px-4"
      } ${className}`}
    >
      <div className="flex h-16 w-16 items-center justify-center">
        <div className="loader text-primary" />
      </div>
      {label && <p className="text-sm font-semibold text-muted-foreground">{label}</p>}
    </div>
  );
}

