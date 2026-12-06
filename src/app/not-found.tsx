import Link from "next/link";
import { UiText } from "@/components/UiLanguage";

export default function NotFound() {
  return (
    <section className="mx-auto max-w-4xl px-4 py-10">
      <h1 className="mb-3 text-2xl font-bold"><UiText vi="Không tìm thấy trang" en="Page not found" /></h1>
      <Link href="/" className="btn-ghost">
        <UiText vi="Về tủ truyện" en="Back to the manga library" />
      </Link>
    </section>
  );
}
