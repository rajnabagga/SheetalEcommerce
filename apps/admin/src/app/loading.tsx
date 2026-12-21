export default function Loading() {
  return (
    <div aria-label="Loading admin page" role="status" className="animate-pulse">
      <span className="sr-only">Loading admin page</span>
      <div className="mb-3 h-3 w-24 rounded bg-[#e6e9ee]" />
      <div className="h-8 w-56 rounded bg-[#e6e9ee]" />
      <div className="mt-3 h-4 w-80 max-w-full rounded bg-[#e6e9ee]" />
      <div className="mt-8 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <div
            key={index}
            className="h-28 rounded-2xl border border-[#e8ebf0] bg-white p-5"
          >
            <div className="h-3 w-24 rounded bg-[#eef0f3]" />
            <div className="mt-5 h-6 w-32 rounded bg-[#eef0f3]" />
          </div>
        ))}
      </div>
      <div className="mt-5 h-80 rounded-2xl border border-[#e8ebf0] bg-white" />
    </div>
  );
}
