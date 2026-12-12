export type ProxyResult = {
  ok: boolean;
  status: number;
  text: string;
  error: string;
};

/** 通过本机转发通道抓取远端文本，绕开浏览器 CORS 限制 */
export async function proxyFetch(target: string, timeoutMs = 30000): Promise<ProxyResult> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`/api/proxy?url=${encodeURIComponent(target)}`, {
      cache: "no-store",
      signal: controller.signal,
    });
    const data = (await response.json()) as Partial<ProxyResult>;
    return {
      ok: data.ok === true,
      status: typeof data.status === "number" ? data.status : response.status,
      text: typeof data.text === "string" ? data.text : "",
      error: typeof data.error === "string" ? data.error : "",
    };
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      return { ok: false, status: 0, text: "", error: "请求超时：本机转发通道长时间没有完成抓取" };
    }
    return {
      ok: false,
      status: 0,
      text: "",
      error: error instanceof Error ? error.message : String(error),
    };
  } finally {
    window.clearTimeout(timer);
  }
}
