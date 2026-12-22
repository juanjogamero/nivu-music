export function handle(
  request: Request,
  env: { LISTS: { get(k: string): Promise<string | null>; put(k: string, v: string, o?: object): Promise<void>; delete(k: string): Promise<void> } },
): Promise<Response>;
declare const worker: { fetch: typeof handle };
export default worker;
