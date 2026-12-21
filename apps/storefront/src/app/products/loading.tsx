export default function ProductsLoading() {
  return (
    <div
      className="mx-auto max-w-[1320px] px-5 py-14 sm:px-8 lg:px-12"
      aria-label="Loading products"
    >
      <div className="h-10 w-64 animate-pulse bg-[#e8e5de]" />
      <div className="mt-4 h-4 max-w-md animate-pulse bg-[#f0eee8]" />
      <div className="mt-10 grid grid-cols-2 gap-4 sm:grid-cols-4">
        {Array.from({ length: 8 }, (_, index) => (
          <div className="space-y-3" key={index}>
            <div className="aspect-[4/5] animate-pulse bg-[#f0eee8]" />
            <div className="h-4 animate-pulse bg-[#e8e5de]" />
            <div className="h-3 w-2/3 animate-pulse bg-[#f0eee8]" />
          </div>
        ))}
      </div>
    </div>
  );
}
