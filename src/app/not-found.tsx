import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto mt-24 max-w-md text-center">
      <div className="text-5xl font-semibold text-gray-300">404</div>
      <h1 className="mt-2 text-lg font-semibold text-gray-900">Not found</h1>
      <p className="mt-1 text-sm text-gray-500">This record does not exist or was deleted.</p>
      <Link href="/mis" className="btn-primary mt-5">Go to KPIs & Charts</Link>
    </div>
  );
}
