import "server-only";
import {
  bearerTransferToken,
  isTransferConfigured,
  requireTransferOrigin,
  withTransferCors,
} from "./transfer-protocol";
import { consumeTransferSession, type TransferSession } from "./transfer-store";

export async function authorizeTransferRequest(
  req: Request,
  kind: "manifest" | "image",
): Promise<{ ok: true; session: TransferSession } | { ok: false; response: Response }> {
  if (!requireTransferOrigin(req)) {
    return { ok: false, response: new Response("Origin không được phép", { status: 403 }) };
  }
  if (!isTransferConfigured()) {
    return {
      ok: false,
      response: withTransferCors(Response.json({ error: "Tính năng chuyển chưa được cấu hình." }, { status: 503 }), req),
    };
  }
  const token = bearerTransferToken(req);
  if (!token) {
    return {
      ok: false,
      response: withTransferCors(Response.json({ error: "Thiếu phiên chuyển." }, { status: 401 }), req),
    };
  }
  try {
    const used = await consumeTransferSession(token, kind);
    if (used.status === "ok") return { ok: true, session: used.session };
    const message = used.status === "expired"
      ? "Phiên chuyển đã hết hạn. Hãy tạo liên kết mới từ manga-reader."
      : used.status === "quota"
        ? "Phiên chuyển đã chạm hạn mức. Hãy tạo liên kết mới sau ít phút."
        : "Phiên chuyển không hợp lệ.";
    return {
      ok: false,
      response: withTransferCors(Response.json(
        { error: message },
        { status: used.status === "quota" ? 429 : used.status === "expired" ? 410 : 401 },
      ), req),
    };
  } catch (err) {
    console.error("Không kiểm tra được phiên chuyển", err);
    return {
      ok: false,
      response: withTransferCors(Response.json({ error: "Dịch vụ chuyển tạm thời không sẵn sàng." }, { status: 503 }), req),
    };
  }
}
