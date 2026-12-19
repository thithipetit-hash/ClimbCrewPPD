export type HttpRequestContext = {
  requestId: string;
  method: string;
  path: string;
};

export type ApiError = {
  error: string;
  fields?: Record<string, string>;
  requestId?: string;
};

export type CachePolicy = "no-store" | "private";
