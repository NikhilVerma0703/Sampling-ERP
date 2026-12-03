export default function Loading() {
  return (
    <div className="animate-pulse space-y-4 pl-12 pt-1 lg:pl-0">
      <div className="h-7 w-64 rounded bg-gray-200" />
      <div className="h-4 w-96 max-w-full rounded bg-gray-200" />
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="h-24 rounded-card bg-gray-200/70" />
        <div className="h-24 rounded-card bg-gray-200/70" />
        <div className="h-24 rounded-card bg-gray-200/70" />
      </div>
      <div className="h-80 rounded-card bg-gray-200/60" />
    </div>
  );
}
