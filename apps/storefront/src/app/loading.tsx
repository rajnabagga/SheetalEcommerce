export default function Loading() {
  return (
    <div
      className="mx-auto min-h-[65vh] max-w-[1320px] px-5 py-14 sm:px-8 lg:px-12"
      aria-label="Loading page"
    >
      <div className="h-8 w-36 animate-pulse bg-[#e8e5de]" />
      <div className="mt-4 h-12 max-w-lg animate-pulse bg-[#f0eee8]" />
      <div className="mt-4 h-4 max-w-md animate-pulse bg-[#f0eee8]" />
      <div className="mt-10 h-48 animate-pulse bg-[#f0eee8]" />
    </div>
  );
}
