export type TransferPopup = {
  closed: boolean;
  opener: unknown;
  document: { title: string };
  location: { replace(url: string): void };
  close(): void;
};

export type TransferWindow = {
  open(url: string, target: string): TransferPopup | null;
  alert(message: string): void;
  location: { assign(url: string): void };
};

export function transferNavigationTarget(popupOpen: boolean): "popup" | "self" {
  return popupOpen ? "popup" : "self";
}

/**
 * Mở tab trống ngay trong lượt bấm để giữ quyền người dùng. Nếu trình duyệt hoặc
 * tiện ích chặn tab, vẫn tạo mã rồi mở Translator trong tab hiện tại.
 */
export async function launchTransfer(
  win: TransferWindow,
  requestTicket: () => Promise<string>,
  copy: { openingTitle: string; fallbackError: string },
): Promise<void> {
  let popup: TransferPopup | null = null;
  try {
    popup = win.open("about:blank", "_blank");
  } catch {
    popup = null;
  }
  if (popup) {
    try {
      popup.opener = null;
      popup.document.title = copy.openingTitle;
    } catch {
      // Tab có thể bị đóng ngay; trạng thái còn lại sẽ chọn đích đến sau khi có mã.
    }
  }

  let url: string;
  try {
    url = await requestTicket();
  } catch (err) {
    if (popup !== null && !popup.closed) {
      try {
        popup.close();
      } catch {
        // Tab đã biến mất.
      }
    }
    win.alert(err instanceof Error && err.message ? err.message : copy.fallbackError);
    return;
  }

  if (popup !== null && transferNavigationTarget(!popup.closed) === "popup") {
    try {
      popup.location.replace(url);
      return;
    } catch {
      // Tab vừa đóng trước khi điều hướng; tiếp tục bằng tab hiện tại.
    }
  }
  win.location.assign(url);
}
