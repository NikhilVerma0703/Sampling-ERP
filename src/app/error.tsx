"use client";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto mt-24 max-w-lg text-center">
      <h1 className="text-lg font-semibold text-gray-900">Something went wrong</h1>
      <p className="mt-1 text-sm text-gray-500">
        The page could not be loaded. Check that the database is running, then try again.
        {error.digest && <span className="mt-1 block text-xs text-gray-400">Ref: {error.digest}</span>}
      </p>
      <button type="button" className="btn-primary mt-5" onClick={reset}>Try again</button>
    </div>
  );
}
