import {serviceMessage} from "./utils/serviceMessage";
export const BASE = import.meta.env.VITE_API_BASE_URL || "/api";
export async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const offline = "Cannot reach the backend. Start npm run dev in backend and check its terminal for errors.";
  const response = await fetch(`${BASE}${path}`, { ...options, credentials: "include" }).catch(()=>{throw Error(offline);});
  if(!response.headers.get("content-type")?.includes("application/json"))throw Error(response.ok?"Unexpected API response. Check the frontend API address.":offline);
  if (response.status === 401 && path !== "/auth/login") {
    window.dispatchEvent(new Event("ccp8:session-expired"));
  }
  const data = await response.json();
  if (!response.ok) throw new Error(serviceMessage(data.message || "Request failed."));
  return data as T;
}
export async function waitForJob<T>(
  id: string,
  onProgress: (message: string) => void,
): Promise<T> {
  for (;;) {
    const job = await api<{ status: string; message: string; data: T }>(
      `/jobs/${id}`,
    );
    onProgress(`${job.status === "queued" ? "Waiting: " : ""}${serviceMessage(job.message)}`);
    if (job.status === "completed") return job.data;
    if (job.status === "failed") throw new Error(serviceMessage(job.message));
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
}
