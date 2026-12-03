import type { RequestListParams } from "@/lib/server/requests";

/** Request list filters from the URL (page and export use the same parsing). */
export function requestParams(get: (k: string) => string | undefined): RequestListParams {
  return {
    q: get("q"),
    status: get("status") as RequestListParams["status"],
    source: get("source") as RequestListParams["source"],
    transport: get("transport") as RequestListParams["transport"],
    salesperson: get("salesperson"),
    from: get("from"),
    to: get("to"),
    availability: get("availability") as RequestListParams["availability"],
    sort: get("sort"),
    dir: get("dir") as "asc" | "desc" | undefined,
  };
}
