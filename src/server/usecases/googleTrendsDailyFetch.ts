import { D1GoogleTrendsFetchRepository } from "../adapter/d1/googleTrendsDailyFetch";
import {
  buildGoogleTrendsRequestBody,
  googleTrendsResultWeeks,
} from "../adapter/dataforseo/googleTrendsExplore";

const API = "https://api.dataforseo.com/v3/keywords_data/google_trends/explore";
type Task = { status_code?: number; id?: string };
type ResponseBody = { status_code?: number; tasks?: Task[] };

export async function runGoogleTrendsDailyReceive(
  deps: {
    db: unknown;
    fetch: typeof globalThis.fetch;
    login?: string;
    password?: string;
  },
  now: Date,
) {
  const { login, password } = deps;
  if (!login || !password) return;
  const repository = new D1GoogleTrendsFetchRepository(deps.db as D1Database);
  const authorization = `Basic ${btoa(`${login}:${password}`)}`;
  const fetchedAt = now.toISOString();
  const failure = async (term: string, reason: string) => {
    await repository.saveFailure(term, fetchedAt, reason);
    console.error(reason);
  };
  const requests = await repository.listRequests();
  for (const request of requests) {
    try {
      const response = await deps.fetch(
        `${API}/task_get/${encodeURIComponent(request.taskId)}`,
        { headers: { Authorization: authorization } },
      );
      if (!response.ok) throw new Error("HTTP failure");
      const body: unknown = await response.json();
      const status = (body as ResponseBody | null)?.tasks?.[0]?.status_code;
      if (status === 40601 || status === 40602) {
        if (now.getTime() - Date.parse(request.requestedAt) < 3 * 86400000)
          continue;
        throw new Error("pending request expired");
      }
      const weeks = googleTrendsResultWeeks(body, request.searchTerm);
      if (!weeks) throw new Error("invalid result");
      await repository.saveSeries(request.searchTerm, weeks, fetchedAt);
    } catch {
      await failure(
        request.searchTerm,
        "Google Trends result retrieval or save failed",
      );
    }
    await repository.deleteRequest(request.taskId);
  }
}

export async function runGoogleTrendsDailyPost(
  deps: {
    db: unknown;
    fetch: typeof globalThis.fetch;
    login?: string;
    password?: string;
  },
  now: Date,
) {
  const { login, password } = deps;
  if (!login || !password) return;
  const repository = new D1GoogleTrendsFetchRepository(deps.db as D1Database);
  const authorization = `Basic ${btoa(`${login}:${password}`)}`;
  const fetchedAt = now.toISOString();
  const failure = async (term: string, reason: string) => {
    await repository.saveFailure(term, fetchedAt, reason);
    console.error(reason);
  };
  const pending = new Set(
    (await repository.listRequests()).map((request) => request.searchTerm),
  );
  const terms = (await repository.listTerms()).filter(
    (term) => !pending.has(term),
  );
  for (const term of terms) {
    let body: ResponseBody;
    try {
      const response = await deps.fetch(`${API}/task_post`, {
        method: "POST",
        headers: {
          Authorization: authorization,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(buildGoogleTrendsRequestBody(term)),
      });
      if (!response.ok) throw new Error("HTTP failure");
      body = (await response.json()) as ResponseBody;
    } catch {
      await failure(term, "Google Trends task posting failed");
      continue;
    }
    const task = body?.tasks?.[0];
    if (
      body?.status_code === 20000 &&
      task?.status_code === 20100 &&
      typeof task.id === "string" &&
      task.id
    )
      await repository.saveRequest(task.id, term, fetchedAt);
    else await failure(term, "Google Trends task posting failed");
  }
}
