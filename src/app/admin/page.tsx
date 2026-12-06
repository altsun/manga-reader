import { UiText } from "@/components/UiLanguage";
import type { Metadata } from "next";
import Link from "next/link";
import { Cover } from "@/components/Cover";
import { getAdminEmail } from "@/lib/auth";
import { readIndexFresh } from "@/lib/manga-index";
import { CreateMangaForm } from "./CreateMangaForm";

export const metadata: Metadata = { title: "Quản lý" };

export default async function AdminPage({ searchParams }: PageProps<"/admin">) {
  const email = await getAdminEmail();
  const { error } = await searchParams;

  if (!email) {
    return (
      <div className="mx-auto flex max-w-sm flex-col items-center gap-4 px-4 py-20 text-center">
        <h1 className="text-xl font-bold"><UiText vi="Đăng nhập quản lý" en="Admin sign-in" /></h1>
        {typeof error === "string" && <p className="text-sm text-accent">{error}</p>}
        <a href="/api/auth/login" className="btn-primary">
          <UiText vi="Đăng nhập bằng Google" en="Sign in with Google" />
        </a>
      </div>
    );
  }

  const { mangas } = await readIndexFresh();

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <div className="mb-6 flex items-center justify-between gap-4">
        <h1 className="text-2xl font-bold"><UiText vi="Quản lý truyện" en="Manage manga" /></h1>
        <form action="/api/auth/logout" method="post" className="flex items-center gap-3 text-sm text-muted">
          <span className="hidden sm:inline">{email}</span>
          <button className="btn-ghost"><UiText vi="Đăng xuất" en="Sign out" /></button>
        </form>
      </div>

      <CreateMangaForm />

      <ul className="mt-8 divide-y divide-border overflow-hidden rounded-xl border border-border">
        {mangas.map((manga) => (
          <li key={manga.slug}>
            <Link href={`/admin/manga/${manga.slug}`} className="flex items-center gap-4 p-3 hover:bg-surface">
              <Cover fileId={manga.coverFileId} title="" className="w-12 shrink-0" />
              <div className="min-w-0">
                <p className="truncate font-medium">{manga.title}</p>
                <p className="text-sm text-muted"><UiText vi="Số chương:" en="Chapters:" /> {manga.chapters.length}</p>
              </div>
            </Link>
          </li>
        ))}
        {mangas.length === 0 && <li className="p-6 text-center text-muted"><UiText vi="Chưa có truyện nào." en="No manga yet." /></li>}
      </ul>
    </div>
  );
}
