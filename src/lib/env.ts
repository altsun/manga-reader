import "server-only";

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Thiếu biến môi trường ${name} (xem .env.example)`);
  return value;
}

export const env = {
  get loginClientId() {
    return required("GOOGLE_LOGIN_CLIENT_ID");
  },
  get loginClientSecret() {
    return required("GOOGLE_LOGIN_CLIENT_SECRET");
  },
  get driveClientId() {
    return required("GOOGLE_CLIENT_ID");
  },
  get driveClientSecret() {
    return required("GOOGLE_CLIENT_SECRET");
  },
  get refreshToken() {
    return required("GOOGLE_REFRESH_TOKEN");
  },
  get rootFolderId() {
    return required("DRIVE_ROOT_FOLDER_ID");
  },
  get authSecret() {
    return required("AUTH_SECRET");
  },
  get adminEmail() {
    return required("ADMIN_EMAIL").toLowerCase();
  },
};

export function isDriveConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID &&
      process.env.GOOGLE_CLIENT_SECRET &&
      process.env.GOOGLE_REFRESH_TOKEN &&
      process.env.DRIVE_ROOT_FOLDER_ID,
  );
}
